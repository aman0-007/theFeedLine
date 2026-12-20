import { abortError } from './http.js';

/**
 * Resource cache = TTL'd LRU store + in-flight request de-duplication.
 *
 *   const items = createResourceCache({ max: 1000, ttl: 60_000 });
 *   const item = await items.load(`item:${id}`, (signal) => fetchJson(url, { signal }), { signal });
 *
 * De-duplication with cancellation: concurrent callers for the same key share
 * ONE underlying request. Each caller can abort independently; the shared
 * request is only cancelled once every caller has aborted (reference counting).
 * So a view that unmounts never breaks a request another view still needs.
 */

const MISS = Symbol('miss');

/**
 * @param {{ max?: number, ttl?: number, now?: () => number }} [options]
 *   ttl: default time-to-live in ms (0 = don't store, only de-duplicate)
 */
export function createResourceCache({ max = 500, ttl = 60_000, now = Date.now } = {}) {
  /** @type {Map<string, { value: any, expires: number }>} */
  const store = new Map();
  /** @type {Map<string, { promise: Promise<any>, controller: AbortController, refs: number }>} */
  const inflight = new Map();

  function peek(key) {
    const entry = store.get(key);
    if (!entry) return MISS;
    if (entry.expires <= now()) {
      store.delete(key);
      return MISS;
    }
    // LRU: re-insert to mark as most recently used
    store.delete(key);
    store.set(key, entry);
    return entry.value;
  }

  function set(key, value, entryTtl = ttl) {
    if (entryTtl <= 0) return;
    store.delete(key);
    store.set(key, { value, expires: now() + entryTtl });
    while (store.size > max) store.delete(store.keys().next().value);
  }

  /** Attach one caller (with its own signal) to a shared in-flight entry. */
  function subscribe(entry, signal) {
    entry.refs++;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      if (--entry.refs === 0 && inflight.get(entry.key) === entry) {
        entry.controller.abort();
        inflight.delete(entry.key);
      }
    };

    if (!signal) return entry.promise.finally(() => { released = true; });
    if (signal.aborted) { release(); return Promise.reject(abortError()); }

    return new Promise((resolve, reject) => {
      const onAbort = () => { release(); reject(abortError()); };
      signal.addEventListener('abort', onAbort, { once: true });
      entry.promise.then(
        (v) => { released = true; signal.removeEventListener('abort', onAbort); resolve(v); },
        (e) => { released = true; signal.removeEventListener('abort', onAbort); reject(e); },
      );
    });
  }

  /**
   * @template T
   * @param {string} key
   * @param {(signal: AbortSignal) => Promise<T>} fetcher
   * @param {{ signal?: AbortSignal, ttl?: number | ((value: T) => number), force?: boolean }} [opts]
   *   ttl may be a function of the value — e.g. cache "missing" (null) results briefly
   *   force: bypass the stored value (still joins an in-flight request)
   * @returns {Promise<T>}
   */
  function load(key, fetcher, { signal, ttl: entryTtl, force = false } = {}) {
    if (!force) {
      const hit = peek(key);
      if (hit !== MISS) return Promise.resolve(hit);
    }

    let entry = inflight.get(key);
    if (!entry) {
      const controller = new AbortController();
      entry = { key, controller, refs: 0, promise: null };
      const self = entry;
      entry.promise = Promise.resolve()
        .then(() => fetcher(controller.signal))
        .then((value) => {
          const t = typeof entryTtl === 'function' ? entryTtl(value) : entryTtl ?? ttl;
          set(key, value, t);
          return value;
        })
        .finally(() => { if (inflight.get(key) === self) inflight.delete(key); });
      entry.promise.catch(() => {}); // rejections are delivered to subscribers
      inflight.set(key, entry);
    }
    return subscribe(entry, signal);
  }

  return {
    load,
    get: (key) => { const v = peek(key); return v === MISS ? undefined : v; },
    has: (key) => peek(key) !== MISS,
    set,
    delete: (key) => store.delete(key),
    clear: () => store.clear(),
    get size() { return store.size; },
    get inflightCount() { return inflight.size; },
  };
}
