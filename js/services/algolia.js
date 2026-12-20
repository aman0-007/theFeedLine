/**
 * Algolia Hacker News Search API — https://hn.algolia.com/api
 *
 * Raw client covering every documented endpoint:
 *
 *   GET /api/v1/search?…           search          (relevance, then points, then comments)
 *   GET /api/v1/search_by_date?…   searchByDate    (most recent first)
 *   GET /api/v1/items/:id          getItem         (item + full nested comment tree)
 *   GET /api/v1/users/:username    getUser
 *
 * Verified behaviour (Dec 2026):
 *   - Results are capped at 1,000 hits per query: page * hitsPerPage < 1000.
 *     Past the cap the API returns `hits: []` and `nbPages: 0`.
 *   - hitsPerPage is clamped server-side to 1000.
 *   - /items/:id → 404 {"error":"Not Found"} for unknown, deleted, dead or
 *     not-yet-indexed items. Comment trees omit deleted and dead comments.
 *   - /users/:username → HTTP 500 (an HTML page) for unknown usernames, and the
 *     payload is only { username, about, karma } — no `created`, no `submitted`.
 *   - Malformed parameters → HTTP 400 with an HTML body.
 *   - Index lag: points/num_comments can trail the live site by minutes.
 *   - Rate limit: 10,000 requests/hour per IP (documented). Callers should
 *     debounce search-as-you-type; this client caches and de-duplicates.
 */
import { fetchJson } from './http.js';
import { createResourceCache } from './cache.js';
import { createLimiter } from '../utils/concurrency.js';

export const ALGOLIA_BASE = 'https://hn.algolia.com/api/v1';
export const MAX_RESULTS = 1000;

const SECOND = 1000;

/**
 * @typedef {Object} SearchParams
 * @property {string} [query]
 * @property {string | (string | string[])[]} [tags]
 *   Algolia tag filter. Top-level entries are ANDed; a nested array is ORed.
 *   ['story', ['author_pg', 'author_dang']] → "story,(author_pg,author_dang)"
 *   Available tags: story, comment, poll, pollopt, show_hn, ask_hn, front_page,
 *   author_<username>, story_<id>
 * @property {string | string[] | Record<string, [string, number] | [string, number][]>} [numericFilters]
 *   Fields: created_at_i, points, num_comments. Object form:
 *   { created_at_i: ['>', 1700000000], points: [['>=', 100], ['<', 500]] }
 * @property {number} [page]          0-based
 * @property {number} [hitsPerPage]   default 20 server-side, max 1000
 * @property {string[]} [restrictSearchableAttributes]  e.g. ['title'], ['url']
 * @property {string[]} [attributesToRetrieve]
 * @property {boolean} [typoTolerance]
 */

/** ['story', ['a','b']] → "story,(a,b)" */
export function serializeTags(tags) {
  if (!tags) return '';
  if (typeof tags === 'string') return tags;
  return tags.map((t) => (Array.isArray(t) ? `(${t.join(',')})` : t)).join(',');
}

const NUMERIC_OPS = new Set(['<', '<=', '=', '>', '>=', '!=']);

/** { points: ['>', 10] } → "points>10" */
export function serializeNumericFilters(filters) {
  if (!filters) return '';
  if (typeof filters === 'string') return filters;
  if (Array.isArray(filters)) return filters.join(',');
  const parts = [];
  for (const [field, spec] of Object.entries(filters)) {
    const conditions = Array.isArray(spec[0]) ? spec : [spec];
    for (const [op, value] of conditions) {
      if (!NUMERIC_OPS.has(op) || !Number.isFinite(value)) throw new TypeError(`Invalid numeric filter ${field}${op}${value}`);
      parts.push(`${field}${op}${value}`);
    }
  }
  return parts.join(',');
}

