/**
 * DOM-free text helpers (usable in workers and Node tests).
 * HN `text` fields are HTML with entities, e.g. "I&#x27;m<p>Next paragraph".
 */

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#x2F': '/' };

export function decodeEntities(input) {
  return String(input ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : match;
    }
    return NAMED[code.toLowerCase()] ?? match;
  });
}

/** HN HTML → plain text: paragraphs become line breaks, tags are dropped. */
export function htmlToText(html) {
  if (!html) return '';
  const text = String(html)
    .replace(/<p>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '');
  return decodeEntities(text).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

/** Cut at a word boundary and add an ellipsis. */
export function truncate(text, max = 240) {
  if (!text || text.length <= max) return text ?? '';
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?-]+$/, '')}…`;
}

/** Words in HN HTML (or plain text). */
export function countWords(htmlOrText) {
  if (!htmlOrText) return 0;
  const text = htmlToText(htmlOrText);
  return text ? text.split(/\s+/).filter(Boolean).length : 0;
}
