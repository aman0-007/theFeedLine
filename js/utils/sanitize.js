/**
 * Sanitizer for the HTML that Hacker News and Algolia return (story text,
 * comments, profiles, search highlights). Allowlist-based: anything not listed
 * is unwrapped to its text, so the output only ever contains markup we chose.
 *
 *   - Elements: p, br, a, i, em, b, strong, code, pre, blockquote
 *   - Links keep http(s) hrefs only and open in a new tab, except links to HN
 *     items and users, which are rewritten to open inside The FeedLine
 *   - HN's bare first paragraph is wrapped in <p> so prose styles apply evenly
 *
 * Browser-only (uses DOMParser).
 */
import { raw } from './html.js';

const INLINE = new Set(['A', 'I', 'EM', 'B', 'STRONG', 'CODE', 'BR']);
const BLOCK = new Set(['P', 'PRE', 'BLOCKQUOTE']);
const HN_HOSTS = new Set(['news.ycombinator.com', 'ycombinator.com']);

const parser = typeof DOMParser !== 'undefined' ? new DOMParser() : null;

/**
 * @param {string|undefined|null} input  untrusted HTML
 * @returns {import('./html.js').SafeHtml}
 */
export function sanitizeHtml(input) {
  if (!input || !parser) return raw('');
  const doc = parser.parseFromString(`<body>${input}</body>`, 'text/html');
  const out = document.createElement('div');
  let paragraph = null;

  const flush = () => { paragraph = null; };
  for (const node of [...doc.body.childNodes]) {
    const clean = cleanNode(node);
    if (!clean) continue;
    if (clean.nodeType === Node.ELEMENT_NODE && BLOCK.has(clean.nodeName)) {
      flush();
      if (clean.nodeName !== 'P' || clean.textContent.trim()) out.append(clean);
      continue;
    }
    if (!paragraph) {
      if (clean.nodeType === Node.TEXT_NODE && !clean.textContent.trim()) continue;
      paragraph = document.createElement('p');
      out.append(paragraph);
    }
    paragraph.append(clean);
  }
  return raw(out.innerHTML);
}

/** @returns {Node|null} */
function cleanNode(node) {
  if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent);
  if (node.nodeType !== Node.ELEMENT_NODE) return null;

  const tag = node.nodeName;
  const children = () => [...node.childNodes].map(cleanNode).filter(Boolean);

  if (!INLINE.has(tag) && !BLOCK.has(tag)) {
    // Unknown element: keep its text, drop the element (script/style lose everything).
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEMPLATE') return null;
    const frag = document.createDocumentFragment();
    frag.append(...children());
    return frag;
  }

  const el = document.createElement(tag.toLowerCase());
  if (tag === 'A') {
    const link = safeLink(node.getAttribute('href'));
    if (!link) {
      const frag = document.createDocumentFragment();
      frag.append(...children());
      return frag;
    }
    el.setAttribute('href', link.href);
    if (link.external) {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'nofollow noopener noreferrer');
    }
  }
  if (tag !== 'BR') el.append(...children());
  return el;
}

/** http(s) only; HN item/user links become in-app routes. */
function safeLink(href) {
  if (!href) return null;
  let url;
  try {
    url = new URL(href, 'https://news.ycombinator.com/');
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

  if (HN_HOSTS.has(url.hostname)) {
    const id = url.searchParams.get('id');
    if (url.pathname === '/item' && /^\d+$/.test(id ?? '')) return { href: `#/item/${id}`, external: false };
    if (url.pathname === '/user' && id) return { href: `#/user/${encodeURIComponent(id)}`, external: false };
  }
  return { href: url.href, external: true };
}
