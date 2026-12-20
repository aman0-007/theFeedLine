/**
 * Tiny HTML templating with automatic escaping.
 *
 *   html`<a href="${url}">${title}</a>`   → every interpolation is escaped
 *   raw(trustedMarkup)                    → opt out for markup we generated
 *
 * Nested html`` results and arrays are inserted as-is, so components compose.
 */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ESCAPES[ch]);
}

class SafeHtml {
  /** @param {string} value */
  constructor(value) { this.value = value; }
  toString() { return this.value; }
}

/** Mark a string as trusted markup. Never pass user/API content here. */
export const raw = (value) => new SafeHtml(String(value));

function serialize(value) {
  if (value == null || value === false) return '';
  if (Array.isArray(value)) return value.map(serialize).join('');
  if (value instanceof SafeHtml) return value.value;
  return escapeHtml(value);
}

/** @returns {SafeHtml} */
export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) {
    out += serialize(values[i]) + strings[i + 1];
  }
  return new SafeHtml(out);
}
