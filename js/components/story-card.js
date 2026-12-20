import { html } from '../utils/html.js';
import { timeAgo, isoTime, plural, domainOf, compactNumber, readingTime, MIN_WORDS_FOR_READING_TIME } from '../utils/format.js';
import { icon, pointsGlyph } from './icons.js';
import { HOT_COMMENT_THRESHOLD } from '../config.js';

/**
 * @typedef {Object} Story
 * @property {number} id
 * @property {string} title
 * @property {string} [url]
 * @property {string} by
 * @property {number} [score]
 * @property {number} time            Unix seconds
 * @property {number} [commentCount]
 * @property {'story'|'ask'|'show'|'job'} type
 * @property {string} [excerpt]       Plain-text excerpt for text posts
 * @property {number} [wordCount]     Words in the post's own text
 */

const LABELS = { ask: 'Ask HN', show: 'Show HN', job: 'Hiring' };
const PREFIX = /^(Ask|Show|Tell|Launch) HN:\s*/i;

/** Split "Show HN: Foo" into label + clean headline. */
export function headlineParts(story) {
  const label = LABELS[story.type] ?? (story.title.match(/^Tell HN:/i) ? 'Tell HN' : '');
  return { label, title: label ? story.title.replace(PREFIX, '') : story.title };
}

/**
 * @param {Story} story
 * @param {{ rank?: number, lead?: boolean, read?: boolean, saved?: boolean, hideLabel?: boolean,
 *           progress?: number, kicker?: string }} [opts]
 *   hideLabel: inside the Ask/Show/Jobs sections the label is redundant
 *   progress:  0–1, how far the reader got through the story page (shown when partly read)
 *   kicker:    replaces the type label (e.g. the matched topic in My Interests); title kept whole
 */
export function storyCard(story, { rank, lead = false, read = false, saved = false, hideLabel = false, progress = 0, kicker = '' } = {}) {
  const parts = headlineParts(story);
  const label = kicker || (hideLabel ? '' : parts.label);
  const title = kicker ? story.title : parts.title;
  const percent = Math.round(progress * 100);
  const itemHref = `#/item/${story.id}`;
  const href = story.url || itemHref;
  const external = Boolean(story.url);
  const domain = domainOf(story.url);
  const isJob = story.type === 'job';
  const hot = (story.commentCount ?? 0) >= HOT_COMMENT_THRESHOLD;

  return html`
    <article class="story ${lead ? 'story--lead' : ''} ${read ? 'is-read' : ''}" data-id="${story.id}">
      <span class="story__rank" aria-hidden="true">${rank ?? ''}</span>

      <div class="story__body">
        <h3 class="story__headline">
          ${label ? html`<span class="story__label">${label}</span>` : ''}
          <a class="story__title" href="${href}" ${external ? html`target="_blank" rel="noopener noreferrer"` : ''}>${title}</a>
          ${domain ? html` <span class="story__domain">${domain}</span>` : ''}
        </h3>

        ${lead && story.excerpt ? html`<p class="story__excerpt">${story.excerpt}</p>` : ''}

        <div class="story__meta">
          ${!isJob && story.score != null
            ? html`<span class="story__points" title="${story.score} points">${pointsGlyph()}${compactNumber(story.score)}<span class="visually-hidden"> points</span></span>`
            : ''}
          ${isJob ? html`<span>Job posting</span>` : html`<a class="story__author" href="#/user/${story.by}">${story.by}</a>`}
          <time datetime="${isoTime(story.time)}" title="${new Date(story.time * 1000).toLocaleString()}">${timeAgo(story.time)}</time>
          ${!isJob
            ? html`<a class="story__comments ${hot ? 'story__comments--hot' : ''}" href="${itemHref}">${
                story.commentCount ? plural(story.commentCount, 'comment') : 'discuss'
              }</a>`
            : ''}
          ${(story.wordCount ?? 0) >= MIN_WORDS_FOR_READING_TIME
            ? html`<span class="story__readtime">${readingTime(story.wordCount)}</span>`
            : ''}
          ${read
            ? html`<span class="story__progress story__progress--done">Read</span>`
            : percent >= 5 ? html`<span class="story__progress" title="You’ve read ${percent}% of this page">${percent}% read</span>` : ''}
        </div>
      </div>

      <div class="story__actions">
        <button type="button" class="story__save" data-action="toggle-save" aria-pressed="${String(saved)}"
                aria-label="${saved ? 'Remove from saved' : 'Save story'}">
          ${icon('bookmark')}
        </button>
      </div>
    </article>`;
}

/** Placeholder with the same geometry as storyCard. */
export function storyCardSkeleton({ lead = false } = {}) {
  return html`
    <div class="story story--skeleton ${lead ? 'story--lead' : ''}" aria-hidden="true">
      <span class="story__rank"><span class="skel skel--rank"></span></span>
      <div class="story__body">
        <span class="skel skel--line"></span>
        <span class="skel skel--line"></span>
        <span class="skel skel--meta"></span>
      </div>
      <span></span>
    </div>`;
}
