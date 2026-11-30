import assert from "node:assert/strict";
import test from "node:test";
import {
  BLOCK_SIZE,
  UNLOCK_REPS,
  chapterOpen,
  emptyProgress,
  gateBlockFor,
  recordLine,
  trainingPool,
  unlockText,
} from "../www/progress.js";

function chapter(index, moves = ["e2e4"]) {
  return {
    lineId: `line-${index}`,
    name: `Chapter ${index + 1}`,
    signature: `Chapter ${index + 1}|${moves.join(" ")}`,
    moves,
  };
}

test("ten perfect previews open the next chapter", () => {
  const progress = emptyProgress();
  const chapters = [chapter(0), chapter(1)];
  assert.equal(chapterOpen(progress, chapters, 1), false);
  for (let count = 0; count < UNLOCK_REPS; count += 1) {
    recordLine(progress, chapters[0], "clean", "2026-11-30", true);
  }
  assert.equal(progress.lines["line-0"].perfect, UNLOCK_REPS);
  assert.equal(chapterOpen(progress, chapters, 1), true);
  assert.match(unlockText(progress, chapters, 0), /next chapter is open/i);
});

test("a block of ten needs a perfect test before the next chapter", () => {
  const progress = emptyProgress();
  const chapters = Array.from({ length: 11 }, (_, index) => chapter(index));
  for (let index = 0; index < BLOCK_SIZE; index += 1) {
    progress.lines[chapters[index].lineId] = { perfect: UNLOCK_REPS, signature: chapters[index].signature, reps: 1, ease: 2.5, interval: 1, due: "", last: "", introduced: "", studied: "", name: "", lapses: 0 };
  }
  assert.equal(chapterOpen(progress, chapters, 10), false);
  assert.equal(gateBlockFor(progress, chapters, 10), 0);
  progress.gates.push(0);
  assert.equal(chapterOpen(progress, chapters, 10), true);
});

test("the training pool can draw every line or only learned lines", () => {
  const progress = emptyProgress();
  const chapters = [chapter(0), chapter(1)];
  progress.training.scope = "full";
  assert.equal(trainingPool(progress, chapters, "2026-11-30").length, 1);
  progress.training.scope = "learned";
  assert.equal(trainingPool(progress, chapters, "2026-11-30").length, 0);
  recordLine(progress, chapters[0], "clean", "2026-11-30", true);
  progress.lines["line-0"].perfect = UNLOCK_REPS;
  assert.equal(trainingPool(progress, chapters, "2026-12-01").length, 1);
  progress.training.scope = "full";
  assert.equal(trainingPool(progress, chapters, "2026-12-01").length, 2);
});