/** @param {SearchParams} params */
export function buildSearchQuery(params = {}) {
  const q = new URLSearchParams();
  if (params.query) q.set('query', params.query);
  const tags = serializeTags(params.tags);
  if (tags) q.set('tags', tags);
  const numeric = serializeNumericFilters(params.numericFilters);
  if (numeric) q.set('numericFilters', numeric);
  if (params.page != null) q.set('page', String(Math.max(0, Math.floor(params.page))));
  if (params.hitsPerPage != null) q.set('hitsPerPage', String(Math.min(MAX_RESULTS, Math.max(1, Math.floor(params.hitsPerPage)))));
  if (params.restrictSearchableAttributes?.length) q.set('restrictSearchableAttributes', params.restrictSearchableAttributes.join(','));
  if (params.attributesToRetrieve?.length) q.set('attributesToRetrieve', params.attributesToRetrieve.join(','));
  if (params.typoTolerance === false) q.set('typoTolerance', 'false');
  return q.toString();
}

/**
 * @param {{ baseUrl?: string, concurrency?: number, timeout?: number, fetchImpl?: typeof fetch }} [config]
 */
export function createAlgoliaClient({
  baseUrl = ALGOLIA_BASE,
  concurrency = 4,
  timeout = 10 * SECOND,
  fetchImpl,
} = {}) {
  const limit = createLimiter(concurrency);
  const searches = createResourceCache({ max: 100, ttl: 60 * SECOND });
  const items = createResourceCache({ max: 30, ttl: 60 * SECOND });   // trees are large (≈200 KB for 400 comments)
  const users = createResourceCache({ max: 50, ttl: 5 * 60 * SECOND });

  const get = (path, signal, opts = {}) =>
    limit(() => fetchJson(`${baseUrl}/${path}`, { signal, timeout, fetchImpl, ...opts }), signal);

  /**
   * True when the requested page lies beyond the 1,000-result window, so the
   * request can be skipped entirely.
   */
  function beyondCap({ page = 0, hitsPerPage = 20 }) {
    return page * hitsPerPage >= MAX_RESULTS;
  }

  function emptyPage(params) {
    return { hits: [], nbHits: 0, nbPages: 0, page: params.page ?? 0, hitsPerPage: params.hitsPerPage ?? 20, query: params.query ?? '', capped: true };
  }

  function runSearch(endpoint, params, { signal, force } = {}) {
    if (beyondCap(params)) return Promise.resolve(emptyPage(params));
    const qs = buildSearchQuery(params);
    return searches.load(`${endpoint}?${qs}`, (s) => get(`${endpoint}?${qs}`, s), {
      signal,
      force,
      // newest-first results go stale quickly
      ttl: endpoint === 'search_by_date' ? 15 * SECOND : undefined,
    });
  }

  /**
   * Relevance-ranked search (ties broken by points, then comment count). With an
   * empty query this is effectively "most popular", useful for date-ranged tops.
   * @param {SearchParams} params
   */
  const search = (params, opts) => runSearch('search', params, opts);

  /** Newest-first search. @param {SearchParams} params */
  const searchByDate = (params, opts) => runSearch('search_by_date', params, opts);

  /**
   * Item with its full nested comment tree. Resolves null for missing, deleted,
   * dead or not-yet-indexed items.
   * @param {number} id
   */
  function getItem(id, { signal, force } = {}) {
    if (!Number.isInteger(id) || id <= 0) return Promise.resolve(null);
    return items.load(`item:${id}`, (s) => get(`items/${id}`, s, { notFoundAsNull: true }), {
      signal,
      force,
      ttl: (value) => (value ? undefined : 10 * SECOND), // might be indexed soon
    });
  }

  /**
   * @param {string} username
   * @returns {Promise<{ username: string, about: string|null, karma: number } | null>}
   *   null on 404. NOTE: unknown users currently produce HTTP 500, which is
   *   indistinguishable from an outage, so it is thrown as an ApiError. Prefer
   *   firebase.getUser for profile lookups.
   */
  function getUser(username, { signal, force } = {}) {
    if (!username) return Promise.resolve(null);
    return users.load(`user:${username}`, (s) => get(`users/${encodeURIComponent(username)}`, s, {
      notFoundAsNull: true,
      retries: 0, // a 500 here usually means "no such user"; don't hammer the API
    }), { signal, force });
  }

  return {
    search, searchByDate, getItem, getUser,
    _limit: limit,
    clearCache() { searches.clear(); items.clear(); users.clear(); },
  };
}

/** Shared default client. */
export const algolia = createAlgoliaClient();
