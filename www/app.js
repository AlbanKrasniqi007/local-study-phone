import { Chess } from "./vendor/chess.js";
import {
  chapterOpen,
  emptyProgress,
  gateBlockFor,
  lineIdFor,
  normalizeProgress,
  recordLine,
  signatureOf,
  todayISO,
  trainingPool,
  unlockText,
} from "./progress.js";

const $ = (id) => document.getElementById(id);
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const BUNDLED = [
  {
    id: "bundled-vienna-gambit",
    name: "Leela | Vienna Gambit",
    file: "bundled/vienna-gambit.pgn",
    progress: "bundled/vienna-gambit.progress.json",
  },
];

let studies = [];
let current = null;
let chapters = [];
let mode = "watch";
let index = 0;
let ply = 0;
let speed = "fast";
let playing = false;
let playAll = false;
let playTimer = 0;
let selected = "";
let message = "";
let failed = false;
let queue = [];
let queueAt = 0;
let gate = null;
let lastMove = null;
let slide = null;
let slideToken = 0;
let drag = null;

const board = $("board");
const ctx = board.getContext("2d");
const PIECE_FILES = ["wK", "wQ", "wR", "wB", "wN", "wP", "bK", "bQ", "bR", "bB", "bN", "bP"];
const PIECE_SVG = {};
const PIECE_BITMAPS = {};
let piecePx = 45;
let squareCss = 45;
let boardDpr = 1;

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("local-study", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("studies", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readStudies() {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction("studies").objectStore("studies").getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

async function writeStudy(study) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction("studies", "readwrite").objectStore("studies").put(study);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function removeStudy(id) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const request = db.transaction("studies", "readwrite").objectStore("studies").delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function splitPgn(text) {
  const games = [];
  let buffer = [];
  let sawMoves = false;
  for (const line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    if (line.startsWith("[") && sawMoves) {
      games.push(buffer.join("\n"));
      buffer = [];
      sawMoves = false;
    }
    buffer.push(line);
    if (line.trim() && !line.startsWith("[")) sawMoves = true;
  }
  if (buffer.some((line) => line.trim())) games.push(buffer.join("\n"));
  return games.filter((game) => game.includes("["));
}

function parseStudy(text, fallbackName) {
  const chapters = [];
  for (const pgn of splitPgn(text)) {
    const chess = new Chess();
    const loaded = chess.load_pgn(pgn, { sloppy: true });
    if (!loaded) continue;
    const headers = chess.header();
    const moves = chess.history({ verbose: true }).map((move) => ({
      from: move.from,
      to: move.to,
      promotion: move.promotion || "",
      color: move.color,
      san: move.san,
    }));
    const name = (headers.ChapterName || headers.Event || `Chapter ${chapters.length + 1}`).trim() || `Chapter ${chapters.length + 1}`;
    const uci = moves.map((move) => move.from + move.to + move.promotion);
    chapters.push({
      name,
      headers,
      moves,
      startFen: headers.FEN && headers.SetUp === "1" ? headers.FEN : START_FEN,
      signature: signatureOf(name, uci),
      lineId: "",
    });
  }
  return {
    id: randomId(),
    name: fallbackName.replace(/\.(pgn|txt)$/i, "") || "Study",
    pgn: text,
    progress: emptyProgress(),
    chapters: chapters.length,
  };
}

function bindChapters(study) {
  const parsed = [];
  for (const pgn of splitPgn(study.pgn)) {
    const chess = new Chess();
    if (!chess.load_pgn(pgn, { sloppy: true })) continue;
    const headers = chess.header();
    const moves = chess.history({ verbose: true }).map((move) => ({
      from: move.from,
      to: move.to,
      promotion: move.promotion || "",
      color: move.color,
      san: move.san,
    }));
    const name = (headers.ChapterName || headers.Event || `Chapter ${parsed.length + 1}`).trim() || `Chapter ${parsed.length + 1}`;
    const uci = moves.map((move) => move.from + move.to + move.promotion);
    const signature = signatureOf(name, uci);
    const chapter = { name, headers, moves, startFen: headers.FEN && headers.SetUp === "1" ? headers.FEN : START_FEN, signature, lineId: "" };
    chapter.lineId = lineIdFor(study.progress, headers.ProgressId, signature);
    parsed.push(chapter);
  }
  return parsed;
}

function position(target = ply) {
  const chapter = chapters[index];
  const chess = new Chess(chapter.startFen);
  const steps = Math.max(0, Math.min(target, chapter.moves.length));
  for (let step = 0; step < steps; step += 1) chess.move(chapter.moves[step]);
  return chess;
}

function diagramStudy() {
  if (chapters.length < 2) return false;
  const custom = chapters.filter((chapter) => chapter.headers.SetUp === "1" && chapter.headers.FEN).length;
  return custom >= Math.max(2, Math.floor(chapters.length / 2));
}

function activeSide() {
  if (current && (current.side === "white" || current.side === "black" || current.side === "auto")) return current.side;
  return diagramStudy() ? "auto" : "white";
}

function trainee() {
  const side = activeSide();
  if (side === "white") return "w";
  if (side === "black") return "b";
  const chapter = chapters[index];
  if (!chapter) return "w";
  const saved = String(chapter.headers.BoardColor || "").toLowerCase();
  if (saved === "white") return "w";
  if (saved === "black") return "b";
  const turn = String(chapter.startFen || "").split(" ")[1];
  if (turn === "w" || turn === "b") return turn;
  return chapter.moves[0]?.color || "w";
}

function setSide(side) {
  if (!current) return;
  const before = trainee();
  current.side = side;
  saveCurrent();
  if ((mode === "preview" || mode === "train") && trainee() !== before) {
    restartChapter();
    return;
  }
  if (side === "white") message = "Every chapter is played from White.";
  else if (side === "black") message = "Every chapter is played from Black.";
  else message = "Each chapter keeps its own color.";
  render();
}

function closeSheet() {
  $("sheet").hidden = true;
}

function showHome() {
  stopPlay();
  closeSheet();
  drag = null;
  current = null;
  $("home").hidden = false;
  $("study").hidden = true;
  $("back").hidden = true;
  $("title").textContent = "Local Study";
  const list = $("study-list");
  list.innerHTML = "";
  if (!studies.length) {
    list.innerHTML = "<li><p class='hint'>No studies on this phone yet.</p></li>";
    return;
  }
  for (const study of studies) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = `${study.name} · ${study.chapters || "?"} chapters`;
    button.addEventListener("click", () => openStudy(study.id));
    item.append(button);
    list.append(item);
  }
}

function openStudy(id) {
  current = studies.find((study) => study.id === id);
  if (!current) return;
  current.progress = normalizeProgress(current.progress);
  chapters = bindChapters(current);
  index = 0;
  ply = 0;
  failed = false;
  queue = [];
  gate = null;
  mode = "watch";
  message = chapters.length ? "Watch plays the moves. Preview is how a chapter unlocks." : "This file has no chapters.";
  $("home").hidden = true;
  $("study").hidden = false;
  $("back").hidden = false;
  $("title").textContent = current.name;
  $("scope").value = current.progress.training.scope;
  $("scope-count").value = String(current.progress.training.count);
  fitBoard();
  render();
}

function render(options) {
  if (!current) return;
  const animateFrom = options && Number.isInteger(options.animateFrom) ? options.animateFrom : null;
  const distance = animateFrom === null ? 0 : Math.abs(ply - animateFrom);
  stopSlide();
  paintStudy();
  if (animateFrom !== null && distance > 0 && distance <= 2 && chapters[index]) {
    beginSlide(animateFrom, ply);
    return;
  }
  drawBoard();
}

function paintStudy() {
  $("status").textContent = message;
  const learning = mode === "preview" || mode === "train" || gate;
  $("reps").textContent = learning && chapters[index] ? unlockText(current.progress, chapters, index) : "";
  const analyzing = !learning;
  for (const id of ["to-start", "backward", "forward", "to-end", "play", "play-all"]) $(id).disabled = !analyzing;
  $("play").classList.toggle("is-playing", playing && !playAll);
  $("play-all").classList.toggle("is-playing", playing && playAll);
  $("play").setAttribute("aria-label", playing && !playAll ? "Pause" : "Play");
  $("play-all").setAttribute("aria-label", playing && playAll ? "Pause" : "Play all");
  $("mode-watch").classList.toggle("mode-on", mode === "watch" && !gate);
  $("mode-preview").classList.toggle("mode-on", mode === "preview");
  $("mode-train").classList.toggle("mode-on", mode === "train" || Boolean(gate));
  $("speed").textContent = speed === "fast" ? "Fast" : "Slow";
  $("side-white").classList.toggle("mode-on", activeSide() === "white");
  $("side-black").classList.toggle("mode-on", activeSide() === "black");
  $("side-auto").classList.toggle("mode-on", activeSide() === "auto");
  const verdict = $("verdict");
  verdict.hidden = !failed;
  verdict.innerHTML = "";
  if (failed) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Try again";
    button.addEventListener("click", () => restartChapter());
    verdict.append(button);
  }
  const list = $("chapters");
  list.innerHTML = "";
  chapters.forEach((chapter, chapterIndex) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    const open = chapterOpen(current.progress, chapters, chapterIndex);
    const reps = current.progress.lines[chapter.lineId]?.perfect || 0;
    const label = `${chapterIndex + 1}. ${chapter.name}`;
    button.replaceChildren();
    if (!open) {
      const icon = document.createElement("span");
      icon.className = "lock";
      icon.textContent = "🔒";
      button.append(icon, document.createTextNode(` ${label}`));
    } else {
      button.textContent = reps > 0 && reps < 10 ? `${label}    ${reps}/10` : label;
    }
    button.classList.toggle("current", chapterIndex === index);
    button.classList.toggle("locked", !open);
    button.addEventListener("click", () => chooseChapter(chapterIndex));
    item.append(button);
    list.append(item);
  });
}

