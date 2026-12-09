import { Chess } from "./vendor/chess.js";
import { chaptersFromText } from "./study-text.js";
import { formatClock, playedMove, shownMs, withTurn } from "./clock.js";
import {
  BLOCK_SIZE,
  chapterOpen,
  emptyProgress,
  gateBlockFor,
  gateLines,
  lineIdFor,
  normalizeProgress,
  pendingGate,
  recordLine,
  studyStats,
  parseTrainSpec,
  todayISO,
  trainingPool,
  unlockText,
} from "./progress.js";

const $ = (id) => document.getElementById(id);
const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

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
let succeeded = false;
let runMistakes = 0;
let retryGate = null;
let lastGateOrder = [];
let confirmWait = null;
let queue = [];
let queueAt = 0;
let gate = null;
let lastMove = null;
let slide = null;
let slideToken = 0;
let drag = null;
let studyTab = "board";
let lastCopyHeight = -1;
let screen = "home";
let live = null;
let liveMinutes = 5;
let liveIncrement = 0;
let liveSound = true;
let liveFacing = "across";
let clockTimer = null;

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

function parseStudy(text, fallbackName) {
  const parsed = chaptersFromText(text);
  return {
    id: randomId(),
    name: fallbackName.replace(/\.(pgn|txt)$/i, "") || "Study",
    pgn: text,
    progress: emptyProgress(),
    chapters: parsed.length,
  };
}

function bindChapters(study) {
  return chaptersFromText(study.pgn).map((chapter) => {
    chapter.lineId = lineIdFor(study.progress, chapter.headers.ProgressId, chapter.signature);
    return chapter;
  });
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
  const saved = current && (current.side || (current.progress && current.progress.side));
  if (saved === "white" || saved === "black" || saved === "auto") return saved;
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
  current.progress.side = side;
  saveCurrent();
  if ((mode === "preview" || mode === "train") && trainee() !== before) {
    restartChapter();
    return;
  }
  if (side === "white") message = "Every chapter is played from White.";
  else if (side === "black") message = "Every chapter is played from Black.";
  else message = "Automatic. Each chapter uses its own color.";
  render();
}

function closeSheet() {
  $("sheet").hidden = true;
}

function showStudyTab(tab) {
  studyTab = tab;
  for (const name of ["board", "stats"]) {
    const pane = $(`pane-${name}`);
    const button = $(`tab-${name}`);
    if (pane) pane.hidden = name !== tab;
    if (button) {
      button.classList.toggle("tab-on", name === tab);
      button.setAttribute("aria-selected", name === tab ? "true" : "false");
    }
  }
  if (tab === "board") requestAnimationFrame(() => fitBoard());
}

function showHome() {
  stopPlay();
  holdLive();
  closeSheet();
  drag = null;
  current = null;
  screen = "home";
  $("home").hidden = false;
  $("study").hidden = true;
  $("live").hidden = true;
  $("app-header").hidden = false;
  $("back").hidden = true;
  $("menu").hidden = true;
  $("title").textContent = "Local Study";
  const list = $("study-list");
  list.innerHTML = "";
  if (!studies.length) {
    list.innerHTML = "<li><p class='empty-studies'>No studies on this phone yet.</p></li>";
    return;
  }
  for (const study of studies) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "study-card";
    const name = document.createElement("strong");
    name.textContent = study.name;
    const meta = document.createElement("span");
    const count = study.chapters || 0;
    meta.textContent = `${count} ${count === 1 ? "chapter" : "chapters"}`;
    button.append(name, meta);
    button.addEventListener("click", () => openStudy(study.id));
    const exp = document.createElement("button");
    exp.type = "button";
    exp.className = "export-mini";
    exp.textContent = "Export";
    exp.setAttribute("aria-label", `Export progress for ${study.name}`);
    exp.addEventListener("click", () => exportStudyProgress(study));
    item.className = "study-row";
    item.append(button, exp);
    list.append(item);
  }
}

