import { html } from '../utils/html.js';
import { sanitizeHtml } from '../utils/sanitize.js';
import { htmlToText } from '../utils/text.js';
import { timeAgo, isoTime, plural, domainOf, compactNumber, readingTime } from '../utils/format.js';
import { icon, pointsGlyph } from './icons.js';
import { headlineParts } from './story-card.js';

/**
 * The head of a story page: kicker, serif headline, metadata, actions and the
 * post's own text. Shares the headline/label rules with the story card.
 */

/**
 * @param {import('../services/normalize.js').Story} story
 * @param {{ saved?: boolean }} [opts]
 */
export function storyDetail(story, { saved = false } = {}) {
  const { label, title } = headlineParts(story);
  const domain = domainOf(story.url);
  const kicker = label || (story.type === 'poll' ? 'Poll' : domain ? 'Link' : 'Discussion');

  return html`
    <article class="story-page" data-id="${story.id}">
      <header class="story-page__header">
        <div class="page-header__top">
          <p class="page-header__kicker overline">${kicker}</p>
          ${domain ? html`<p class="story-page__domain">${domain}</p>` : ''}
        </div>
        <h1 class="story-page__title" id="story-title">
          ${story.url
            ? html`<a href="${story.url}" target="_blank" rel="noopener noreferrer" data-action="open-article">${title}</a>`
            : title}
        </h1>
        <div class="story__meta story-page__meta" data-slot="story-meta">${storyMeta(story)}</div>

        <div class="story-page__actions">
          ${story.url
            ? html`<a class="button button--primary" href="${story.url}" target="_blank" rel="noopener noreferrer" data-action="open-article">
                Read article ${icon('external')}
              </a>`
            : ''}
          <button type="button" class="button story-page__save" data-action="toggle-save"
                  aria-pressed="${String(saved)}" aria-label="${saved ? 'Remove from saved' : 'Save story'}">
            ${icon('bookmark')}<span class="story-page__save-off">Save</span><span class="story-page__save-on">Saved</span>
          </button>
          <a class="button button--quiet" href="https://news.ycombinator.com/item?id=${story.id}" target="_blank" rel="noopener noreferrer">
            View on HN
          </a>
        </div>
      </header>

      ${story.html ? html`<div class="story-page__text prose">${sanitizeHtml(story.html)}</div>` : ''}
      <div data-slot="poll"></div>
    </article>`;
}

/** Points · author · time · comments — re-rendered when live updates arrive. */
export function storyMeta(story) {
  const isJob = story.type === 'job';
  return html`
    ${!isJob && story.score != null
      ? html`<span class="story__points" title="${story.score} points">${pointsGlyph()}${compactNumber(story.score)}<span class="visually-hidden"> points</span></span>`
      : ''}
    ${isJob || !story.by ? html`<span>Job posting</span>` : html`<a class="story__author" href="#/user/${story.by}">${story.by}</a>`}
    <time datetime="${isoTime(story.time)}" title="${new Date(story.time * 1000).toLocaleString()}">${timeAgo(story.time)}</time>
    ${!isJob ? html`<a class="story__comments" href="#/item/${story.id}" data-action="scroll-comments">${plural(story.commentCount ?? 0, 'comment')}</a>` : ''}
    ${story.wordCount ? html`<span class="story__readtime">${readingTime(story.wordCount)}</span>` : ''}`;
}

/**
 * Poll results as horizontal bars.
 * @param {{ id: number, text: string, score: number }[]} options
 */
export function pollResults(options) {
  if (!options.length) return '';
  const total = options.reduce((n, o) => n + o.score, 0) || 1;
  return html`
    <section class="poll" aria-label="Poll results">
      <ol class="poll__options">
        ${options.map((o) => {
          const pct = Math.round((o.score / total) * 100);
          return html`
            <li class="poll__option">
              <div class="poll__row">
                <span class="poll__text">${htmlToText(o.text)}</span>
                <span class="poll__score">${plural(o.score, 'point')} · ${pct}%</span>
              </div>
              <span class="poll__bar" style="--pct:${pct}%" aria-hidden="true"></span>
            </li>`;
        })}
      </ol>
    </section>`;
}

/** Same geometry as storyDetail while it loads. */
export function storyDetailSkeleton() {
  return html`
    <div class="story-page story-page--skeleton" role="status">
      <span class="visually-hidden">Loading story…</span>
      <div class="story-page__header" aria-hidden="true">
        <span class="skel skel--text-sm" style="width:5rem"></span>
        <span class="skel skel--title"></span>
        <span class="skel skel--title skel--title-short"></span>
        <span class="skel skel--meta"></span>
      </div>
    </div>`;
}