function drawBoard() {
  const motion = slide && slide.current;
  const shownPly = motion ? (motion.forward ? motion.at : motion.at + 1) : ply;
  const chess = chapters.length ? position(shownPly) : new Chess();
  const move = motion && chapters[index] ? chapters[index].moves[motion.at] : null;
  const before = move ? position(motion.at) : null;
  const slides = before && move ? slidingPieces(before, move) : [];
  const hidden = new Set(slides.map((item) => (motion.forward ? item.from : item.to)));
  if (drag && drag.active) hidden.add(drag.from);
  const capture = before && move ? capturedPiece(before, move) : null;
  const progress = motion ? slide.progress : 1;
  const showCapture = Boolean(capture) && (motion.forward ? progress < 0.62 : progress >= 0.62);
  const square = squareCss;
  ctx.setTransform(boardDpr, 0, 0, boardDpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, square * 8, square * 8);
  const color = trainee();
  const marked = move || lastMove;
  for (let rank = 0; rank < 8; rank += 1) {
    for (let file = 0; file < 8; file += 1) {
      const light = (file + rank) % 2 === 0;
      const x = file * square;
      const y = rank * square;
      const name = squareName(file, rank);
      ctx.fillStyle = light ? "#f0d9b5" : "#b58863";
      if (marked && (name === marked.from || name === marked.to)) ctx.fillStyle = light ? "#f6f669" : "#d6c93a";
      if (name === selected) ctx.fillStyle = "#f4e04d";
      if (drag && drag.active && name === drag.hover) ctx.fillStyle = "#f6f669";
      ctx.fillRect(x, y, square, square);
      drawCoordinate(name, x, y, square, light, color);
      const capturedHere = capture && name === capture.square;
      if (hidden.has(name) && !(capturedHere && showCapture)) continue;
      if (capturedHere && !showCapture) continue;
      const piece = capture && name === capture.square && showCapture && !motion.forward
        ? capture.piece
        : chess.get(name);
      drawPiece(piece, x, y, square);
    }
  }
  for (const item of slides) {
    const start = squareOrigin(motion.forward ? item.from : item.to);
    const end = squareOrigin(motion.forward ? item.to : item.from);
    drawPiece(
      item.piece,
      start.x + (end.x - start.x) * progress,
      start.y + (end.y - start.y) * progress,
      square,
    );
  }
  if (drag && drag.active) drawPiece(drag.piece, drag.x - square / 2, drag.y - square / 2, square);
}