function openStudy(id) {
  current = studies.find((study) => study.id === id);
  if (!current) return;
  current.progress = normalizeProgress(current.progress);
  if (!current.side && current.progress.side) current.side = current.progress.side;
  chapters = bindChapters(current);
  index = 0;
  ply = 0;
  failed = false;
  succeeded = false;
  runMistakes = 0;
  retryGate = null;
  queue = [];
  gate = null;
  mode = "watch";
  message = chapters.length ? "Watch plays the moves. Preview is how a chapter unlocks." : "This file has no chapters.";
  screen = "study";
  $("home").hidden = true;
  $("study").hidden = false;
  $("live").hidden = true;
  $("back").hidden = false;
  $("back").setAttribute("aria-label", "Studies");
  $("menu").hidden = false;
  $("app-header").hidden = false;
  $("title").textContent = current.name;
  showStudyTab("board");
  $("scope").value = current.progress.training.scope;
  $("scope-count").value = trainFieldValue(current.progress.training);
  refreshTrainReady();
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
  const testing = gate !== null;
  const hideName = testing || mode === "train";
  $("chapter-label").hidden = hideName;
  $("chapter-label").textContent = hideName || !chapters[index] ? "" : `${index + 1}. ${chapters[index].name}`;
  const learning = mode === "preview" || mode === "train" || mode === "test" || gate !== null;
  if (gate !== null && queue.length) {
    $("reps").textContent = `Test ${queueAt + 1} of ${queue.length}. A perfect score opens the next chapter.`;
  } else {
    $("reps").textContent = learning && chapters[index] ? unlockText(current.progress, chapters, index) : "";
  }
  const stats = studyStats(current.progress, chapters, todayISO());
  $("stat-streak").textContent = String(stats.streak);
  $("stat-streak-note").textContent = stats.streakNote;
  $("stat-today").textContent = String(stats.todayValue);
  $("stat-today-note").textContent = stats.todayNote;
  $("stat-learned").textContent = String(stats.learned);
  $("stat-learned-note").textContent = stats.learnedNote;
  $("stat-left").textContent = String(stats.left);
  $("stat-left-note").textContent = stats.leftNote;
  $("scope").disabled = testing;
  $("scope-count").disabled = testing;
  $("apply-train").disabled = testing;
  const bar = $("board-bar");
  const hideBar = mode !== "watch" || gate !== null;
  const wasHidden = bar.hidden;
  bar.hidden = hideBar;
  const chapterScroll = $("chapter-scroll");
  const hideList = mode === "train" || mode === "test" || gate !== null;
  const listWasHidden = chapterScroll ? chapterScroll.hidden : false;
  if (chapterScroll) chapterScroll.hidden = hideList;
  const copy = document.querySelector(".board-copy");
  const copyHeight = copy ? copy.offsetHeight : 0;
  const verdictWasHidden = $("verdict").hidden;
  if (studyTab === "board" && (wasHidden !== hideBar || copyHeight !== lastCopyHeight || listWasHidden !== hideList || verdictWasHidden !== (!failed && !succeeded))) {
    lastCopyHeight = copyHeight;
    requestAnimationFrame(() => fitBoard());
  }
  $("play").classList.toggle("is-playing", playing && !playAll);
  $("play-all").classList.toggle("is-playing", playing && playAll);
  $("play").setAttribute("aria-label", playing && !playAll ? "Pause" : "Play");
  $("play-all").setAttribute("aria-label", playing && playAll ? "Pause" : "Play all");
  $("mode-watch").classList.toggle("mode-on", mode === "watch" && gate === null);
  $("mode-preview").classList.toggle("mode-on", mode === "preview");
  $("mode-train").classList.toggle("mode-on", mode === "train" && gate === null);
  const testDue = pendingGate(current.progress, chapters) !== null;
  $("mode-test").classList.toggle("mode-on", mode === "test" || gate !== null);
  $("mode-test").classList.toggle("needs-test", testDue);
  $("mode-test").setAttribute("aria-label", testDue ? "Test, required to open the next chapters" : "Test");
  $("speed-slow").classList.toggle("mode-on", speed === "slow");
  $("speed-fast").classList.toggle("mode-on", speed === "fast");
  $("side-white").classList.toggle("mode-on", activeSide() === "white");
  $("side-black").classList.toggle("mode-on", activeSide() === "black");
  $("side-auto").classList.toggle("mode-on", activeSide() === "auto");
  const verdict = $("verdict");
  verdict.hidden = !failed && !succeeded;
  verdict.innerHTML = "";
  if (failed || succeeded) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = "Repeat";
    button.classList.toggle("good", succeeded);
    button.addEventListener("click", () => {
      if (retryGate !== null) {
        const block = retryGate;
        retryGate = null;
        startGate(block);
        return;
      }
      restartChapter();
    });
    verdict.append(button);
  }
  const list = $("chapters");
  const scroller = $("chapter-scroll");
  const savedScroll = scroller ? scroller.scrollTop : 0;
  const previousIndex = list.dataset.index;
  list.innerHTML = "";
  chapters.forEach((chapter, chapterIndex) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    const open = chapterOpen(current.progress, chapters, chapterIndex);
    const reps = current.progress.lines[chapter.lineId]?.perfect || 0;
    const name = document.createElement("span");
    name.className = "chapter-name";
    const conceal = (gate !== null || mode === "train") && chapterIndex === index;
    const title = conceal ? `${chapterIndex + 1}.` : `${chapterIndex + 1}. ${chapter.name}`;
    if (!open) {
      const icon = document.createElement("span");
      icon.className = "lock";
      icon.textContent = "🔒 ";
      name.append(icon, document.createTextNode(title));
    } else {
      name.textContent = title;
    }
    button.replaceChildren(name);
    button.classList.toggle("current", chapterIndex === index);
    button.classList.toggle("locked", !open);
    if (open) {
      const pill = document.createElement("span");
      pill.className = reps >= 10 ? "pill done" : "pill";
      pill.textContent = reps >= 10 ? "Unlocked" : `${reps}/10`;
      button.append(pill);
    }
    button.addEventListener("click", () => chooseChapter(chapterIndex));
    item.append(button);
    list.append(item);
  });
  list.dataset.index = String(index);
  if (!scroller) return;
  scroller.scrollTop = savedScroll;
  if (previousIndex !== String(index)) {
    const currentButton = list.querySelector("button.current");
    if (currentButton) {
      const box = scroller.getBoundingClientRect();
      const row = currentButton.getBoundingClientRect();
      if (row.top < box.top) scroller.scrollTop -= box.top - row.top + 8;
      else if (row.bottom > box.bottom) scroller.scrollTop += row.bottom - box.bottom + 8;
    }
  }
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
  const chess = square && chapters.length && !playing && !slide && current && chapterOpen(current.progress, chapters, index) ? position() : null;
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
  if (!chapters.length || playing || slide || !current || !chapterOpen(current.progress, chapters, index)) return;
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

