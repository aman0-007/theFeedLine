import { html } from '../utils/html.js';
import { storyListSkeleton } from './story-list.js';

/**
 * "More …" pagination footer shared by feeds, search results and profiles.
 *
 *   ${loadMoreFooter('More stories')}
 *   bindLoadMore(container, { signal, load: async () => { …append…; return hasMore } })
 */
export function loadMoreFooter(label = 'More stories') {
  return html`
    <div class="story-list__footer" data-label="${label}">
      <p class="story-list__status" role="status" hidden></p>
      <button type="button" class="button" data-action="load-more">${label}</button>
    </div>`;
}

/**
 * Wire up the footer inside `container`. While loading, skeleton rows sit after
 * `.story-list`; on failure the button becomes "Try again" with a short note.
 *
 * @param {HTMLElement} container
 * @param {{ signal: AbortSignal, load: () => Promise<boolean>, skeletonRows?: number }} opts
 *   load: fetch + append the next page; resolve whether more pages remain
 */
export function bindLoadMore(container, { signal, load, skeletonRows = 4 }) {
  async function onClick(e) {
    const btn = e.target.closest('[data-action="load-more"]');
    if (!btn || btn.disabled || !container.contains(btn)) return;
    const footer = btn.closest('.story-list__footer');
    const status = footer.querySelector('.story-list__status');

    const placeholder = document.createElement('div');
    placeholder.innerHTML = String(storyListSkeleton(skeletonRows));
    footer.before(placeholder);
    btn.disabled = true;
    status.hidden = true;

    try {
      const hasMore = await load();
      if (signal.aborted) return;
      if (hasMore) {
        btn.disabled = false;
        btn.textContent = footer.dataset.label;
      } else {
        footer.remove();
      }
    } catch (err) {
      if (err?.name === 'AbortError' || signal.aborted) return;
      console.error(err);
      btn.disabled = false;
      btn.textContent = 'Try again';
      status.textContent = 'Couldn’t load more. Check your connection.';
      status.hidden = false;
    } finally {
      placeholder.remove();
    }
  }
  container.addEventListener('click', onClick);
  signal.addEventListener('abort', () => container.removeEventListener('click', onClick), { once: true });
}