function drawPiece(piece, x, y, square) {
  if (!piece) return;
  const image = PIECE_BITMAPS[`${piece.color}${piece.type.toUpperCase()}@${piecePx}`];
  if (image) ctx.drawImage(image, x, y, square, square);
}

function slidingPieces(before, move) {
  const piece = before.get(move.from);
  if (!piece) return [];
  const slides = [{ from: move.from, to: move.to, piece }];
  if (piece.type === "k" && Math.abs(move.from.charCodeAt(0) - move.to.charCodeAt(0)) === 2) {
    const rank = move.from[1];
    const kingside = move.to.charCodeAt(0) > move.from.charCodeAt(0);
    const rookFrom = `${kingside ? "h" : "a"}${rank}`;
    const rook = before.get(rookFrom);
    if (rook) slides.push({ from: rookFrom, to: `${kingside ? "f" : "d"}${rank}`, piece: rook });
  }
  return slides;
}

function capturedPiece(before, move) {
  const mover = before.get(move.from);
  const taken = before.get(move.to);
  if (taken) return { square: move.to, piece: taken };
  if (mover && mover.type === "p" && move.from[0] !== move.to[0]) {
    const square = move.to[0] + move.from[1];
    const pawn = before.get(square);
    if (pawn) return { square, piece: pawn };
  }
  return null;
}