function castleLanding(chess, from, to) {
  const moves = chess.moves({ square: from, verbose: true });
  if (moves.some((move) => move.to === to)) return to;
  const piece = chess.get(from);
  const occupier = chess.get(to);
  if (!piece || piece.type !== "k" || !occupier || occupier.type !== "r" || occupier.color !== piece.color) return to;
  const castle = moves.find((move) => {
    const flags = move.flags || "";
    const kingside = flags.includes("k");
    const queenside = flags.includes("q");
    if (!kingside && !queenside) return false;
    const file = move.to.charCodeAt(0) + (kingside ? 1 : -2);
    return `${String.fromCharCode(file)}${move.to[1]}` === to;
  });
  return castle ? castle.to : to;
}

function tryMove(from, to, dragged) {
  const chapter = chapters[index];
  const expected = chapter.moves[ply];
  const chess = position();
  if (!expected || chess.turn() !== trainee()) {
    selected = "";
    return;
  }
  const landing = castleLanding(chess, from, to);
  const choices = chess.moves({ square: from, verbose: true }).filter((move) => move.to === landing);
  if (!choices.length) {
    selected = "";
    render();
    return;
  }
  const finish = (promotion) => {
    const match = choices.find((move) => (move.promotion || "") === promotion);
    const uci = from + landing + (promotion || "");
    const expectedUci = expected.from + expected.to + expected.promotion;
    selected = "";
    if (!match || uci !== expectedUci) {
      selected = "";
      if (mode === "watch") {
        message = "That is not the move in this line.";
        render();
        return;
      }
      if (gate !== null) {
        const opened = (gate + 1) * BLOCK_SIZE + 1;
        retryGate = gate;
        gate = null;
        queue = [];
        queueAt = 0;
        failed = true;
        succeeded = false;
        runMistakes = 0;
        message = `A mistake ended the test. A perfect score is required before chapter ${opened} opens.`;
        render();
        return;
      }
      runMistakes += 1;
      failed = true;
      succeeded = false;
      message = "Not the move in this line. This run does not count unless you start again with no mistakes.";
      render();
      return;
    }
    const startPly = ply;
    ply += 1;
    lastMove = { from, to: landing };
    playOpponent();
    const sameChapter = chapters[index] === chapter;
    if (ply >= chapter.moves.length && sameChapter) {
      if (mode === "watch") message = "End of the line.";
      else finishLine();
    }
    const stillHere = chapters[index] === chapter && ply >= startPly;
    if (!stillHere) return;
    if (ply < chapter.moves.length && runMistakes === 0) message = "Your move.";
    render({ animateFrom: dragged ? startPly + 1 : startPly });
  };
  if (choices.some((move) => move.promotion)) {
    const wanted = expected.promotion || "q";
    finish(wanted);
    return;
  }
  finish("");
}

function loadLiveSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem("local-study-live-clock") || "");
    if (!saved || typeof saved !== "object") return;
    const minutes = Math.round(Number(saved.minutes));
    const increment = Math.round(Number(saved.increment));
    if (minutes >= 1 && minutes <= 60) liveMinutes = minutes;
    if (increment >= 0 && increment <= 30) liveIncrement = increment;
    liveSound = saved.sound !== false;
    if (saved.facing === "side" || saved.facing === "across") liveFacing = saved.facing;
  } catch {
    /* keep the defaults */
  }
}

function saveLiveSettings() {
  try {
    localStorage.setItem("local-study-live-clock", JSON.stringify({
      minutes: liveMinutes,
      increment: liveIncrement,
      sound: liveSound,
      facing: liveFacing,
    }));
  } catch {
    /* the choice still applies for this session */
  }
}

function resetLive() {
  stopClockTimer();
  live = {
    clock: {
      w: liveMinutes * 60_000,
      b: liveMinutes * 60_000,
      inc: liveIncrement * 1_000,
      turn: null,
      stamp: performance.now(),
    },
    moves: { w: 0, b: 0 },
    started: false,
    paused: false,
    result: "",
    side: "w",
  };
  if (screen === "live") paintLive();
}

function showLive() {
  stopPlay();
  closeSheet();
  drag = null;
  screen = "live";
  if (!live) resetLive();
  $("home").hidden = true;
  $("study").hidden = true;
  $("live").hidden = false;
  $("app-header").hidden = true;
  $("live-sheet").hidden = true;
  paintLive();
}

