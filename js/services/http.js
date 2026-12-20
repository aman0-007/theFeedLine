/**
 * fetch wrapper used by every API module.
 *
 *  - Per-attempt timeout, linked to the caller's AbortSignal
 *  - Retries with exponential backoff + jitter for transient failures
 *    (network errors, timeouts, 408/425/429/5xx); honours Retry-After
 *  - Never retries after the caller aborts
 *  - Typed errors (ApiError) so the UI can tell "offline" from "server error"
 *  - Optional: treat 404 as "missing" (resolve null) instead of an error
 */

/** @typedef {'network'|'timeout'|'http'|'parse'} ApiErrorCode */

export class ApiError extends Error {
  /**
   * @param {string} message
   * @param {{ code: ApiErrorCode, url: string, status?: number, cause?: unknown }} info
   */
  constructor(message, { code, url, status, cause }) {
    super(message, { cause });
    this.name = 'ApiError';
    this.code = code;
    this.url = url;
    this.status = status;
  }

  /** True for failures worth retrying. */
  get transient() {
    return this.code === 'network' || this.code === 'timeout' ||
      (this.code === 'http' && (this.status === 408 || this.status === 425 || this.status === 429 || this.status >= 500));
  }
}

export const isAbortError = (err) => err?.name === 'AbortError';

export function abortError() {
  return new DOMException('The operation was aborted.', 'AbortError');
}

/** Resolves after `ms`, rejects early if `signal` aborts. */
export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    function onAbort() { clearTimeout(t); reject(abortError()); }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function backoff(attempt, base) {
  const exp = base * 2 ** attempt;
  return exp / 2 + Math.random() * (exp / 2); // "equal jitter"
}

function retryAfterMs(response) {
  const value = response.headers.get('retry-after');
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return seconds * 1000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
}

/**
 * One attempt: fetch with a timeout tied to the outer signal.
 * @returns {Promise<Response>}
 */
async function attempt(url, { signal, timeout, fetchImpl, headers }) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeout);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    return await fetchImpl(url, { signal: controller.signal, headers, credentials: 'omit' });
  } catch (err) {
    if (signal?.aborted) throw abortError();
    if (timedOut) throw new ApiError(`Request timed out after ${timeout}ms`, { code: 'timeout', url, cause: err });
    throw new ApiError('Network request failed', { code: 'network', url, cause: err });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Fetch and parse JSON.
 *
 * @param {string} url
 * @param {{
 *   signal?: AbortSignal,
 *   timeout?: number,          per attempt, ms
 *   retries?: number,          additional attempts after the first
 *   retryBase?: number,        backoff base, ms
 *   notFoundAsNull?: boolean,  resolve null on HTTP 404
 *   fetchImpl?: typeof fetch,  injectable for tests
 * }} [options]
 * @returns {Promise<any>}
 */
export async function fetchJson(url, {
  signal,
  timeout = 10_000,
  retries = 2,
  retryBase = 400,
  notFoundAsNull = false,
  fetchImpl = globalThis.fetch.bind(globalThis),
} = {}) {
  for (let i = 0; ; i++) {
    if (signal?.aborted) throw abortError();
    let waitMs = null;

    try {
      const response = await attempt(url, { signal, timeout, fetchImpl, headers: { Accept: 'application/json' } });

      if (response.status === 404 && notFoundAsNull) return null;

      if (!response.ok) {
        const err = new ApiError(`HTTP ${response.status} ${response.statusText}`.trim(), { code: 'http', status: response.status, url });
        if (err.transient) waitMs = retryAfterMs(response);
        throw err;
      }

      let text;
      try {
        text = await response.text();
      } catch (err) {
        if (signal?.aborted) throw abortError();
        throw new ApiError('Connection dropped while reading response', { code: 'network', url, cause: err });
      }
      try {
        return JSON.parse(text);
      } catch (err) {
        throw new ApiError('Response was not valid JSON', { code: 'parse', status: response.status, url, cause: err });
      }
    } catch (err) {
      if (isAbortError(err)) throw err;
      const retryable = err instanceof ApiError && err.transient && i < retries;
      if (!retryable) throw err;
      await sleep(waitMs ?? backoff(i, retryBase), signal);
    }
  }
}