function squareOrigin(name) {
  const file = "abcdefgh".indexOf(name[0]);
  const rank = Number(name[1]) - 1;
  const color = trainee();
  const screenFile = color === "w" ? file : 7 - file;
  const screenRank = color === "w" ? 7 - rank : rank;
  return { x: screenFile * squareCss, y: screenRank * squareCss };
}

function stopSlide() {
  slideToken += 1;
  slide = null;
}

function beginSlide(fromPly, toPly) {
  const forward = toPly > fromPly;
  const steps = [];
  const low = Math.min(fromPly, toPly);
  const high = Math.max(fromPly, toPly);
  for (let at = low; at < high; at += 1) {
    if (chapters[index].moves[at]) steps.push({ at, forward });
  }
  if (!forward) steps.reverse();
  if (!steps.length) {
    drawBoard();
    return;
  }
  const token = slideToken;
  slide = { steps, cursor: 0, started: performance.now(), duration: 190, hold: 80, progress: 0, current: steps[0] };
  const tick = () => {
    if (token !== slideToken || !slide) return;
    const elapsed = performance.now() - slide.started;
    if (elapsed < 0) {
      requestAnimationFrame(tick);
      return;
    }
    const raw = Math.min(1, elapsed / slide.duration);
    slide.progress = raw * raw * (3 - 2 * raw);
    slide.current = slide.steps[slide.cursor];
    drawBoard();
    if (raw < 1) {
      requestAnimationFrame(tick);
      return;
    }
    if (slide.cursor + 1 < slide.steps.length) {
      slide.cursor += 1;
      slide.started = performance.now() + slide.hold;
      slide.progress = 0;
      slide.current = slide.steps[slide.cursor];
      requestAnimationFrame(tick);
      return;
    }
    slide = null;
    drawBoard();
  };
  requestAnimationFrame(tick);
}

function drawCoordinate(name, x, y, square, light, color) {
  ctx.fillStyle = light ? "#7a5a3a" : "#f6e7cf";
  ctx.font = `600 ${Math.max(11, square * 0.2)}px "Segoe UI", sans-serif`;
  if (name[1] === (color === "w" ? "1" : "8")) {
    ctx.textAlign = "right";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(name[0], x + square - square * 0.06, y + square - square * 0.06);
  }
  if (name[0] === (color === "w" ? "a" : "h")) {
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(name[1], x + square * 0.06, y + square * 0.04);
  }
}

function squareName(file, rank) {
  const color = trainee();
  const realFile = color === "w" ? file : 7 - file;
  const realRank = color === "w" ? 7 - rank : rank;
  return "abcdefgh"[realFile] + String(realRank + 1);
}

function squareAt(event) {
  const rect = board.getBoundingClientRect();
  const file = Math.floor(((event.clientX - rect.left) / rect.width) * 8);
  const rank = Math.floor(((event.clientY - rect.top) / rect.height) * 8);
  if (file < 0 || rank < 0 || file > 7 || rank > 7) return "";
  return squareName(file, rank);
}

function boardPoint(event) {
  const rect = board.getBoundingClientRect();
  const span = squareCss * 8;
  return {
    x: ((event.clientX - rect.left) / rect.width) * span,
    y: ((event.clientY - rect.top) / rect.height) * span,
  };
}

