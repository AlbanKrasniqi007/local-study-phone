/** Read a PGN, a `Name: 1.e4 …` chapter list, or a diagram file. */

import { Chess } from "./vendor/chess.js";
import { signatureOf } from "./progress.js";

const START_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
const NAMED_LINE = /^(?<name>.+):\s*(?<moves>(?:\[FEN "[^"]+"\]\s*)?\d+\..*)$/;
const ENTRY = /^\[(?<id>[^\]]+)\][ \t]+(?<title>.+)$/gm;
const FIELD = /^(FEN|Caption|Main line|Task|Continuation|Notes):\s*(.*)$/gm;
const TOKEN = /(\d+|(?:O-O-O|O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?)/g;

export function chaptersFromText(text) {
  const source = String(text || "").replace(/^\uFEFF/, "");
  if (isDiagramDocument(source)) return diagramChapters(source);
  const fromPgn = pgnChapters(source);
  if (fromPgn.length) return fromPgn;
  if (/^\[Event[\s"]/m.test(source)) return [];
  return namedChapters(source);
}

function isDiagramDocument(text) {
  return /(^|\n)\[(?!Event[\s"])[^\]]+\][ \t]+\S/.test(text)
    && /(^|\n)FEN:\s*\S/.test(text)
    && text.includes("Main line:");
}

function splitPgn(text) {
  const games = [];
  let buffer = [];
  let sawMoves = false;
  for (const line of text.split(/\r?\n/)) {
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

function pgnChapters(text) {
  const chapters = [];
  for (const pgn of splitPgn(text)) {
    const chapter = chapterFromPgn(pgn, `Chapter ${chapters.length + 1}`);
    if (chapter) chapters.push(chapter);
  }
  return chapters;
}

function namedChapters(text) {
  const chapters = [];
  for (const line of text.split(/\r?\n/)) {
    const match = NAMED_LINE.exec(line.trim());
    if (!match) continue;
    const chapter = chapterFromMoves(match.groups.name.trim(), match.groups.moves.trim(), chapters.length);
    if (chapter) chapters.push(chapter);
  }
  return chapters;
}

function chapterFromMoves(name, moves, index) {
  let fen = "";
  const fenMatch = /^\[FEN "([^"]+)"\]\s*/.exec(moves);
  if (fenMatch) {
    fen = fenMatch[1];
    moves = moves.slice(fenMatch[0].length);
  }
  const tags = [
    `[Event "${headerText(name)}"]`,
    `[ChapterName "${headerText(name)}"]`,
  ];
  if (fen) tags.push('[SetUp "1"]', `[FEN "${fen}"]`);
  const body = /(?:1-0|0-1|1\/2-1\/2|\*)\s*$/.test(moves) ? moves : `${moves} *`;
  return chapterFromPgn(`${tags.join("\n")}\n\n${body}\n`, `Chapter ${index + 1}`);
}

function chapterFromPgn(pgn, fallback) {
  const chess = new Chess();
  const loaded = chess.load_pgn(pgn, { sloppy: true });
  const moves = history(chess);
  if (!loaded && !moves.length) return null;
  const headers = chess.header();
  const name = (headers.ChapterName || headers.Event || fallback).trim() || fallback;
  return chapterRecord(name, headers, moves);
}

function diagramChapters(text) {
  const chapters = [];
  const used = new Set();
  for (const entry of diagramEntries(text)) {
    const name = uniqueName(diagramName(entry), used);
    const fen = entry.FEN.trim();
    const chess = new Chess();
    const headers = { Event: name, ChapterName: name };
    if (!chess.load(fen)) continue;
    if (chess.fen() !== START_FEN) {
      headers.SetUp = "1";
      headers.FEN = chess.fen();
    }
    const moves = playMainLine(chess, entry["Main line"] || "");
    chapters.push(chapterRecord(name, headers, moves));
  }
  return chapters;
}

function diagramEntries(text) {
  const matches = [...text.matchAll(ENTRY)];
  return matches.flatMap((match, index) => {
    const end = index + 1 < matches.length ? matches[index + 1].index : text.length;
    const fields = diagramFields(text.slice(match.index + match[0].length, end));
    if (!fields.FEN) return [];
    fields.id = match.groups.id.replace(/\s+/g, " ").trim();
    fields.title = match.groups.title.replace(/\s+/g, " ").trim();
    return [fields];
  });
}

function diagramFields(body) {
  const found = [...body.matchAll(FIELD)];
  const fields = {};
  found.forEach((match, index) => {
    const end = index + 1 < found.length ? found[index + 1].index : body.length;
    fields[match[1]] = `${match[2]} ${body.slice(match.index + match[0].length, end)}`.replace(/\s+/g, " ").trim();
  });
  return fields;
}

function diagramName(entry) {
  let theme = entry.title || "";
  const cut = theme.indexOf(">");
  if (cut >= 0) theme = theme.slice(cut + 1).trim();
  let name = entry.id;
  if (theme) name = `${name} ${theme}`;
  const caption = entry.Caption || "";
  if (caption && !name.toLowerCase().includes(caption.toLowerCase())) name = `${name}, ${caption}`;
  return name;
}

function uniqueName(name, used) {
  let candidate = name || "Chapter";
  let suffix = 2;
  while (used.has(candidate)) {
    candidate = `${name} (${suffix})`;
    suffix += 1;
  }
  used.add(candidate);
  return candidate;
}

function playMainLine(chess, mainLine) {
  if (!mainLine || mainLine.toLowerCase().startsWith("(none")) return [];
  const cleaned = mainLine.replace(/[!?ʘ]/g, " ").replace(/[–—−]/g, " ");
  const moves = [];
  for (const match of cleaned.matchAll(TOKEN)) {
    const token = match[1];
    if (/^\d+$/.test(token)) continue;
    const played = playToken(chess, token);
    if (!played) break;
    moves.push(played);
  }
  return moves;
}

function playToken(chess, token) {
  let candidate = token;
  while (candidate) {
    if (candidate.length >= 2 && candidate.at(-2) === "=" && "QRBN".includes(candidate.at(-1))) {
      return toMove(chess.move(candidate));
    }
    const played = chess.move(candidate);
    if (played) return toMove(played);
    const last = candidate.at(-1);
    if (last === "+" || last === "#" || last === "=") {
      candidate = candidate.slice(0, -1);
      continue;
    }
    return null;
  }
  return null;
}

function history(chess) {
  return chess.history({ verbose: true }).map(toMove);
}

function toMove(move) {
  if (!move) return null;
  return {
    from: move.from,
    to: move.to,
    promotion: move.promotion || "",
    color: move.color,
    san: move.san,
  };
}

function chapterRecord(name, headers, moves) {
  const uci = moves.map((move) => move.from + move.to + move.promotion);
  return {
    name,
    headers,
    moves,
    startFen: headers.FEN && headers.SetUp === "1" ? headers.FEN : START_FEN,
    signature: signatureOf(name, uci),
    lineId: "",
  };
}

function headerText(value) {
  return String(value || "").replaceAll('"', "'").trim();
}
