/**
 * The reader's own lists — saved stories, reading history and reading
 * progress — kept on this device in localStorage, synced across open tabs.
 *
 *   history   stories the reader opened (most recent first)
 *   progress  how far through each story page they got; `done` once finished
 *             (or when they opened the linked article) — that is "read"
 *
 * Each entry stores a small snapshot of the story so the Saved and History
 * pages can render instantly (and offline); pages refresh scores and comment
 * counts from the API when online.
 *
 * `savedIds` / `readIds` are live Sets for quick lookups while rendering cards.
 */

const KEY = 'feedline:library';
const HISTORY_LIMIT = 300;
const PROGRESS_LIMIT = 500;
const VERSION = 1;

/**
 * @typedef {{ id: number, title: string, url?: string, by?: string, score?: number,
 *             time: number, commentCount: number, type: string }} StorySnapshot
 * @typedef {{ id: number, at: number, story: StorySnapshot|null }} Entry
 * @typedef {{ p: number, at: number, done: boolean }} Progress  p: furthest point reached, 0–1
 */

/** @type {{ saved: Entry[], history: Entry[], progress: Record<string, Progress> }} */
let data = load();

/** @type {Set<number>} saved stories */
export const savedIds = new Set();
/** @type {Set<number>} stories read to the end (or whose article was opened) */
export const readIds = new Set();
/** @type {Map<number, number>} partly read stories → furthest point reached (0–1) */
export const readingProgress = new Map();
syncSets();

function load() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (parsed?.v === VERSION && Array.isArray(parsed.saved) && Array.isArray(parsed.history)) {
      const progress = parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {};
      return { saved: parsed.saved, history: parsed.history, progress };
    }
  } catch {
    // unreadable or unavailable storage: start empty
  }
  return { saved: [], history: [], progress: {} };
}

function write() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ v: VERSION, ...data }));
  } catch {
    // quota or private mode: keep working in memory for this session
  }
}

function persist() {
  write();
  syncSets();
  document.dispatchEvent(new CustomEvent('librarychange'));
}

function syncSets() {
  savedIds.clear();
  data.saved.forEach((e) => savedIds.add(e.id));
  readIds.clear();
  readingProgress.clear();
  for (const [key, entry] of Object.entries(data.progress)) {
    const id = Number(key);
    if (entry.done) readIds.add(id);
    else if (entry.p > 0) readingProgress.set(id, entry.p);
  }
}

/** Keep only what list rows need. */
export function snapshot(story) {
  if (!story?.id) return null;
  const { id, title, url, by, score, time, commentCount, type, wordCount } = story;
  return { id, title, url, by, score, time, commentCount: commentCount ?? 0, type, wordCount: wordCount ?? 0 };
}

/* ---- Saved ------------------------------------------------------------------ */

/** @param {number} id @param {boolean} saved @param {object} [story] */
export function setSaved(id, saved, story) {
  if (!Number.isInteger(id)) return;
  data.saved = data.saved.filter((e) => e.id !== id);
  if (saved) data.saved.unshift({ id, at: Date.now(), story: snapshot(story) });
  persist();
}

/** Newest first. @returns {Entry[]} */
export const getSaved = () => [...data.saved];

/* ---- History ---------------------------------------------------------------- */

/** Record that a story was opened (moves it to the top if already present). */
export function recordVisit(id, story) {
  if (!Number.isInteger(id)) return;
  const previous = data.history.find((e) => e.id === id);
  data.history = data.history.filter((e) => e.id !== id);
  data.history.unshift({ id, at: Date.now(), story: snapshot(story) ?? previous?.story ?? null });
  data.history.length = Math.min(data.history.length, HISTORY_LIMIT);
  persist();
}

/** Most recent first. @returns {Entry[]} */
export const getHistory = () => [...data.history];

export function removeFromHistory(id) {
  data.history = data.history.filter((e) => e.id !== id);
  persist();
}

/** Clearing history also forgets reading progress — both describe what was read. */
export function clearHistory() {
  data.history = [];
  data.progress = {};
  persist();
}

/* ---- Reading progress ----------------------------------------------------------- */

/** @returns {Progress|null} */
export const getProgress = (id) => data.progress[id] ?? null;

/**
 * Remember the furthest point reached on a story page (never moves backwards).
 * Writes quietly: callers throttle, and other views read the live Map/Set.
 * @param {number} id  @param {number} p  0–1
 */
export function setProgress(id, p) {
  if (!Number.isInteger(id)) return;
  const prev = data.progress[id];
  const value = Math.min(1, Math.max(0, p));
  if (prev && (prev.done || prev.p >= value)) return;
  data.progress[id] = { p: value, at: Date.now(), done: false };
  pruneProgress();
  write();
  syncSets();
}

/** Mark a story as read: finished its page, or opened the linked article. */
export function markCompleted(id) {
  if (!Number.isInteger(id) || data.progress[id]?.done) return;
  data.progress[id] = { p: 1, at: Date.now(), done: true };
  pruneProgress();
  persist();
}

function pruneProgress() {
  const keys = Object.keys(data.progress);
  if (keys.length <= PROGRESS_LIMIT) return;
  keys
    .sort((a, b) => data.progress[a].at - data.progress[b].at)
    .slice(0, keys.length - PROGRESS_LIMIT)
    .forEach((k) => delete data.progress[k]);
}

/**
 * Fill in or refresh stored snapshots (e.g. after fetching fresh data), without
 * changing order or timestamps.
 * @param {object[]} stories
 */
export function updateSnapshots(stories) {
  const byId = new Map(stories.filter(Boolean).map((s) => [s.id, snapshot(s)]));
  if (!byId.size) return;
  let changed = false;
  for (const list of [data.saved, data.history]) {
    for (const entry of list) {
      if (byId.has(entry.id)) { entry.story = byId.get(entry.id); changed = true; }
    }
  }
  if (changed) write();
}

/* ---- Other tabs --------------------------------------------------------------- */

addEventListener('storage', (e) => {
  if (e.key !== KEY) return;
  data = load();
  syncSets();
  document.dispatchEvent(new CustomEvent('librarychange'));
});