function onPointerDown(event) {
  if (event.button !== 0 && event.pointerType === "mouse") return;
  const square = squareAt(event);
  const chess = square && chapters.length && !playing && !slide && chapterOpen(current.progress, chapters, index) ? position() : null;
  const piece = chess && chess.get(square);
  const turn = chess && chess.turn();
  if (!piece || piece.color !== turn || turn !== trainee()) {
    onBoardTap(event);
    return;
  }
  drag = {
    pointer: event.pointerId,
    from: square,
    piece,
    startX: event.clientX,
    startY: event.clientY,
    x: 0,
    y: 0,
    hover: square,
    active: false,
  };
  board.setPointerCapture(event.pointerId);
  event.preventDefault();
}

function onPointerMove(event) {
  if (!drag || event.pointerId !== drag.pointer) return;
  const dx = event.clientX - drag.startX;
  const dy = event.clientY - drag.startY;
  if (!drag.active && dx * dx + dy * dy < 64) return;
  drag.active = true;
  const point = boardPoint(event);
  drag.x = point.x;
  drag.y = point.y;
  drag.hover = squareAt(event) || drag.hover;
  selected = drag.from;
  event.preventDefault();
  drawBoard();
}

function onPointerUp(event) {
  if (!drag || event.pointerId !== drag.pointer) return;
  const moved = drag.active;
  const from = drag.from;
  const cancelled = event.type === "pointercancel";
  const hover = cancelled ? "" : squareAt(event);
  drag = null;
  if (!moved) {
    if (!cancelled) onBoardTap(event);
    return;
  }
  if (hover && hover !== from) tryMove(from, hover, true);
  else {
    selected = "";
    drawBoard();
  }
}

function onBoardTap(event) {
  if (!chapters.length || playing || slide || !chapterOpen(current.progress, chapters, index)) return;
  const square = squareAt(event);
  if (!square) return;
  const chess = position();
  if (selected && square !== selected) {
    tryMove(selected, square);
    return;
  }
  const piece = chess.get(square);
  const turn = chess.turn();
  if (piece && piece.color === turn && turn === trainee()) {
    selected = square;
    render();
  }
}

function tryMove(from, to, dragged) {
  const chapter = chapters[index];
  const expected = chapter.moves[ply];
  const chess = position();
  if (!expected || chess.turn() !== trainee()) {
    selected = "";
    return;
  }
  const choices = chess.moves({ square: from, verbose: true }).filter((move) => move.to === to);
  if (!choices.length) {
    selected = "";
    render();
    return;
  }
  const finish = (promotion) => {
    const match = choices.find((move) => (move.promotion || "") === promotion);
    const uci = from + to + (promotion || "");
    const expectedUci = expected.from + expected.to + expected.promotion;
    selected = "";
    if (!match || uci !== expectedUci) {
      selected = "";
      if (mode === "watch") {
        message = "That is not the move in this line.";
        render();
        return;
      }
      failed = true;
      message = "Not the move in this line. Try again starts this chapter from the beginning.";
      render();
      return;
    }
    const startPly = ply;
    ply += 1;
    lastMove = { from, to };
    failed = false;
    playOpponent();
    const sameChapter = chapters[index] === chapter;
    if (ply >= chapter.moves.length && sameChapter) {
      if (mode === "watch") message = "End of the line.";
      else finishLine();
    }
    const stillHere = chapters[index] === chapter && ply >= startPly;
    if (!stillHere) return;
    if (ply < chapter.moves.length) message = "Your move.";
    render({ animateFrom: dragged ? startPly + 1 : startPly });
  };
  if (choices.some((move) => move.promotion)) {
    const wanted = expected.promotion || "q";
    finish(wanted);
    return;
  }
  finish("");
}

function playOpponent() {
  const chapter = chapters[index];
  while (ply < chapter.moves.length && chapter.moves[ply].color !== trainee()) {
    const move = chapter.moves[ply];
    lastMove = { from: move.from, to: move.to };
    ply += 1;
  }
}

