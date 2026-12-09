import assert from "node:assert/strict";
import test from "node:test";
import { formatClock, freshClock, playedMove, shownMs, takeMoveTime, withTurn } from "../www/clock.js";

test("a clock shows minutes until the last ten seconds", () => {
  assert.equal(formatClock(300_000), "5:00");
  assert.equal(formatClock(299_000), "4:59");
  assert.equal(formatClock(65_000), "1:05");
  assert.equal(formatClock(10_000), "0:10");
  assert.equal(formatClock(9_900), "0:09.9");
  assert.equal(formatClock(500), "0:00.5");
  assert.equal(formatClock(0), "0:00.0");
});

test("only the running side loses time", () => {
  let clock = withTurn(freshClock("300+3", 0), "w", 1_000);
  assert.equal(shownMs(clock, "w", 4_000), 297_000);
  assert.equal(shownMs(clock, "b", 4_000), 300_000);
  clock = withTurn(clock, null, 4_000);
  assert.equal(shownMs(clock, "w", 9_000), 297_000);
});

test("a move in time adds the increment", () => {
  const clock = withTurn(freshClock("180+2", 0), "b", 0);
  const moved = takeMoveTime(clock, "b", 1_500);
  assert.equal(moved.expired, false);
  assert.equal(shownMs(moved.clock, "b", 1_500), 180_500);
  assert.equal(moved.clock.turn, "b");
});

test("a live move starts the other clock and adds the increment", () => {
  const started = playedMove(freshClock("180+2", 0), "w", 0);
  assert.equal(started.expired, false);
  assert.equal(started.clock.turn, "b");
  assert.equal(shownMs(started.clock, "w", 0), 182_000);
  const next = playedMove(started.clock, "b", 1_000);
  assert.equal(next.expired, false);
  assert.equal(next.clock.turn, "w");
  assert.equal(shownMs(next.clock, "b", 1_000), 181_000);
});

test("a move after the flag falls does not add time", () => {
  const clock = withTurn(freshClock("30+0", 0), "w", 0);
  const moved = takeMoveTime(clock, "w", 30_000);
  assert.equal(moved.expired, true);
  assert.equal(shownMs(moved.clock, "w", 30_000), 0);
  assert.equal(moved.clock.turn, null);
});
