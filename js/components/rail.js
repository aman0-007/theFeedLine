import { html } from '../utils/html.js';
import { plural, compactNumber } from '../utils/format.js';

/**
 * Compact ranked list for the right rail.
 * @param {string} title
 * @param {import('./story-card.js').Story[]} stories
 * @param {(s: import('./story-card.js').Story) => string} metaFn
 */
export function railList(title, stories, metaFn) {
  return html`
    <section class="rail-section" aria-label="${title}">
      <h2 class="rail-section__title">${title}</h2>
      <ol class="rail-list">
        ${stories.map((s, i) => html`
          <li class="rail-list__item" data-id="${s.id}">
            <span class="rail-list__rank" aria-hidden="true">${i + 1}</span>
            <a class="rail-list__title" href="#/item/${s.id}">${s.title}</a>
            <span class="rail-list__meta">${metaFn(s)}</span>
          </li>`)}
      </ol>
    </section>`;
}

/** @param {{ mostDiscussed: any[], rising: any[] }} data */
export function rail({ mostDiscussed, rising }) {
  return html`
    <div class="rail">
      ${railList('Most discussed', mostDiscussed, discussedMeta)}
      ${railList('Rising on New', rising, risingMeta)}
      ${aboutNote()}
    </div>`;
}

/** Colophon shown in the rail on wide screens and under the feed elsewhere. */
export function aboutNote() {
  return html`
    <aside class="rail-note">
      <h2 class="rail-note__title">About this edition</h2>
      <p>The FeedLine sets the Hacker News front page in type: ranked by the community, updated through the day, without the noise.</p>
    </aside>`;
}

export const discussedMeta = (s) => plural(s.commentCount ?? 0, 'comment');
export const risingMeta = (s) => `${compactNumber(s.score ?? 0)} points · ${s.by}`;

export function railSkeleton() {
  const section = html`
    <section class="rail-section" aria-hidden="true">
      <h2 class="rail-section__title"><span class="skel skel--text-sm" style="width:7rem"></span></h2>
      <ol class="rail-list">
        ${Array.from({ length: 4 }, (_, i) => html`
          <li class="rail-list__item rail-list__item--skeleton">
            <span class="rail-list__rank">${i + 1}</span>
            <div>
              <span class="skel skel--rail-line"></span>
              <span class="skel skel--rail-line"></span>
              <span class="skel skel--rail-meta"></span>
            </div>
          </li>`)}
      </ol>
    </section>`;
  return html`<div class="rail">${section}${section}</div>`;
}