function holdLive() {
  if (!live || !live.clock || !live.clock.turn || live.result) return;
  live.side = live.clock.turn;
  live.paused = true;
  live.clock = withTurn(live.clock, null, performance.now());
  stopClockTimer();
}

function toggleLive() {
  if (!live || live.result) return;
  if (live.clock.turn) {
    holdLive();
    paintLive();
    return;
  }
  live.paused = false;
  live.started = true;
  live.clock = withTurn(live.clock, live.side || "w", performance.now());
  paintLive();
}

function tapLive(color) {
  if (!live || live.result || !live.clock) return;
  if (!live.clock.turn) {
    live.paused = false;
    live.started = true;
    live.clock = withTurn(live.clock, live.side || "w", performance.now());
    paintLive();
    return;
  }
  if (live.clock.turn !== color) return;
  const played = playedMove(live.clock, color, performance.now());
  live.clock = played.clock;
  if (played.expired) {
    live.result = color;
    live.paused = false;
    liveClick(true);
    paintLive();
    return;
  }
  live.moves[color] += 1;
  live.side = played.clock.turn;
  liveClick(false);
  paintLive();
}

function setLiveFacing(facing) {
  liveFacing = facing === "side" ? "side" : "across";
  saveLiveSettings();
  if (screen === "live") paintLive();
}

function openLiveSettings() {
  holdLive();
  $("live-minutes").value = String(liveMinutes);
  $("live-increment").value = String(liveIncrement);
  $("live-minutes-value").textContent = String(liveMinutes);
  $("live-increment-value").textContent = String(liveIncrement);
  $("live-sheet").hidden = false;
  paintLive();
}

function applyLiveSettings() {
  const minutes = Math.round(Number($("live-minutes").value));
  const increment = Math.round(Number($("live-increment").value));
  const changed = minutes !== liveMinutes || increment !== liveIncrement;
  if (minutes >= 1 && minutes <= 60) liveMinutes = minutes;
  if (increment >= 0 && increment <= 30) liveIncrement = increment;
  saveLiveSettings();
  $("live-sheet").hidden = true;
  if (changed || !live.started) resetLive();
  else paintLive();
}

function paintLive() {
  if (!live) return;
  $("live").classList.toggle("face-side", liveFacing === "side");
  $("live").classList.toggle("face-across", liveFacing !== "side");
  $("live-facing").setAttribute("aria-label", liveFacing === "side" ? "Times face the sides" : "Far time is turned around");
  $("live-face-across").classList.toggle("mode-on", liveFacing !== "side");
  $("live-face-side").classList.toggle("mode-on", liveFacing === "side");
  paintLiveFace("b", "live-top", "live-time-top", "live-moves-top", "live-inc-top");
  paintLiveFace("w", "live-bottom", "live-time-bottom", "live-moves-bottom", "live-inc-bottom");
  $("live-play").classList.toggle("is-running", Boolean(live.clock.turn));
  $("live-play").setAttribute("aria-label", live.clock.turn ? "Pause" : "Play");
  $("live-sound").classList.toggle("is-muted", !liveSound);
  $("live-sound").setAttribute("aria-pressed", liveSound ? "true" : "false");
  $("live-sound").setAttribute("aria-label", liveSound ? "Sound on" : "Sound off");
  armLive();
}

function paintLiveFace(color, faceId, timeId, movesId, incId) {
  const face = $(faceId);
  const ms = shownMs(live.clock, color, performance.now());
  const running = live.clock.turn === color;
  face.classList.toggle("running", running && !live.result);
  face.classList.toggle("flagged", live.result === color);
  $(timeId).querySelector(".live-digits").textContent = formatClock(ms);
  $(movesId).textContent = `${live.moves[color]} ${live.moves[color] === 1 ? "move" : "moves"}`;
  $(incId).textContent = live.clock.inc ? `+${Math.round(live.clock.inc / 1000)}` : "";
  fitLiveFace(face);
  const name = color === "w" ? "White" : "Black";
  const moveWord = live.moves[color] === 1 ? "move" : "moves";
  face.setAttribute("aria-label", `${name}, ${formatClock(ms)}, ${live.moves[color]} ${moveWord}${running ? ", running" : ""}`);
}

function fitLiveFace(face) {
  const turn = face.querySelector(".live-face-turn");
  const time = face.querySelector(".live-time");
  const meta = face.querySelector(".live-meta");
  if (!turn || !time) return;
  const side = $("live").classList.contains("face-side");
  const boxW = Math.max(0, (side ? face.clientHeight : face.clientWidth) - 28);
  const boxH = Math.max(0, (side ? face.clientWidth : face.clientHeight) - 28);
  if (boxW < 40 || boxH < 40) return;
  let size = Math.floor(boxH * 0.86);
  for (let pass = 0; pass < 8; pass += 1) {
    time.style.fontSize = `${size}px`;
    if (meta) meta.style.fontSize = `${Math.max(16, Math.round(size * 0.14))}px`;
    const scale = Math.min(boxW / Math.max(turn.offsetWidth, 1), boxH / Math.max(turn.offsetHeight, 1));
    if (scale >= 0.98) break;
    const next = Math.max(40, Math.floor(size * scale * 0.98));
    if (next === size) break;
    size = next;
  }
}

