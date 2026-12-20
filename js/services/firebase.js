/**
 * Official Hacker News API (Firebase) — https://github.com/HackerNews/API
 *
 * Raw client: returns the API's own JSON shapes (see normalize.js for the app
 * model). Every documented endpoint is covered:
 *
 *   /v0/item/<id>.json            getItem, getItems
 *   /v0/user/<id>.json            getUser
 *   /v0/maxitem.json              getMaxItem
 *   /v0/{top,new,best}stories     getStoryIds
 *   /v0/{ask,show,job}stories     getStoryIds
 *   /v0/updates.json              getUpdates
 *   live (Server-Sent Events)     subscribe
 *
 * Verified behaviour (Dec 2026):
 *   - Missing items/users return HTTP 200 with body `null`, never 404.
 *   - Deleted items: { id, type, time, parent?, deleted: true } — no `by`, no `text`.
 *   - Dead (flagged) items: { ..., dead: true, text: "[dead]" }.
 *   - List sizes: top/new 500, best 200, ask/show/job up to 200.
 *   - There is no batch endpoint; each item costs one request.
 *   - CORS: Access-Control-Allow-Origin mirrors the request origin.
 */
import { fetchJson, abortError } from './http.js';
import { createResourceCache } from './cache.js';
import { createLimiter } from '../utils/concurrency.js';

export const FIREBASE_BASE = 'https://hacker-news.firebaseio.com/v0';

/** Feed names accepted by getStoryIds → endpoint name. */
export const STORY_LISTS = {
  top: 'topstories',
  new: 'newstories',
  best: 'beststories',
  ask: 'askstories',
  show: 'showstories',
  job: 'jobstories',
  jobs: 'jobstories',
};

const SECOND = 1000;

/**
 * @param {{
 *   baseUrl?: string,
 *   concurrency?: number,     max simultaneous requests to Firebase
 *   timeout?: number,
 *   fetchImpl?: typeof fetch,
 *   EventSourceImpl?: typeof EventSource,
 * }} [config]
 */
