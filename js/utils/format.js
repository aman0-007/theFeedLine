/** Formatting helpers: relative time, datelines, compact numbers, domains. */

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/**
 * Compact relative time, as used in story metadata: "now", "12m", "3h", "4d".
 * @param {number} unixSeconds
 */
export function timeAgo(unixSeconds, now = Date.now() / 1000) {
  const diff = Math.max(0, now - unixSeconds);
  if (diff < MINUTE) return 'now';
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}m`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h`;
  if (diff < 30 * DAY) return `${Math.floor(diff / DAY)}d`;
  return new Date(unixSeconds * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/** Full timestamp for title/datetime attributes. */
export function isoTime(unixSeconds) {
  return new Date(unixSeconds * 1000).toISOString();
}

/** "Sunday, December 20, 2026" */
export function dateline(date = new Date()) {
  return date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

/** "Sun, Dec 20" */
export function shortDateline(date = new Date()) {
  return date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

/** 1234 → "1.2k" */
export function compactNumber(n) {
  if (n < 1000) return String(n);
  return `${(n / 1000).toFixed(n < 10000 ? 1 : 0).replace(/\.0$/, '')}k`;
}

/** "1 comment" / "128 comments" / "36 stories" */
export function plural(n, word, pluralWord = `${word}s`) {
  return `${compactNumber(n)} ${n === 1 ? word : pluralWord}`;
}

/** "https://www.example.com/a/b" → "example.com" */
export function domainOf(url) {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/** Average adult silent-reading speed for screen text (words per minute). */
export const READING_WPM = 230;

/** Below this many words a reading time is noise ("1 min read" on a two-liner). */
export const MIN_WORDS_FOR_READING_TIME = 120;

/** Whole minutes to read `words`, at least 1. */
export function readingMinutes(words) {
  return Math.max(1, Math.round(words / READING_WPM));
}

/** "4 min read" */
export function readingTime(words) {
  return `${readingMinutes(words)} min read`;
}