function armLive() {
  if (screen !== "live" || !live || live.result || !live.clock || !live.clock.turn) {
    stopClockTimer();
    return;
  }
  if (shownMs(live.clock, live.clock.turn, performance.now()) <= 0) {
    flagLive();
    return;
  }
  startClockTimer();
}

function flagLive() {
  if (!live || live.result || !live.clock || !live.clock.turn) return;
  const color = live.clock.turn;
  live.clock = { ...withTurn(live.clock, null, performance.now()), [color]: 0 };
  live.result = color;
  live.paused = false;
  liveClick(true);
  paintLive();
}

function clickContext() {
  const context = liveClick.context || new AudioContext();
  liveClick.context = context;
  if (context.state === "suspended") context.resume();
  return context;
}

function loadClick() {
  if (liveClick.buffer || liveClick.loading) return;
  liveClick.loading = true;
  const context = clickContext();
  fetch("clock-click.wav")
    .then((response) => response.arrayBuffer())
    .then((bytes) => context.decodeAudioData(bytes))
    .then((buffer) => { liveClick.buffer = buffer; })
    .catch(() => { liveClick.loading = false; });
}

function liveClick(flag) {
  if (!liveSound) return;
  loadClick();
  const play = () => {
    const buffer = liveClick.buffer;
    if (!buffer) return;
    const context = clickContext();
    const source = context.createBufferSource();
    const level = context.createGain();
    source.buffer = buffer;
    level.gain.value = 0.9;
    source.connect(level).connect(context.destination);
    source.start();
  };
  play();
  if (flag) window.setTimeout(play, 130);
}

function startClockTimer() {
  if (clockTimer !== null) return;
  clockTimer = window.setInterval(tickClock, 100);
}

function stopClockTimer() {
  if (clockTimer === null) return;
  window.clearInterval(clockTimer);
  clockTimer = null;
}

function tickClock() {
  if (screen !== "live" || !live || !live.clock || !live.clock.turn) {
    stopClockTimer();
    return;
  }
  if (shownMs(live.clock, live.clock.turn, performance.now()) <= 0) {
    flagLive();
    return;
  }
  paintLiveFace(live.clock.turn, live.clock.turn === "w" ? "live-bottom" : "live-top", live.clock.turn === "w" ? "live-time-bottom" : "live-time-top", live.clock.turn === "w" ? "live-moves-bottom" : "live-moves-top", live.clock.turn === "w" ? "live-inc-bottom" : "live-inc-top");
}

loadLiveSettings();

function playOpponent() {
  const chapter = chapters[index];
  while (ply < chapter.moves.length && chapter.moves[ply].color !== trainee()) {
    const move = chapter.moves[ply];
    lastMove = { from: move.from, to: move.to };
    ply += 1;
  }
}

function restartChapter(options) {
  const keepMessage = options && options.keepMessage;
  stopPlay();
  ply = 0;
  failed = false;
  succeeded = false;
  runMistakes = 0;
  selected = "";
  lastMove = null;
  if (!keepMessage) message = trainee() === "b" ? "Your move as Black." : "Your move as White.";
  playOpponent();
  if (!keepMessage && ply >= chapters[index].moves.length) message = "This chapter has no moves for you.";
  render(ply > 0 && ply <= 2 ? { animateFrom: 0 } : undefined);
}

function finishLine() {
  const chapter = chapters[index];
  const today = todayISO();
  if (gate !== null) {
    queueAt += 1;
    if (queueAt >= queue.length) {
      if (!current.progress.gates.includes(gate)) current.progress.gates.push(gate);
      const opened = (gate + 1) * BLOCK_SIZE + 1;
      message = `Perfect test. Chapter ${opened} is open.`;
      gate = null;
      queue = [];
      retryGate = null;
      mode = "watch";
      succeeded = false;
      failed = false;
      runMistakes = 0;
      saveCurrent();
      return;
    }
    index = chapters.indexOf(queue[queueAt]);
    message = `Correct. ${queueAt} of ${queue.length}.`;
    restartChapter({ keepMessage: true });
    return;
  }
  if (mode === "preview" && runMistakes > 0) {
    recordLine(current.progress, chapter, "shaky", today, false);
    message = "This preview had a mistake, so it does not count. Try again from the start.";
    succeeded = false;
    failed = true;
  } else {
    message = recordLine(current.progress, chapter, "clean", today, mode === "preview");
    if (mode === "preview") {
      succeeded = true;
      failed = false;
    }
  }
  saveCurrent();
  if (mode === "preview") return;
  if (mode === "train" && queue.length) {
    queueAt += 1;
    failed = false;
    succeeded = false;
    if (queueAt < queue.length) {
      index = chapters.indexOf(queue[queueAt]);
      message = `${message} Next line.`;
      restartChapter({ keepMessage: true });
    }
  }
}

function chooseChapter(chapterIndex) {
  stopPlay();
  showStudyTab("board");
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
  succeeded = false;
  runMistakes = 0;
  retryGate = null;
  if (mode === "watch") {
    ply = 0;
    lastMove = null;
    message = chapters[index].name;
    render();
    return;
  }
  restartChapter();
}

