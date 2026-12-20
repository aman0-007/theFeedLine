const abortError = () => new DOMException('The operation was aborted.', 'AbortError');

/**
 * A limiter caps how many tasks run at once. Use one shared limiter per API
 * so the *total* number of open requests stays bounded, no matter how many
 * views or components are asking for data.
 *
 *   const limit = createLimiter(8);
 *   const item = await limit(() => fetchJson(url), signal);
 *
 * Queued tasks whose signal aborts are removed without ever starting.
 */
export function createLimiter(maxConcurrent) {
  let active = 0;
  /** @type {{ run: () => void, signal?: AbortSignal, onAbort?: () => void }[]} */
  const queue = [];

  function next() {
    while (active < maxConcurrent && queue.length) {
      const job = queue.shift();
      job.signal?.removeEventListener('abort', job.onAbort);
      job.run();
    }
  }

  /**
   * @template T
   * @param {() => Promise<T>} task
   * @param {AbortSignal} [signal]
   * @returns {Promise<T>}
   */
  function limit(task, signal) {
    if (signal?.aborted) return Promise.reject(abortError());

    return new Promise((resolve, reject) => {
      const job = {
        signal,
        run() {
          active++;
          Promise.resolve()
            .then(task)
            .then(resolve, reject)
            .finally(() => { active--; next(); });
        },
      };
      if (signal) {
        job.onAbort = () => {
          const i = queue.indexOf(job);
          if (i !== -1) queue.splice(i, 1);
          reject(abortError());
        };
        signal.addEventListener('abort', job.onAbort, { once: true });
      }
      queue.push(job);
      next();
    });
  }

  Object.defineProperties(limit, {
    active: { get: () => active },
    pending: { get: () => queue.length },
  });
  return limit;
}

/**
 * Map over `items` with at most `concurrency` in flight; results keep input order.
 * @template T, R
 * @param {T[]} items
 * @param {(item: T, index: number) => Promise<R>} fn
 * @param {{ concurrency?: number, signal?: AbortSignal }} [opts]
 * @returns {Promise<R[]>}
 */
export async function mapLimit(items, fn, { concurrency = 6, signal } = {}) {
  const limit = createLimiter(concurrency);
  return Promise.all(items.map((item, i) => limit(() => fn(item, i), signal)));
}
