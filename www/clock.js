/** A Fischer clock for a live game. Times are milliseconds. */

export const CLOCK_PRESETS = {
  off: null,
  "30+0": { base: 30_000, inc: 0, label: "0:30" },
  "60+0": { base: 60_000, inc: 0, label: "1+0" },
  "180+2": { base: 180_000, inc: 2_000, label: "3+2" },
  "300+0": { base: 300_000, inc: 0, label: "5+0" },
  "300+3": { base: 300_000, inc: 3_000, label: "5+3" },
  "600+0": { base: 600_000, inc: 0, label: "10+0" },
  "600+5": { base: 600_000, inc: 5_000, label: "10+5" },
  "900+10": { base: 900_000, inc: 10_000, label: "15+10" },
};

export function formatClock(ms) {
  const safe = Math.max(0, Number(ms) || 0);
  if (safe < 10_000) {
    const tenths = Math.floor(safe / 100) / 10;
    return `0:${tenths.toFixed(1).padStart(4, "0")}`;
  }
  const seconds = Math.floor(safe / 1000);
  const minutes = Math.floor(seconds / 60);
  const remain = seconds % 60;
  return `${minutes}:${String(remain).padStart(2, "0")}`;
}

export function freshClock(presetId, now) {
  const preset = CLOCK_PRESETS[presetId];
  if (!preset) return null;
  return { w: preset.base, b: preset.base, inc: preset.inc, turn: null, stamp: now };
}

export function shownMs(clock, color, now) {
  if (!clock || (color !== "w" && color !== "b")) return 0;
  if (clock.turn !== color) return Math.max(0, clock[color]);
  return Math.max(0, clock[color] - (now - clock.stamp));
}

export function commitClock(clock, now) {
  if (!clock) return null;
  if (!clock.turn) return { ...clock, stamp: now };
  return { ...clock, [clock.turn]: clock[clock.turn] - (now - clock.stamp), stamp: now };
}

export function withTurn(clock, turn, now) {
  const committed = commitClock(clock, now);
  if (!committed) return null;
  return { ...committed, turn: turn === "w" || turn === "b" ? turn : null };
}

/** Spend the time used so far, then add the increment. Expired means the flag already fell. */
export function takeMoveTime(clock, color, now) {
  if (!clock || clock.turn !== color) return { clock, expired: false };
  if (shownMs(clock, color, now) <= 0) {
    const committed = commitClock(clock, now);
    return { clock: { ...committed, [color]: 0, turn: null }, expired: true };
  }
  const committed = commitClock(clock, now);
  return { clock: { ...committed, [color]: committed[color] + committed.inc }, expired: false };
}

/** One live move: add the increment, then run the other side. The first move starts the clock. */
export function playedMove(clock, color, now) {
  if (!clock || (color !== "w" && color !== "b")) return { clock, expired: false };
  const running = clock.turn ? clock : { ...clock, turn: color, stamp: now };
  if (running.turn !== color) return { clock, expired: false };
  const taken = takeMoveTime(running, color, now);
  if (taken.expired) return taken;
  const next = color === "w" ? "b" : "w";
  return { clock: withTurn(taken.clock, next, now), expired: false };
}
