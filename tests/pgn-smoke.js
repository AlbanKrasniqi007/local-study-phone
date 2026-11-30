import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { Chess } from "../www/vendor/chess.js";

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

test("the bundled Vienna Gambit study opens", () => {
  const pgn = readFileSync(new URL("../www/bundled/vienna-gambit.pgn", import.meta.url), "utf8");
  const progress = JSON.parse(readFileSync(new URL("../www/bundled/vienna-gambit.progress.json", import.meta.url), "utf8"));
  assert.match(pgn, /\[StudyName "Leela \| Vienna Gambit"\]/);
  assert.equal(progress.version, 1);
  const chess = new Chess();
  assert.equal(chess.load_pgn(pgn.slice(0, pgn.indexOf("\n\n[Event", 20)), { sloppy: true }), true);
  assert.equal(chess.history({ verbose: true })[0].from + chess.history({ verbose: true })[0].to, "e2e4");
});