function restartChapter() {
  stopPlay();
  ply = 0;
  failed = false;
  selected = "";
  lastMove = null;
  message = trainee() === "b" ? "Your move as Black." : "Your move as White.";
  playOpponent();
  if (ply >= chapters[index].moves.length) message = "This chapter has no moves for you.";
  render(ply > 0 && ply <= 2 ? { animateFrom: 0 } : undefined);
}

function finishLine() {
  const chapter = chapters[index];
  const today = todayISO();
  if (gate !== null) {
    queueAt += 1;
    if (queueAt >= queue.length) {
      if (!current.progress.gates.includes(gate)) current.progress.gates.push(gate);
      const opened = (gate + 1) * 10 + 1;
      message = `Perfect test. Chapter ${opened} is open.`;
      gate = null;
      queue = [];
      saveCurrent();
      return;
    }
    index = queue[queueAt];
    message = `Correct. ${queueAt} of ${queue.length}.`;
    restartChapter();
    return;
  }
  message = recordLine(current.progress, chapter, "clean", today, mode === "preview");
  saveCurrent();
  if (mode === "train" && queue.length) {
    queueAt += 1;
    if (queueAt < queue.length) {
      index = chapters.indexOf(queue[queueAt]);
      message = `${message} Next line.`;
      restartChapter();
    }
  }
}

function chooseChapter(chapterIndex) {
  stopPlay();
  if (!chapterOpen(current.progress, chapters, chapterIndex)) {
    const block = gateBlockFor(current.progress, chapters, chapterIndex);
    if (block !== null) {
      startGate(block);
      return;
    }
    message = "This chapter is locked. Perfect runs of the chapter before it open the next one.";
    render();
    return;
  }
  index = chapterIndex;
  failed = false;
  if (mode === "watch") {
    ply = 0;
    lastMove = null;
    message = chapters[index].name;
    render();
    return;
  }
  restartChapter();
}

function startGate(block) {
  gate = block;
  queue = chapters.slice(block * 10, block * 10 + 10);
  queueAt = 0;
  mode = "train";
  index = block * 10;
  message = `Test chapters ${block * 10 + 1}–${block * 10 + 10}. A perfect score opens the next chapter.`;
  restartChapter();
}

function startTraining() {
  const pool = trainingPool(current.progress, chapters, todayISO());
  if (!pool.length) {
    message = "Nothing to train with these settings. Choose Every line, or preview a chapter until it is learned.";
    render();
    return;
  }
  queue = pool.slice();
  for (let slot = queue.length - 1; slot > 0; slot -= 1) {
    const swap = Math.floor(Math.random() * (slot + 1));
    [queue[slot], queue[swap]] = [queue[swap], queue[slot]];
  }
  queueAt = 0;
  gate = null;
  mode = "train";
  index = chapters.indexOf(queue[0]);
  message = `Training. ${queue.length} ${queue.length === 1 ? "line" : "lines"}.`;
  restartChapter();
}

function setMode(next) {
  stopPlay();
  gate = null;
  queue = [];
  mode = next;
  failed = false;
  if (next === "train") {
    startTraining();
    return;
  }
  if (next === "preview") {
    if (!chapterOpen(current.progress, chapters, index)) index = 0;
    restartChapter();
    return;
  }
  message = "Playing the line.";
  render();
}

function stopPlay() {
  playing = false;
  playAll = false;
  window.clearTimeout(playTimer);
}

function stepPlay() {
  if (!playing || !chapters.length) return;
  if (ply < chapters[index].moves.length) {
    const startPly = ply;
    const move = chapters[index].moves[ply];
    lastMove = { from: move.from, to: move.to };
    ply += 1;
    message = playAll ? "Playing the open chapters." : "Playing the line.";
    render({ animateFrom: startPly });
    playTimer = window.setTimeout(stepPlay, speed === "slow" ? 5000 : 720);
    return;
  }
  if (playAll) {
    const next = nextPlayable(index + 1);
    if (next >= 0) {
      index = next;
      ply = 0;
      lastMove = null;
      message = chapters[index].name;
      render();
      playTimer = window.setTimeout(stepPlay, speed === "slow" ? 5000 : 720);
      return;
    }
  }
  const finishedAll = playAll;
  const nextLocked = playAll && index + 1 < chapters.length && !chapterOpen(current.progress, chapters, index + 1);
  stopPlay();
  if (nextLocked) message = "The next chapter is locked.";
  else message = finishedAll ? "End of the study." : "End of the line.";
  render();
}