function shuffleLines(lines) {
  const order = lines.slice();
  for (let slot = order.length - 1; slot > 0; slot -= 1) {
    const swap = Math.floor(Math.random() * (slot + 1));
    [order[slot], order[swap]] = [order[swap], order[slot]];
  }
  return order;
}

function sameOrder(left, right) {
  return left.length === right.length && left.every((line, index) => line === right[index]);
}

function startGate(block) {
  const lines = gateLines(current.progress, chapters, block);
  if (!lines.length) {
    message = "Learn these chapters before the test.";
    render();
    return;
  }
  let order = shuffleLines(lines);
  if (lines.length > 1 && sameOrder(order, lastGateOrder)) order.push(order.shift());
  lastGateOrder = order.slice();
  gate = block;
  queue = order;
  queueAt = 0;
  retryGate = null;
  mode = "test";
  index = chapters.indexOf(queue[0]);
  const noun = queue.length === 1 ? "chapter" : "chapters";
  message = `Test of all ${queue.length} ${noun} learned so far. A perfect score opens the next chapter.`;
  restartChapter({ keepMessage: true });
}

function trainFieldValue(training) {
  if (training.from && training.to) return `${training.from}-${training.to}`;
  return String(training.count || 10);
}

let toastTimer = 0;

function showToast(text) {
  const toast = $("toast");
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 2800);
}

function trainingVerdict() {
  const spec = parseTrainSpec($("scope-count").value);
  const scope = $("scope").value;
  if (spec.from > 0 && spec.to >= spec.from) {
    const span = rangeChapterState(spec.from, spec.to);
    if (!span.present) return { ok: false, spec, message: `This study has no chapters ${spec.from}–${spec.to}.` };
    if (span.locked) {
      const noun = span.locked === 1 ? "chapter is" : "chapters are";
      return { ok: false, spec, message: `${span.locked} ${noun} still locked in ${spec.from}–${spec.to}.` };
    }
    const noun = span.present === 1 ? "line" : "lines";
    return { ok: true, spec, message: `Ready. Chapters ${spec.from}–${spec.to}, ${span.present} ${noun}.` };
  }
  const draft = {
    ...current.progress,
    training: { scope, count: spec.count, from: 0, to: 0 },
  };
  const pool = trainingPool(draft, chapters, todayISO(), true);
  if (!pool.length) {
    const message = scope === "learned"
      ? "No learned chapters are ready to train."
      : "No open chapters match that choice.";
    return { ok: false, spec, message };
  }
  if (scope === "count" && pool.length < spec.count) {
    const noun = pool.length === 1 ? "chapter is" : "chapters are";
    return { ok: false, spec, message: `Only ${pool.length} ${noun} open.` };
  }
  const noun = pool.length === 1 ? "line" : "lines";
  return { ok: true, spec, message: `Ready. ${pool.length} ${noun}.` };
}

function markTrainReady(text) {
  const ready = $("train-ready");
  ready.hidden = !text;
  ready.textContent = text || "";
  $("apply-train").classList.toggle("applied", Boolean(text));
}

function refreshTrainReady() {
  if (!current) return;
  const verdict = trainingVerdict();
  const saved = current.progress.training;
  const spec = verdict.spec;
  const sameRange = saved.from === spec.from && saved.to === spec.to;
  const sameCount = spec.from || saved.count === spec.count;
  if (verdict.ok && saved.scope === $("scope").value && sameRange && sameCount) markTrainReady(verdict.message);
  else markTrainReady("");
}

function applyTraining() {
  if (!current) return;
  const verdict = trainingVerdict();
  if (!verdict.ok) {
    markTrainReady("");
    showToast(verdict.message);
    return;
  }
  const spec = verdict.spec;
  current.progress.training.scope = $("scope").value;
  current.progress.training.from = spec.from;
  current.progress.training.to = spec.to;
  current.progress.training.count = spec.count;
  $("scope-count").value = trainFieldValue(current.progress.training);
  saveCurrent();
  markTrainReady(verdict.message);
}

function rangeChapterState(from, to) {
  let present = 0;
  let locked = 0;
  for (let index = from - 1; index < to && index < chapters.length; index += 1) {
    if (index < 0 || !chapters[index].moves.length) continue;
    present += 1;
    if (!chapterOpen(current.progress, chapters, index)) locked += 1;
  }
  return { present, locked };
}

