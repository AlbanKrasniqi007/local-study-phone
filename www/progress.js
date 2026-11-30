/** Progress file shared with Local Study on the computer. */

export const UNLOCK_REPS = 10;
export const BLOCK_SIZE = 10;

const DAY_NAMES = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export function emptyProgress() {
  return {
    version: 1,
    training: { scope: "learned", count: 10 },
    exam_passed: false,
    gates: [],
    engine: {},
    plan: {
      lines_per_day: 10,
      new_per_day: 3,
      lines_per_week: 50,
      lines_per_month: 200,
      days: DAY_NAMES.slice(),
      months: 1,
    },
    days: {},
    lines: {},
  };
}

export function normalizeProgress(raw) {
  const progress = emptyProgress();
  if (!raw || typeof raw !== "object") return progress;
  const training = raw.training && typeof raw.training === "object" ? raw.training : {};
  const scope = String(training.scope || "learned");
  progress.training.scope = ["learned", "count", "full"].includes(scope) ? scope : "learned";
  progress.training.count = clamp(training.count ?? 10, 1, 10000);
  progress.exam_passed = Boolean(raw.exam_passed);
  progress.gates = [];
  for (const item of Array.isArray(raw.gates) ? raw.gates : []) {
    const block = Number(item);
    if (Number.isInteger(block) && block >= 0) progress.gates.push(block);
  }
  progress.engine = raw.engine && typeof raw.engine === "object" ? raw.engine : {};
  if (raw.plan && typeof raw.plan === "object") {
    progress.plan = { ...progress.plan, ...raw.plan };
    if (!Array.isArray(progress.plan.days) || !progress.plan.days.length) {
      progress.plan.days = DAY_NAMES.slice();
    }
  }
  progress.days = {};
  const days = raw.days && typeof raw.days === "object" ? raw.days : {};
  for (const [key, log] of Object.entries(days)) {
    if (!log || typeof log !== "object" || !/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    progress.days[key] = {
      lines: uniqueStrings(log.lines),
      goal: clamp(log.goal ?? 0, 0, 10000),
      clean: clamp(log.clean ?? 0, 0, 100000),
      helped: clamp(log.helped ?? 0, 0, 100000),
      missed: clamp(log.missed ?? 0, 0, 100000),
      learned: uniqueStrings(log.learned),
    };
  }
  progress.lines = {};
  const lines = raw.lines && typeof raw.lines === "object" ? raw.lines : {};
  for (const [lineId, card] of Object.entries(lines)) {
    if (!card || typeof card !== "object") continue;
    progress.lines[lineId] = {
      name: String(card.name || ""),
      signature: String(card.signature || ""),
      reps: clamp(card.reps ?? 0, 0, 100000),
      lapses: clamp(card.lapses ?? 0, 0, 100000),
      interval: clamp(card.interval ?? 0, 0, 3650),
      ease: Number(card.ease || 2.5) || 2.5,
      due: String(card.due || ""),
      last: String(card.last || ""),
      introduced: String(card.introduced || ""),
      studied: String(card.studied || ""),
      perfect: clamp(card.perfect ?? 0, 0, 100000),
    };
  }
  return progress;
}

export function todayISO(now = new Date()) {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function addDays(iso, days) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  return todayISO(date);
}

export function signatureOf(name, uciMoves) {
  return `${name}|${uciMoves.join(" ")}`;
}

export function lineIdFor(progress, headerId, signature) {
  const id = String(headerId || "").trim();
  if (id && progress.lines[id]) return id;
  for (const [cardId, card] of Object.entries(progress.lines)) {
    if (card.signature === signature) return cardId;
  }
  return id || randomId();
}

export function repsAt(progress, lineId) {
  return progress.lines[lineId]?.perfect || 0;
}

export function chapterOpen(progress, chapters, index) {
  if (index <= 0) return true;
  if (index >= chapters.length) return false;
  if (index % BLOCK_SIZE === 0) {
    const start = index - BLOCK_SIZE;
    for (let earlier = start; earlier < index; earlier += 1) {
      if (repsAt(progress, chapters[earlier].lineId) < UNLOCK_REPS) return false;
    }
    return progress.gates.includes(start / BLOCK_SIZE);
  }
  return repsAt(progress, chapters[index - 1].lineId) >= UNLOCK_REPS;
}

export function gateBlockFor(progress, chapters, index) {
  if (index <= 0 || index >= chapters.length || index % BLOCK_SIZE !== 0) return null;
  const block = index / BLOCK_SIZE - 1;
  if (progress.gates.includes(block)) return null;
  const start = block * BLOCK_SIZE;
  for (let earlier = start; earlier < index; earlier += 1) {
    if (repsAt(progress, chapters[earlier].lineId) < UNLOCK_REPS) return null;
  }
  return block;
}

export function trainingPool(progress, chapters, today, includeDone = false) {
  const log = progress.days[today];
  const done = new Set(log ? log.lines : []);
  const scope = progress.training.scope;
  const limit = clamp(progress.training.count, 1, 10000);
  const rows = [];
  let seen = 0;
  for (let index = 0; index < chapters.length; index += 1) {
    const chapter = chapters[index];
    if (!chapter.moves.length) continue;
    seen += 1;
    if (scope === "count" && seen > limit) break;
    if (!chapterOpen(progress, chapters, index)) continue;
    const card = progress.lines[chapter.lineId];
    if (scope === "learned" && !(card && card.perfect >= UNLOCK_REPS)) continue;
    if (!includeDone && card && (done.has(chapter.lineId) || (card.due && card.due > today))) continue;
    rows.push(chapter);
  }
  return rows;
}

export function recordLine(progress, chapter, outcome, today, countUnlock = false) {
  const log = dayLog(progress, today);
  const goal = log.goal || progress.plan.lines_per_day || 10;
  const lineId = chapter.lineId;
  const already = log.lines.includes(lineId);
  if (already && !(countUnlock && outcome === "clean")) {
    return `Already counted today. ${log.lines.length} of ${goal}.`;
  }
  let card = progress.lines[lineId];
  if (outcome !== "clean") {
    log.helped += 1;
    return `Play this line again from the start with no mistakes. ${log.lines.length} of ${goal} today.`;
  }
  if (!card) {
    card = freshCard(lineId, today);
    progress.lines[lineId] = card;
  }
  card.name = chapter.name;
  card.signature = chapter.signature;
  if (!card.introduced) card.introduced = today;
  if (countUnlock) {
    card.perfect += 1;
    if (card.perfect === UNLOCK_REPS) {
      card.studied = today;
      if (!log.learned.includes(lineId)) log.learned.push(lineId);
    }
  }
  schedule(card, outcome, today);
  if (!already) {
    log.lines.push(lineId);
    log.clean += 1;
  }
  if (countUnlock) {
    const counted = already ? `Already counted today. ${log.lines.length} of ${goal}.` : `${log.lines.length} of ${goal}.`;
    return `Perfect run ${card.perfect} of ${UNLOCK_REPS}. ${counted}`;
  }
  return `Counted for today. ${log.lines.length} of ${goal}.`;
}

export function unlockText(progress, chapters, index) {
  const reps = repsAt(progress, chapters[index].lineId);
  const left = Math.max(0, UNLOCK_REPS - reps);
  const next = index + 1;
  if (next >= chapters.length) {
    if (left === 0) return "This chapter is learned.";
    return `${left} ${left === 1 ? "rep" : "reps"} to learn this chapter.`;
  }
  if (chapterOpen(progress, chapters, next)) return "The next chapter is open.";
  if (left === 0) return "Pass the test to unlock the next chapter.";
  return `${left} ${left === 1 ? "rep" : "reps"} to unlock the next chapter.`;
}

function dayLog(progress, today) {
  let log = progress.days[today];
  if (!log) {
    log = { lines: [], goal: progress.plan.lines_per_day || 10, clean: 0, helped: 0, missed: 0, learned: [] };
    progress.days[today] = log;
  } else if (!log.goal) {
    log.goal = progress.plan.lines_per_day || 10;
  }
  return log;
}

function freshCard(lineId, today) {
  return {
    name: "",
    signature: "",
    reps: 0,
    lapses: 0,
    interval: 0,
    ease: 2.5,
    due: "",
    last: "",
    introduced: today,
    studied: "",
    perfect: 0,
    lineId,
  };
}

function schedule(card, outcome, today) {
  card.last = today;
  if (outcome === "clean") {
    card.interval = card.reps === 0 ? 1 : Math.max(1, Math.round(card.interval * card.ease));
    card.ease = Math.min(3, round1(card.ease + 0.1));
  } else {
    card.interval = 1;
    card.ease = Math.max(1.3, round1(card.ease - 0.15));
  }
  card.reps += 1;
  card.due = addDays(today, card.interval);
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function clamp(value, low, high) {
  const number = Number(value);
  if (!Number.isFinite(number)) return low;
  return Math.max(low, Math.min(high, Math.trunc(number)));
}

function uniqueStrings(values) {
  const seen = [];
  for (const value of Array.isArray(values) ? values : []) {
    const text = String(value);
    if (!seen.includes(text)) seen.push(text);
  }
  return seen;
}

function randomId() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
