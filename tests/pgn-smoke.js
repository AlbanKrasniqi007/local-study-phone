import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Chess } from "../www/vendor/chess.js";
import { chaptersFromText } from "../www/study-text.js";

test("a chapter list loads its moves", () => {
  const chess = new Chess();
  const ok = chess.load_pgn('[Event "Chapter 1"]\n[ChapterName "Spanish"]\n\n1. e4 e5 2. Nf3');
  assert.equal(ok, true);
  assert.equal(chess.header().ChapterName, "Spanish");
  assert.deepEqual(
    chess.history({ verbose: true }).map((move) => move.from + move.to),
    ["e2e4", "e7e5", "g1f3"],
  );
});

test("a Name: moves chapter list is a study", () => {
  const text = [
    "Chapter 1 (a: A 5.O-O): 1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O",
    "Chapter 1 (b: 5.d3 > A 6.Qe2): 1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.d3",
  ].join("\n");
  const chapters = chaptersFromText(text);
  assert.equal(chapters.length, 2);
  assert.equal(chapters[0].name, "Chapter 1 (a: A 5.O-O)");
  assert.equal(chapters[0].moves[0].san, "e4");
  assert.equal(chapters[0].moves.at(-1).san, "O-O");
  assert.equal(chapters[1].moves.at(-1).san, "d3");
});

test("a diagram file keeps its FEN and main line", () => {
  const text = [
    "Endgame Manual",
    "[1-1] Chapter 1 > Opposition",
    "FEN: 8/8/8/4k3/8/4K3/4P3/8 w - - 0 1",
    "Main line: 1.Kf3! Ke6",
  ].join("\n");
  const chapters = chaptersFromText(text);
  assert.equal(chapters.length, 1);
  assert.equal(chapters[0].name, "1-1 Opposition");
  assert.equal(chapters[0].startFen.split(" ")[0], "8/8/8/4k3/8/4K3/4P3/8");
  assert.deepEqual(chapters[0].moves.map((move) => move.san), ["Kf3", "Ke6"]);
});

test("the bundled Vienna Gambit study opens", () => {
  const pgn = readFileSync(new URL("../www/bundled/vienna-gambit.pgn", import.meta.url), "utf8");
  const progress = JSON.parse(readFileSync(new URL("../www/bundled/vienna-gambit.progress.json", import.meta.url), "utf8"));
  assert.match(pgn, /\[StudyName "Leela \| Vienna Gambit"\]/);
  assert.equal(progress.version, 1);
  const chess = new Chess();
  assert.equal(chess.load_pgn(pgn.slice(0, pgn.indexOf("\n\n[Event", 20)), { sloppy: true }), true);
  assert.equal(chess.history({ verbose: true })[0].from + chess.history({ verbose: true })[0].to, "e2e4");
});