function nextPlayable(from) {
  for (let chapterIndex = from; chapterIndex < chapters.length; chapterIndex += 1) {
    if (!chapterOpen(current.progress, chapters, chapterIndex)) return -1;
    if (chapters[chapterIndex].moves.length) return chapterIndex;
  }
  return -1;
}

function startPlay(all) {
  if (playing && playAll === all) {
    stopPlay();
    message = "Paused.";
    render();
    return;
  }
  stopPlay();
  if (nextPlayable(0) < 0) {
    message = "These chapters have no moves to play.";
    render();
    return;
  }
  if (!chapterOpen(current.progress, chapters, index)) {
    index = nextPlayable(0);
    ply = 0;
    lastMove = null;
  }
  if (ply >= chapters[index].moves.length) {
    if (all) {
      const next = nextPlayable(index + 1);
      if (next >= 0) {
        index = next;
        ply = 0;
      } else {
        ply = 0;
      }
    } else {
      ply = 0;
    }
    lastMove = null;
  }
  playing = true;
  playAll = all;
  stepPlay();
}

async function saveCurrent() {
  if (!current) return;
  current.chapters = chapters.length;
  await writeStudy(current);
}

function studyTitle(study) {
  const match = String(study.pgn || "").match(/\[StudyName "([^"]+)"\]/);
  return match ? match[1] : study.name;
}

async function seedBundled() {
  for (const item of BUNDLED) {
    if (studies.some((study) => study.id === item.id || studyTitle(study) === item.name)) continue;
    const response = await fetch(item.file);
    if (!response.ok) continue;
    const study = parseStudy(await response.text(), item.name);
    study.id = item.id;
    study.name = item.name;
    if (item.progress) {
      const progress = await fetch(item.progress);
      if (progress.ok) study.progress = normalizeProgress(await progress.json());
    }
    study.chapters = bindChapters(study).length;
    if (!study.chapters) continue;
    studies.push(study);
    await writeStudy(study);
  }
}

async function importStudy(file) {
  const text = await file.text();
  const study = parseStudy(text, file.name);
  const parsed = bindChapters(study);
  study.chapters = parsed.length;
  if (!parsed.length) {
    alert("That file has no chess chapters.");
    return;
  }
  studies.push(study);
  await writeStudy(study);
  showHome();
}

async function importProgress(file) {
  let raw;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    alert("That progress file could not be read.");
    return;
  }
  current.progress = normalizeProgress(raw);
  chapters = bindChapters(current);
  await saveCurrent();
  message = "Progress copied onto this phone.";
  render();
}

async function exportProgress() {
  const json = JSON.stringify(current.progress, null, 2);
  const filename = `${current.name}.progress.json`;
  const file = new File([json], filename, { type: "application/json" });
  if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({ files: [file], title: filename });
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  link.download = filename;
  link.click();
}

function randomId() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function loadPieces() {
  return Promise.all(PIECE_FILES.map(async (name) => {
    const response = await fetch(`pieces/${name}.svg`);
    if (response.ok) PIECE_SVG[name] = await response.text();
  }));
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(url));
    image.src = url;
  });
}