function startTraining() {
  const train = current.progress.training;
  const ranged = train.from > 0 && train.to >= train.from;
  const pool = trainingPool(current.progress, chapters, todayISO());
  const span = ranged ? rangeChapterState(train.from, train.to) : { present: 0, locked: 0 };
  if (!pool.length) {
    mode = "watch";
    if (ranged && span.present && span.locked === span.present) {
      message = `Chapters ${train.from}–${train.to} are locked. Preview the earlier chapters to open them.`;
    } else if (ranged) {
      message = `Chapters ${train.from}–${train.to} have no open lines to train.`;
    } else {
      message = "Nothing to train with these settings. Choose Every line, or preview a chapter until it is learned.";
    }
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
  const noun = queue.length === 1 ? "line" : "lines";
  if (ranged && span.locked) {
    const held = span.locked === 1 ? "1 chapter is" : `${span.locked} chapters are`;
    message = `Training the open chapters in ${train.from}–${train.to}. ${held} still locked.`;
  } else if (ranged) {
    message = `Training chapters ${train.from}–${train.to}. ${queue.length} ${noun}, random order.`;
  } else {
    message = `Training. ${queue.length} ${noun}.`;
  }
  restartChapter({ keepMessage: true });
}

function setMode(next) {
  stopPlay();
  gate = null;
  queue = [];
  retryGate = null;
  mode = next;
  failed = false;
  succeeded = false;
  runMistakes = 0;
  if (next === "train") {
    startTraining();
    return;
  }
  if (next === "test") {
    const block = pendingGate(current.progress, chapters);
    if (block === null) {
      mode = "watch";
      message = "The test opens after every 10 chapters are learned. It includes every chapter learned so far, and it cannot be changed.";
      render();
      return;
    }
    startGate(block);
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
  current.progressCleared = false;
  if (current.progress.side) current.side = current.progress.side;
  chapters = bindChapters(current);
  await saveCurrent();
  message = "Progress copied onto this phone.";
  render();
}

async function exportStudyProgress(study) {
  if (!study) return;
  const progress = normalizeProgress(study.progress);
  if (!progress.side && (study.side === "white" || study.side === "black" || study.side === "auto")) {
    progress.side = study.side;
  }
  const json = JSON.stringify(progress, null, 2);
  const filename = `${study.name}.progress.json`;
  const file = new File([json], filename, { type: "application/json" });
  try {
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: filename });
      return;
    }
  } catch (error) {
    if (error && error.name === "AbortError") return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  link.download = filename;
  link.click();
}

function exportProgress() {
  if (current) return exportStudyProgress(current);
}

function clearedProgress(study) {
  const progress = emptyProgress();
  const side = study.side || (study.progress && study.progress.side) || "";
  if (side === "white" || side === "black" || side === "auto") progress.side = side;
  return progress;
}

function askConfirm(message, acceptLabel) {
  return new Promise((resolve) => {
    $("confirm-text").textContent = message;
    $("confirm-ok").textContent = acceptLabel;
    $("confirm").hidden = false;
    confirmWait = resolve;
  });
}

function answerConfirm(accepted) {
  const resolve = confirmWait;
  confirmWait = null;
  $("confirm").hidden = true;
  if (resolve) resolve(accepted);
}

async function resetStudyProgress(study) {
  if (!study) return;
  const name = study.name || "this study";
  const accepted = await askConfirm(
    `Delete the progress for ${name}? This cannot be undone. The chapters stay, and you start again from chapter 1.`,
    "Delete progress"
  );
  if (!accepted) return;
  study.progress = clearedProgress(study);
  study.progressCleared = true;
  study.side = study.progress.side;
  await writeStudy(study);
  if (!current || current.id !== study.id) {
    showHome();
    return;
  }
  stopPlay();
  closeSheet();
  chapters = bindChapters(current);
  index = 0;
  ply = 0;
  failed = false;
  succeeded = false;
  runMistakes = 0;
  retryGate = null;
  lastGateOrder = [];
  queue = [];
  queueAt = 0;
  gate = null;
  mode = "watch";
  message = "Progress cleared. Chapter 1 is ready.";
  $("scope").value = current.progress.training.scope;
  $("scope-count").value = trainFieldValue(current.progress.training);
  refreshTrainReady();
  render();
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
  const stage = $("board-stage");
  const column = stage ? stage.closest(".board-column") : null;
  const pane = stage ? stage.closest(".pane-board") : null;
  const parentWidth = stage ? stage.clientWidth : 360;
  if (!stage || !column || !pane || parentWidth < 8) return;
  const wide = window.matchMedia("(min-width: 900px) and (min-height: 700px) and (orientation: landscape)").matches;
  const scroll = $("chapter-scroll");
  let used = 0;
  for (const child of column.children) {
    if (child === stage || child.hidden) continue;
    const style = getComputedStyle(child);
    used += child.offsetHeight + parseFloat(style.marginTop) + parseFloat(style.marginBottom);
  }
  const paneStyle = getComputedStyle(pane);
  const stageStyle = getComputedStyle(stage);
  const inner = pane.clientHeight - parseFloat(paneStyle.paddingTop) - parseFloat(paneStyle.paddingBottom);
  const stageMargin = parseFloat(stageStyle.marginTop) + parseFloat(stageStyle.marginBottom);
  let reserve = 0;
  if (!wide && scroll && !scroll.hidden && pane.contains(scroll)) {
    const scrollStyle = getComputedStyle(scroll);
    const minList = parseFloat(scrollStyle.minHeight) || 120;
    const margins = parseFloat(scrollStyle.marginTop) + parseFloat(scrollStyle.marginBottom);
    const tablet = window.matchMedia("(min-width: 700px) and (min-height: 700px)").matches;
    const want = tablet ? Math.max(minList, Math.min(260, Math.round(inner * 0.24))) : minList;
    const boardFloor = Math.round(Math.min(parentWidth, parentWidth * 0.86));
    const maxReserve = Math.max(minList, inner - used - stageMargin - boardFloor);
    reserve = Math.min(want, maxReserve) + margins;
  }
  const room = inner - used - stageMargin - reserve;
  const css = Math.floor(Math.min(parentWidth, Math.max(room, 0)));
  if (css < 64) return;
  boardDpr = Math.min(window.devicePixelRatio || 1, 3);
  piecePx = Math.max(40, Math.floor((css * boardDpr) / 8));
  const sizePx = piecePx * 8;
  board.width = sizePx;
  board.height = sizePx;
  const cssSize = sizePx / boardDpr;
  board.style.width = `${cssSize}px`;
  board.style.height = `${cssSize}px`;
  column.style.setProperty("--board-size", `${cssSize}px`);
  if (wide && scroll && !scroll.hidden) {
    column.style.flex = "0 0 auto";
    column.style.width = `${Math.ceil(cssSize)}px`;
  } else {
    column.style.flex = "";
    column.style.width = "";
  }
  squareCss = cssSize / 8;
  preparePieces();
  if (current) drawBoard();
}

