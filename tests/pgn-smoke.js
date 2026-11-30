import assert from "node:assert/strict";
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