async function bitmapFor(name, px) {
  const key = `${name}@${px}`;
  if (PIECE_BITMAPS[key]) return PIECE_BITMAPS[key];
  const source = PIECE_SVG[name];
  if (!source) return null;
  const sized = source.replace(/<svg\b([^>]*)>/, (_, attrs) => {
    const cleaned = attrs.replace(/\s(?:width|height)="[^"]*"/g, "");
    return `<svg${cleaned} width="${px}" height="${px}">`;
  });
  const url = URL.createObjectURL(new Blob([sized], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const image = await loadImage(url);
    if (image.decode) await image.decode();
    const bitmap = await createImageBitmap(image);
    const canvas = document.createElement("canvas");
    canvas.width = px;
    canvas.height = px;
    const context = canvas.getContext("2d");
    context.drawImage(bitmap, 0, 0, px, px);
    bitmap.close();
    const pixel = context.getImageData(0, 0, px, px).data;
    let drawn = false;
    for (let offset = 3; offset < pixel.length; offset += 32) {
      if (pixel[offset] > 0) {
        drawn = true;
        break;
      }
    }
    if (!drawn) return null;
    PIECE_BITMAPS[key] = canvas;
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

let pieceJob = 0;
function preparePieces() {
  const job = ++pieceJob;
  const px = piecePx;
  Promise.all(PIECE_FILES.map((name) => bitmapFor(name, px))).then(() => {
    if (job === pieceJob && current) drawBoard();
  }).catch((error) => {
    console.error(error);
  });
}

function fitBoard() {
  const parentWidth = board.parentElement ? board.parentElement.clientWidth : 360;
  const css = Math.max(280, Math.min(parentWidth || 360, 720));
  boardDpr = Math.min(window.devicePixelRatio || 1, 3);
  piecePx = Math.max(40, Math.floor((css * boardDpr) / 8));
  const sizePx = piecePx * 8;
  board.width = sizePx;
  board.height = sizePx;
  const cssSize = sizePx / boardDpr;
  board.style.width = `${cssSize}px`;
  board.style.height = `${cssSize}px`;
  squareCss = cssSize / 8;
  preparePieces();
  if (current) drawBoard();
}

$("back").addEventListener("click", showHome);
$("import-study").addEventListener("change", (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (file) importStudy(file);
});
$("import-progress").addEventListener("change", (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (file) importProgress(file);
});
$("export-progress").addEventListener("click", exportProgress);
$("delete-study").addEventListener("click", async () => {
  if (!current || !confirm(`Delete ${current.name} from this phone?`)) return;
  await removeStudy(current.id);
  studies = studies.filter((study) => study.id !== current.id);
  showHome();
});
$("mode-watch").addEventListener("click", () => { closeSheet(); setMode("watch"); });
$("mode-preview").addEventListener("click", () => { closeSheet(); setMode("preview"); });
$("mode-train").addEventListener("click", () => { closeSheet(); setMode("train"); });
$("menu").addEventListener("click", () => { $("sheet").hidden = !$("sheet").hidden; });
$("sheet-close").addEventListener("click", closeSheet);
$("sheet").addEventListener("click", (event) => { if (event.target === $("sheet")) closeSheet(); });
$("play").addEventListener("click", () => startPlay(false));
$("play-all").addEventListener("click", () => startPlay(true));
function goTo(target) {
  if (mode !== "watch" || gate || !chapters[index]) return;
  stopPlay();
  const end = chapters[index].moves.length;
  const next = Math.max(0, Math.min(target, end));
  if (next === ply) {
    render();
    return;
  }
  const startPly = ply;
  ply = next;
  const previous = next ? chapters[index].moves[next - 1] : null;
  lastMove = previous ? { from: previous.from, to: previous.to } : null;
  render(Math.abs(next - startPly) <= 2 ? { animateFrom: startPly } : undefined);
}
$("to-start").addEventListener("click", () => goTo(0));
$("backward").addEventListener("click", () => goTo(ply - 1));
$("forward").addEventListener("click", () => goTo(ply + 1));
$("to-end").addEventListener("click", () => goTo(chapters[index] ? chapters[index].moves.length : 0));
$("flip").addEventListener("click", () => setSide(trainee() === "b" ? "white" : "black"));
$("side-white").addEventListener("click", () => setSide("white"));
$("side-black").addEventListener("click", () => setSide("black"));
$("side-auto").addEventListener("click", () => setSide("auto"));
$("speed").addEventListener("click", () => {
  speed = speed === "fast" ? "slow" : "fast";
  render();
});
$("scope").addEventListener("change", () => {
  current.progress.training.scope = $("scope").value;
  saveCurrent();
});
$("scope-count").addEventListener("change", () => {
  current.progress.training.count = Math.max(1, Number($("scope-count").value) || 10);
  saveCurrent();
});
board.addEventListener("pointerdown", onPointerDown);
board.addEventListener("pointermove", onPointerMove);
board.addEventListener("pointerup", onPointerUp);
board.addEventListener("pointercancel", onPointerUp);
board.addEventListener("contextmenu", (event) => event.preventDefault());
window.addEventListener("resize", fitBoard);

loadPieces().then(async () => {
  studies = await readStudies();
  await seedBundled();
  fitBoard();
  showHome();
});