$("back").addEventListener("click", showHome);
$("tab-board").addEventListener("click", () => showStudyTab("board"));
$("tab-stats").addEventListener("click", () => showStudyTab("stats"));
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
$("export-stats").addEventListener("click", exportProgress);
$("reset-progress").addEventListener("click", () => resetStudyProgress(current));
$("delete-study").addEventListener("click", async () => {
  if (!current) return;
  const accepted = await askConfirm(
    `Delete ${current.name} from this phone? This cannot be undone.`,
    "Delete from this phone"
  );
  if (!accepted) return;
  await removeStudy(current.id);
  studies = studies.filter((study) => study.id !== current.id);
  showHome();
});
$("mode-watch").addEventListener("click", () => { closeSheet(); setMode("watch"); });
$("mode-preview").addEventListener("click", () => { closeSheet(); setMode("preview"); });
$("mode-train").addEventListener("click", () => { closeSheet(); setMode("train"); });
$("mode-test").addEventListener("click", () => { closeSheet(); setMode("test"); });
$("menu").addEventListener("click", () => { $("sheet").hidden = !$("sheet").hidden; });
$("sheet-close").addEventListener("click", closeSheet);
$("sheet").addEventListener("click", (event) => { if (event.target === $("sheet")) closeSheet(); });
$("open-live").addEventListener("click", showLive);
$("live-play").addEventListener("click", toggleLive);
$("live-reset").addEventListener("click", resetLive);
$("live-facing").addEventListener("click", () => setLiveFacing(liveFacing === "side" ? "across" : "side"));
loadClick();
$("live-face-across").addEventListener("click", () => setLiveFacing("across"));
$("live-face-side").addEventListener("click", () => setLiveFacing("side"));
$("live-settings").addEventListener("click", openLiveSettings);
$("live-ok").addEventListener("click", applyLiveSettings);
$("live-sheet-backdrop").addEventListener("click", () => { $("live-sheet").hidden = true; });
$("live-home").addEventListener("click", showHome);
$("live-top").addEventListener("click", () => tapLive("b"));
$("live-bottom").addEventListener("click", () => tapLive("w"));
$("live").addEventListener("contextmenu", (event) => event.preventDefault());
$("live-sound").addEventListener("click", () => {
  liveSound = !liveSound;
  saveLiveSettings();
  paintLive();
});
$("live-minutes").addEventListener("input", () => {
  $("live-minutes-value").textContent = $("live-minutes").value;
});
$("live-increment").addEventListener("input", () => {
  $("live-increment-value").textContent = $("live-increment").value;
});
$("confirm-cancel").addEventListener("click", () => answerConfirm(false));
$("confirm-ok").addEventListener("click", () => answerConfirm(true));
$("confirm").addEventListener("click", (event) => { if (event.target === $("confirm")) answerConfirm(false); });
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
$("speed-slow").addEventListener("click", () => { speed = "slow"; render(); });
$("speed-fast").addEventListener("click", () => { speed = "fast"; render(); });
$("scope").addEventListener("change", () => markTrainReady(""));
$("scope-count").addEventListener("input", () => markTrainReady(""));
$("apply-train").addEventListener("click", applyTraining);
board.addEventListener("pointerdown", onPointerDown);
board.addEventListener("pointermove", onPointerMove);
board.addEventListener("pointerup", onPointerUp);
board.addEventListener("pointercancel", onPointerUp);
board.addEventListener("contextmenu", (event) => event.preventDefault());
window.addEventListener("resize", () => requestAnimationFrame(() => {
  fitBoard();
  if (screen === "live") {
    fitLiveFace($("live-top"));
    fitLiveFace($("live-bottom"));
  }
}));
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") tickClock();
});
window.matchMedia("(min-width: 900px) and (min-height: 700px) and (orientation: landscape)").addEventListener("change", () => {
  requestAnimationFrame(() => fitBoard());
});

loadPieces().then(async () => {
  studies = await readStudies();
  fitBoard();
  showHome();
});
