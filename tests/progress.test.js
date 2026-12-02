import assert from "node:assert/strict";
import test from "node:test";
import {
  BLOCK_SIZE,
  UNLOCK_REPS,
  chapterOpen,
  emptyProgress,
  gateBlockFor,
  gateLines,
  recordLine,
  parseTrainSpec,
  studyStats,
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

test("a preview with a mistake does not count toward the ten", () => {
  const progress = emptyProgress();
  const chapters = [chapter(0)];
  recordLine(progress, chapters[0], "shaky", "2026-11-30", true);
  assert.equal(progress.lines["line-0"], undefined);
  recordLine(progress, chapters[0], "clean", "2026-11-30", true);
  assert.equal(progress.lines["line-0"].perfect, 1);
});

test("the unlock test includes every learned chapter, not only the latest ten", () => {
  const progress = emptyProgress();
  const chapters = Array.from({ length: 21 }, (_, index) => chapter(index));
  for (let index = 0; index < 20; index += 1) {
    progress.lines[chapters[index].lineId] = {
      perfect: UNLOCK_REPS,
      signature: chapters[index].signature,
      reps: 1,
      ease: 2.5,
      interval: 1,
      due: "",
      last: "",
      introduced: "",
      studied: "",
      name: "",
      lapses: 0,
    };
  }
  progress.gates.push(0);
  const lines = gateLines(progress, chapters, 1);
  assert.equal(lines.length, 20);
  assert.equal(lines[0].lineId, "line-0");
  assert.equal(lines[19].lineId, "line-19");
  assert.equal(gateBlockFor(progress, chapters, 20), 1);
});

test("the streak counts a day that met the goal", () => {
  const progress = emptyProgress();
  progress.plan.lines_per_day = 1;
  progress.days["2026-11-30"] = { lines: ["line-0"], goal: 1, clean: 1, helped: 0, missed: 0, learned: [] };
  const stats = studyStats(progress, [chapter(0)], "2026-11-30");
  assert.equal(stats.streak, 1);
  assert.equal(stats.streakNote, "🔥");
  assert.equal(stats.todayNote, "Goal met · 1 today");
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

test("20-30 means chapters 20 through 30", () => {
  assert.deepEqual(parseTrainSpec("20-30"), { from: 20, to: 30, count: 11 });
  assert.deepEqual(parseTrainSpec("30–20"), { from: 20, to: 30, count: 11 });
  assert.deepEqual(parseTrainSpec("10"), { from: 0, to: 0, count: 10 });
  const progress = emptyProgress();
  const chapters = [0, 1, 2, 3, 4].map((index) => chapter(index));
  progress.training.from = 2;
  progress.training.to = 4;
  assert.deepEqual(trainingPool(progress, chapters, "2026-11-30"), []);
  for (const chapter of chapters.slice(0, 3)) {
    progress.lines[chapter.lineId] = { perfect: UNLOCK_REPS };
  }
  const pool = trainingPool(progress, chapters, "2026-11-30");
  assert.deepEqual(pool.map((item) => item.lineId), ["line-1", "line-2", "line-3"]);
});
