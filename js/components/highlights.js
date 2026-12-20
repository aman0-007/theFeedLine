import { html } from '../utils/html.js';
import { railList, discussedMeta, risingMeta } from './rail.js';

/**
 * Feed inserts for screens without the right rail (< 1280px): the rail's
 * content woven into the story list so the home page on phones carries the
 * same editorial modules — a swipeable "Most discussed" strip and a compact
 * "Rising on New" panel. Rendered as <li> so they can sit inside the feed <ol>;
 * hidden by CSS where the rail is visible.
 */

/** Horizontal, swipeable cards. */
export function discussedStrip(stories) {
  if (!stories.length) return '';
  return html`
    <li class="feed-insert" data-insert="discussed">
      <section class="highlights" aria-label="Most discussed">
        <header class="highlights__head">
          <h2 class="highlights__title">Most discussed</h2>
          <span class="highlights__hint" aria-hidden="true">Swipe</span>
        </header>
        <ol class="highlights__track">
          ${stories.map((s, i) => html`
            <li class="highlight-card" data-id="${s.id}">
              <span class="highlight-card__rank" aria-hidden="true">${i + 1}</span>
              <a class="highlight-card__link" href="#/item/${s.id}">${s.title}</a>
              <span class="highlight-card__meta">${discussedMeta(s)}</span>
            </li>`)}
        </ol>
      </section>
    </li>`;
}

/** The rail's "Rising on New" list in a quiet panel. */
export function risingPanel(stories) {
  if (!stories.length) return '';
  return html`
    <li class="feed-insert feed-insert--panel" data-insert="rising">
      ${railList('Rising on New', stories, risingMeta)}
    </li>`;
}
