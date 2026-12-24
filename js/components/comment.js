import { html } from '../utils/html.js';
import { sanitizeHtml } from '../utils/sanitize.js';
import { timeAgo, isoTime, plural } from '../utils/format.js';

/**
 * Threaded comments and comment search hits.
 * Comment HTML comes from the API and always passes through sanitizeHtml.
 */

/**
 * @typedef {import('../services/normalize.js').Comment} Comment
 * @typedef {{ opId?: string, storyId: number, targetId?: number }} ThreadContext
 */

/**
 * A nested <ol> of comments.
 * @param {Comment[]} comments
 * @param {ThreadContext} ctx
 * @param {{ foldable?: boolean, openIds?: Set<number> }} [opts]
 *   foldable: tuck each comment's replies behind a "Show replies" button (used
 *             for the top level), except for the comments in `openIds`
 */
export function commentTree(comments, ctx, { foldable = false, openIds = new Set() } = {}) {
  if (!comments.length) return '';
  return html`<ol class="comment-tree">${comments.map((c) => commentItem(c, ctx, { foldable, open: openIds.has(c.id) }))}</ol>`;
}

/**
 * One comment with its replies. Replies that haven't been fetched yet (the
 * Firebase fallback loads one level at a time) get a "Load replies" button.
 * @param {Comment} c
 * @param {ThreadContext} ctx
 * @param {{ foldable?: boolean, open?: boolean }} [opts]
 */
export function commentItem(c, ctx, { foldable = false, open = false } = {}) {
  const canFold = foldable && c.children.length > 0;
  const removed = c.deleted || c.dead;
  const isOp = Boolean(c.by && ctx.opId && c.by === ctx.opId);
  const pendingKids = c.childrenLoaded ? [] : c.kids;
  const replyCount = c.childrenLoaded ? c.descendantCount : c.kids.length;
  const permalink = `#/item/${ctx.storyId}?c=${c.id}`;

  return html`
    <li class="comment ${c.id === ctx.targetId ? 'is-target' : ''} ${canFold && !open ? 'is-folded' : ''}" id="c-${c.id}" data-comment-id="${c.id}">
      <article class="comment__body" aria-label="${removed ? 'Removed comment' : `Comment by ${c.by}`}">
        <header class="comment__head">
          <button type="button" class="comment__toggle" data-action="toggle-comment" aria-expanded="true"
                  aria-label="Collapse thread">
            <span class="comment__toggle-glyph" aria-hidden="true"></span>
          </button>
          ${removed
            ? html`<span class="comment__author comment__author--removed">${c.deleted ? '[deleted]' : '[flagged]'}</span>`
            : html`<a class="comment__author" href="#/user/${c.by}">${c.by}</a>`}
          ${isOp ? html`<span class="comment__op" title="Original poster">OP</span>` : ''}
          <a class="comment__time" href="${permalink}" title="${new Date(c.time * 1000).toLocaleString()}">
            <time datetime="${isoTime(c.time)}">${timeAgo(c.time)}</time>
          </a>
          ${replyCount ? html`<span class="comment__collapsed-count">${plural(replyCount, 'reply', 'replies')} hidden</span>` : ''}
        </header>
        ${removed
          ? html`<p class="comment__text comment__text--removed">This comment was ${c.deleted ? 'deleted' : 'flagged'}.</p>`
          : html`<div class="comment__text prose">${sanitizeHtml(c.html)}</div>`}
      </article>
      ${canFold
        ? html`<button type="button" class="comment__more comment__replies" data-action="toggle-replies" aria-expanded="${String(open)}">
            <span class="comment__replies-show">Show ${plural(replyCount, 'reply', 'replies')}</span><span class="comment__replies-hide">Hide replies</span>
          </button>`
        : ''}
      ${c.children.length ? commentTree(c.children, ctx) : ''}
      ${pendingKids.length
        ? html`<button type="button" class="comment__more" data-action="load-replies" data-kids="${pendingKids.join(',')}">
            ${plural(pendingKids.length, 'reply', 'replies')}
          </button>`
        : ''}
    </li>`;
}

/** Placeholder rows while a thread loads. */
export function commentTreeSkeleton(count = 5) {
  return html`
    <div class="comment-tree comment-tree--loading" role="status">
      <span class="visually-hidden">Loading comments…</span>
      ${Array.from({ length: count }, (_, i) => html`
        <div class="comment comment--skeleton ${i % 3 === 1 ? 'comment--skeleton-reply' : ''}" aria-hidden="true">
          <span class="skel skel--comment-head"></span>
          <span class="skel skel--line"></span>
          <span class="skel skel--line"></span>
          <span class="skel skel--comment-short"></span>
        </div>`)}
    </div>`;
}

/**
 * A comment found by search or listed on a profile: context line, text
 * (with search highlights when present), metadata.
 * @param {{ id: number, by: string|null, time: number, html: string, storyId: number|null,
 *           storyTitle?: string, highlight?: string }} c
 */
export function commentHit(c) {
  const threadHref = c.storyId ? `#/item/${c.storyId}?c=${c.id}` : `#/item/${c.id}`;
  return html`
    <article class="comment-hit" data-id="${c.id}">
      ${c.storyTitle
        ? html`<p class="comment-hit__context">On <a href="#/item/${c.storyId}">${c.storyTitle}</a></p>`
        : ''}
      <div class="comment-hit__text prose">${sanitizeHtml(c.highlight || c.html)}</div>
      <div class="story__meta">
        ${c.by ? html`<a class="story__author" href="#/user/${c.by}">${c.by}</a>` : html`<span>[deleted]</span>`}
        <time datetime="${isoTime(c.time)}" title="${new Date(c.time * 1000).toLocaleString()}">${timeAgo(c.time)}</time>
        <a class="story__comments" href="${threadHref}">View in thread</a>
      </div>
    </article>`;
}