export function createFirebaseClient({
  baseUrl = FIREBASE_BASE,
  concurrency = 10,
  timeout = 8 * SECOND,
  fetchImpl,
  EventSourceImpl = globalThis.EventSource,
} = {}) {
  const limit = createLimiter(concurrency);

  // Separate caches so a burst of items can't evict the small, hot lists.
  const lists = createResourceCache({ max: 20, ttl: 30 * SECOND });
  const items = createResourceCache({ max: 2000, ttl: 2 * 60 * SECOND });
  const users = createResourceCache({ max: 100, ttl: 5 * 60 * SECOND });
  const live = createResourceCache({ max: 4, ttl: 0 }); // de-dup only: maxitem, updates

  const get = (path, signal) =>
    limit(() => fetchJson(`${baseUrl}/${path}.json`, { signal, timeout, fetchImpl }), signal);

  /**
   * Ranked story IDs for a feed.
   * @param {'top'|'new'|'best'|'ask'|'show'|'job'|'jobs'} feed
   * @param {{ signal?: AbortSignal, force?: boolean }} [opts]
   * @returns {Promise<number[]>}
   */
  function getStoryIds(feed, { signal, force } = {}) {
    const endpoint = STORY_LISTS[feed];
    if (!endpoint) return Promise.reject(new TypeError(`Unknown feed "${feed}"`));
    return lists.load(endpoint, async (s) => {
      const ids = await get(endpoint, s);
      return Array.isArray(ids) ? ids.filter(Number.isInteger) : [];
    }, { signal, force });
  }

  /**
   * One item (story, comment, job, poll or pollopt). Resolves null when the
   * item does not exist (yet). Deleted/dead items are returned as-is.
   * @param {number} id
   * @param {{ signal?: AbortSignal, force?: boolean }} [opts]
   * @returns {Promise<object|null>}
   */
  function getItem(id, { signal, force } = {}) {
    if (!Number.isInteger(id) || id <= 0) return Promise.resolve(null);
    return items.load(`item:${id}`, async (s) => {
      const item = await get(`item/${id}`, s);
      return item && typeof item === 'object' && item.id === id ? item : null;
    }, {
      signal,
      force,
      // A null may be an ID that isn't visible yet — don't remember it for long.
      ttl: (value) => (value ? undefined : 10 * SECOND),
    });
  }

  /**
   * Many items in parallel, bounded by the shared limiter. Order matches `ids`;
   * missing items are null. A failure of one item doesn't fail the batch unless
   * every item failed (then the first error is thrown).
   * @param {number[]} ids
   * @param {{ signal?: AbortSignal, force?: boolean }} [opts]
   * @returns {Promise<(object|null)[]>}
   */
  async function getItems(ids, { signal, force } = {}) {
    const settled = await Promise.allSettled(ids.map((id) => getItem(id, { signal, force })));
    if (signal?.aborted) throw abortError();
    const failures = settled.filter((r) => r.status === 'rejected');
    if (failures.length && failures.length === settled.length) throw failures[0].reason;
    return settled.map((r) => (r.status === 'fulfilled' ? r.value : null));
  }

  /**
   * @param {string} username  case-sensitive
   * @returns {Promise<{ id: string, created: number, karma: number, about?: string, submitted?: number[] } | null>}
   */
  function getUser(username, { signal, force } = {}) {
    if (!username || typeof username !== 'string') return Promise.resolve(null);
    return users.load(`user:${username}`, (s) => get(`user/${encodeURIComponent(username)}`, s), { signal, force });
  }

  /** Largest item id currently allocated. */
  function getMaxItem({ signal } = {}) {
    return live.load('maxitem', (s) => get('maxitem', s), { signal });
  }

  /** Recently changed items and profiles. @returns {Promise<{ items: number[], profiles: string[] }>} */
  function getUpdates({ signal } = {}) {
    return live.load('updates', async (s) => {
      const data = await get('updates', s);
      return { items: data?.items ?? [], profiles: data?.profiles ?? [] };
    }, { signal });
  }

  /**
   * Live value via Firebase's REST streaming (Server-Sent Events). Falls back
   * to polling where EventSource is unavailable.
   *
   *   const stop = firebase.subscribe('updates', (value) => …);
   *
   * @param {string} path  e.g. 'maxitem', 'updates', 'item/8863', 'topstories'
   * @param {(value: any) => void} onValue
   * @param {{ onError?: (err: unknown) => void, pollInterval?: number }} [opts]
   * @returns {() => void} unsubscribe
   */
  function subscribe(path, onValue, { onError, pollInterval = 30 * SECOND } = {}) {
    const url = `${baseUrl}/${path}.json`;

    if (!EventSourceImpl) {
      const controller = new AbortController();
      const tick = async () => {
        try {
          onValue(await fetchJson(url, { signal: controller.signal, timeout, fetchImpl }));
        } catch (err) {
          if (!controller.signal.aborted) onError?.(err);
        }
      };
      tick();
      const timer = setInterval(tick, pollInterval);
      return () => { clearInterval(timer); controller.abort(); };
    }

    let value = null;
    const source = new EventSourceImpl(url);
    const apply = (event, merge) => {
      try {
        const { path: p, data } = JSON.parse(event.data);
        value = applyAtPath(value, p, data, merge);
        onValue(value);
      } catch (err) {
        onError?.(err);
      }
    };
    source.addEventListener('put', (e) => apply(e, false));
    source.addEventListener('patch', (e) => apply(e, true));
    source.addEventListener('cancel', () => { onError?.(new Error('Stream cancelled by server')); source.close(); });
    source.addEventListener('error', (e) => onError?.(e)); // EventSource reconnects by itself
    return () => source.close();
  }

  return {
    getStoryIds, getItem, getItems, getUser, getMaxItem, getUpdates, subscribe,
    /** exposed for diagnostics and tests */
    _limit: limit,
    clearCache() { lists.clear(); items.clear(); users.clear(); },
  };
}

/** Apply a Firebase `put` (replace) or `patch` (merge) at a "/a/b" path. */
export function applyAtPath(root, path, data, merge) {
  const keys = path.split('/').filter(Boolean);
  if (!keys.length) return merge && root && typeof root === 'object' ? { ...root, ...data } : data;
  const copy = Array.isArray(root) ? [...root] : { ...(root ?? {}) };
  const [head, ...rest] = keys;
  copy[head] = applyAtPath(copy[head], `/${rest.join('/')}`, data, merge);
  return copy;
}

/** Shared default client. */
export const firebase = createFirebaseClient();
