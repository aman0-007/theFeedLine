import { html } from '../utils/html.js';
import { dateline } from '../utils/format.js';

/**
 * Section head: kicker + dateline, serif title, one line of metadata.
 * `meta` may be markup (e.g. a skeleton) while data is loading.
 */
export function pageHeader({ id, kicker, title, meta = null, showDate = true }) {
  return html`
    <header class="page-header">
      <div class="page-header__top">
        <p class="page-header__kicker overline">${kicker}</p>
        ${showDate ? html`<p class="page-header__date">${dateline()}</p>` : ''}
      </div>
      <h1 class="page-header__title" ${id ? html`id="${id}"` : ''}>${title}</h1>
      ${meta !== null ? html`<p class="page-header__meta" data-slot="meta">${meta}</p>` : ''}
    </header>`;
}

export function pageHeaderMetaSkeleton() {
  return html`<span class="skel skel--text-sm" aria-hidden="true"></span>`;
}
