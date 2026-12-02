/** Progress file shared with Local Study on the computer. */

export const UNLOCK_REPS = 10;
export const BLOCK_SIZE = 10;

const DAY_NAMES = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export function emptyProgress() {
  return {
    version: 1,
    side: "",
    training: { scope: "learned", count: 10, from: 0, to: 0 },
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
  progress.training.from = clamp(training.from ?? 0, 0, 100000);
  progress.training.to = clamp(training.to ?? 0, 0, 100000);
  if (progress.training.from && progress.training.to && progress.training.from > progress.training.to) {
    const swap = progress.training.from;
    progress.training.from = progress.training.to;
    progress.training.to = swap;
  }
  const side = String(raw.side || "");
  progress.side = side === "white" || side === "black" || side === "auto" ? side : "";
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

export function gateLines(progress, chapters, block) {
  const end = (block + 1) * BLOCK_SIZE;
  const lines = [];
  for (let index = 0; index < end && index < chapters.length; index += 1) {
    const chapter = chapters[index];
    if (!chapter.moves.length) continue;
    if (repsAt(progress, chapter.lineId) < UNLOCK_REPS) continue;
    lines.push(chapter);
  }
  return lines;
}

export function pendingGate(progress, chapters) {
  for (let index = BLOCK_SIZE; index < chapters.length; index += BLOCK_SIZE) {
    const block = gateBlockFor(progress, chapters, index);
    if (block !== null) return block;
  }
  return null;
}

export function studyStats(progress, chapters, today) {
  let playable = 0;
  let learned = 0;
  for (const chapter of chapters) {
    if (!chapter.moves.length) continue;
    playable += 1;
    if (repsAt(progress, chapter.lineId) >= UNLOCK_REPS) learned += 1;
  }
  const log = progress.days[today];
  const todayDone = log ? log.lines.length : 0;
  const isScheduled = dayScheduled(progress, today);
  const todayGoal = isScheduled ? ((log && log.goal) || progress.plan.lines_per_day || 10) : 0;
  const leftToLearn = Math.max(0, playable - learned);
  let streakNote = "Today is still open";
  if (playable && leftToLearn === 0 && todayDone === 0) streakNote = "All chapters learned";
  else if (!isScheduled) streakNote = "Rest day";
  else if (dayMet(progress, today)) streakNote = "🔥";
  let todayNote = "Add chapters";
  let todayValue = 0;
  if (playable === 0) {
    todayNote = "Add chapters";
  } else if (!isScheduled) {
    todayValue = todayDone;
    todayNote = todayDone ? "Learned on a rest day" : "Rest day";
  } else if (todayGoal <= 0) {
    todayNote = "Nothing to learn";
  } else {
    todayValue = Math.max(0, todayGoal - todayDone);
    todayNote = todayValue === 0 ? `Goal met · ${todayDone} today` : `${todayDone} of ${todayGoal} today`;
  }
  return {
    streak: streakCount(progress, today),
    streakNote,
    todayValue,
    todayNote,
    learned,
    learnedNote: playable ? `of ${playable}` : "No chapters yet",
    left: leftToLearn,
    leftNote: playable && leftToLearn === 0 ? "All learned" : "chapters",
  };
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

export function parseTrainSpec(text) {
  const raw = String(text ?? "").trim().replace(/[–—]/g, "-");
  const range = raw.match(/^(\d+)\s*-\s*(\d+)$/);
  if (range) {
    let from = clamp(range[1], 1, 100000);
    let to = clamp(range[2], 1, 100000);
    if (from > to) [from, to] = [to, from];
    return { from, to, count: Math.max(1, to - from + 1) };
  }
  return { from: 0, to: 0, count: clamp(raw || 10, 1, 10000) };
}

export function trainingPool(progress, chapters, today, includeDone = false) {
  const log = progress.days[today];
  const done = new Set(log ? log.lines : []);
  const scope = progress.training.scope;
  const limit = clamp(progress.training.count, 1, 10000);
  const from = clamp(progress.training.from || 0, 0, 100000);
  const to = clamp(progress.training.to || 0, 0, 100000);
  const ranged = from > 0 && to >= from;
  const rows = [];
  let seen = 0;
  for (let index = 0; index < chapters.length; index += 1) {
    const chapter = chapters[index];
    const number = index + 1;
    if (ranged && (number < from || number > to)) continue;
    if (!chapter.moves.length) continue;
    if (!chapterOpen(progress, chapters, index)) continue;
    seen += 1;
    if (!ranged && scope === "count" && seen > limit) break;
    const card = progress.lines[chapter.lineId];
    if (!ranged && scope === "learned" && !(card && card.perfect >= UNLOCK_REPS)) continue;
    if (!ranged && !includeDone && card && (done.has(chapter.lineId) || (card.due && card.due > today))) continue;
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

function dayScheduled(progress, iso) {
  const days = progress.plan && Array.isArray(progress.plan.days) && progress.plan.days.length
    ? progress.plan.days.map((day) => String(day).toLowerCase())
    : DAY_NAMES.slice();
  return days.includes(weekdayName(iso));
}

function dayMet(progress, iso) {
  if (!dayScheduled(progress, iso)) return false;
  const log = progress.days[iso];
  if (!log) return false;
  const goal = log.goal || progress.plan.lines_per_day || 0;
  if (goal <= 0) return false;
  return log.lines.length >= goal || (Array.isArray(log.learned) && log.learned.length >= goal);
}

function weekdayName(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return DAY_NAMES[(date.getDay() + 6) % 7];
}

export function streakCount(progress, today) {
  let day = dayScheduled(progress, today) && dayMet(progress, today) ? today : addDays(today, -1);
  let count = 0;
  while (count < 4000) {
    if (!dayScheduled(progress, day)) {
      day = addDays(day, -1);
      continue;
    }
    if (!dayMet(progress, day)) break;
    count += 1;
    day = addDays(day, -1);
  }
  return count;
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
