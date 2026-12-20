/**
 * Helpers shared by the data-driven views: error messages, cancellation checks
 * and small labels. Kept out of components/ because they know about the API.
 */
import { emptyState } from '../components/empty-state.js';
import { icon } from '../components/icons.js';
import { html } from '../utils/html.js';
import { ApiError, isAbortError } from '../services/http.js';
import { timeAgo } from '../utils/format.js';

export { isAbortError };

/** A human explanation of why a request failed. */
export function describeError(err) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'You appear to be offline. Reconnect and try again.';
  }
  if (err instanceof ApiError) {
    if (err.code === 'timeout') return 'Hacker News is taking too long to respond. Try again in a moment.';
    if (err.code === 'http' && err.status === 429) return 'Too many requests right now. Wait a few seconds and try again.';
    if (err.code === 'http' && err.status >= 500) return 'Hacker News is having trouble right now. Try again shortly.';
  }
  return 'Something went wrong loading this page. Check your connection and try again.';
}

/**
 * Full-page error panel with a retry button.
 * @param {unknown} err
 * @param {{ title?: string, action?: string }} [opts]  action: data-action of the retry button
 */
export function errorState(err, { title = 'Couldn’t load this page', action = 'retry' } = {}) {
  return emptyState({
    icon: 'alert',
    tone: 'error',
    title,
    text: describeError(err),
    action: { label: 'Try again', action },
  });
}

/** "Updated just now" / "Updated 4m ago" from a ms timestamp. */
export function updatedLabel(ms) {
  const age = timeAgo(ms / 1000);
  return age === 'now' ? 'Updated just now' : `Updated ${age} ago`;
}

/** An AbortController that also aborts when `parent` does. */
export function childController(parent) {
  const controller = new AbortController();
  if (parent?.aborted) controller.abort();
  else parent?.addEventListener('abort', () => controller.abort(), { once: true });
  return controller;
}

/**
 * "Back" link at the top of detail pages on desktop, where there's no top bar
 * (phones get the back button in the top bar). Handled by main.js.
 */
export function backLink() {
  return html`
    <button type="button" class="page-back" data-action="back">
      ${icon('back')}<span>Back</span>
    </button>`;
}
