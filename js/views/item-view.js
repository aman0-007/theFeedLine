import { html } from '../utils/html.js';
import { plural, readingTime, MIN_WORDS_FOR_READING_TIME } from '../utils/format.js';
import { countWords } from '../utils/text.js';
import { trackReading } from './reading-tracker.js';
import { emptyState } from '../components/empty-state.js';
import { storyDetail, storyDetailSkeleton, storyMeta, pollResults } from '../components/story-detail.js';
import { commentTree, commentTreeSkeleton } from '../components/comment.js';
import { hn } from '../services/hn.js';
import { savedIds, recordVisit } from '../services/library.js';
import { errorState, isAbortError, backLink } from './shared.js';

/**
 * Threads whose replies the reader opened, per story, for this session: coming
 * back to a story (e.g. from a profile) shows it as they left it.
 * @type {Map<number, Set<number>>}
 */
const openThreads = new Map();

/**
 * Story page: #/item/:id, optionally ?c=<commentId> to open at a comment.
 * Comment IDs are resolved to their story and redirected.
 *
 * @param {HTMLElement} outlet
 * @param {{ params: { id: string }, query: URLSearchParams, signal: AbortSignal }} ctx
 */
export async function render(outlet, { params, query, signal }) {
  const id = Number(params.id);
  const targetId = Number(query.get('c')) || undefined;

  if (!Number.isInteger(id) || id <= 0) {
    showNotFound(outlet);
    return;
  }

  document.title = 'Story — The FeedLine';
  outlet.innerHTML = String(html`
    ${backLink()}
    <div data-slot="story" aria-busy="true">${storyDetailSkeleton()}</div>
    <section class="comments" aria-labelledby="comments-title" data-slot="comments">
      ${commentTreeSkeleton(6)}
    </section>`);

  let result;
  try {
    result = await hn.getStory(id, { signal });
    if (!result) {
      // Not a story: maybe a comment permalink. Open it inside its thread.
      const storyId = await hn.getStoryIdForComment(id, { signal });
      if (signal.aborted) return;
      if (storyId) {
        history.replaceState(history.state, '', `#/item/${storyId}?c=${id}`);
        dispatchEvent(new HashChangeEvent('hashchange'));
        return;
      }
    }
  } catch (err) {
    if (isAbortError(err) || signal.aborted) return;
    console.error(err);
    outlet.innerHTML = String(errorState(err, { title: 'Couldn’t load this story' }));
    return;
  }
  if (signal.aborted) return;
  if (!result) {
    showNotFound(outlet);
    return;
  }

  const { story, comments, commentsFailed = false } = result;
  recordVisit(story.id, story);
  document.title = `${story.title} — The FeedLine`;

  const storySlot = outlet.querySelector('[data-slot="story"]');
  const commentsSlot = outlet.querySelector('[data-slot="comments"]');
  storySlot.innerHTML = String(storyDetail(story, { saved: savedIds.has(story.id) }));
  storySlot.setAttribute('aria-busy', 'false');

  const ctx = { opId: story.by, storyId: story.id, targetId };
  if (!openThreads.has(story.id)) openThreads.set(story.id, new Set());
  const openIds = openThreads.get(story.id);
  // Replies start folded, except the thread a permalink points into.
  const targetThread = targetId && comments.find((c) => containsComment(c, targetId));
  if (targetThread) openIds.add(targetThread.id);
  const foldable = comments.filter((c) => c.children.length);
  const allOpen = foldable.every((c) => openIds.has(c.id));
  const discussionWords = countCommentWords(comments);

  if (story.type === 'job') {
    commentsSlot.remove();
  } else {
    commentsSlot.innerHTML = String(html`
      <header class="comments__header">
        <h2 class="comments__title">
          <span id="comments-title">${plural(story.commentCount ?? 0, 'comment')}</span>
          ${discussionWords >= MIN_WORDS_FOR_READING_TIME
            ? html`<span class="comments__readtime">${readingTime(discussionWords)}</span>`
            : ''}
        </h2>
        ${foldable.length ? html`<button type="button" class="comments__collapse" data-action="toggle-all">${allOpen ? 'Collapse all' : 'Expand all'}</button>` : ''}
      </header>
      ${comments.length
        ? commentTree(comments, ctx, { foldable: true, openIds })
        : commentsFailed
        ? html`<div class="comments__empty comments__empty--error" role="alert">
            <p>Couldn’t load the comments.</p>
            <button type="button" class="button" data-action="retry">Try again</button>
          </div>`
        : html`<p class="comments__empty">No comments yet. ${story.commentCount ? 'Replies may take a minute to appear.' : ''}</p>`}`);
  }

  if (story.type === 'poll' && story.pollOptions?.length) {
    loadPoll(storySlot.querySelector('[data-slot="poll"]'), story.pollOptions, signal);
  }

  // The outlet outlives this render: the listener goes away when the route changes.
  outlet.addEventListener('click', (e) => onClick(e, { outlet, ctx, openIds, signal }), { signal });

  // Progress bar, saved position and auto "read" — not when opened at a specific comment.
  // A post with its own text is tracked to the end of that text, not through the
  // comments; link posts have only the discussion to read, so the whole page counts.
  const postOnly = (story.wordCount ?? 0) >= MIN_WORDS_FOR_READING_TIME;
  // Without its comments a link post has nothing to read here, so don't track it.
  if (postOnly || !commentsFailed) {
    trackReading({
      outlet,
      storyId: story.id,
      words: postOnly ? story.wordCount : (story.wordCount ?? 0) + discussionWords,
      content: postOnly ? storySlot.querySelector('.story-page') : null,
      signal,
      allowResume: !targetId,
    });
  }
  watchStory(outlet, story, signal);

  if (targetId) {
    const target = outlet.querySelector(`#c-${targetId}`);
    target?.scrollIntoView({ block: 'center' });
    target?.querySelector('.comment__toggle')?.focus({ preventScroll: true });
  }
}

/* ---- Interaction -------------------------------------------------------- */

async function onClick(e, { outlet, ctx, openIds, signal }) {
  const target = /** @type {HTMLElement} */ (e.target);

  const toggle = target.closest('[data-action="toggle-comment"]');
  if (toggle) {
    const li = toggle.closest('.comment');
    setCollapsed(li, !li.classList.contains('is-collapsed'));
    return;
  }

  const replies = target.closest('[data-action="toggle-replies"]');
  if (replies) {
    const li = replies.closest('.comment');
    setFolded(li, !li.classList.contains('is-folded'), openIds);
    updateToggleAll(outlet);
    return;
  }

  if (target.closest('[data-action="toggle-all"]')) {
    const fold = !outlet.querySelector('.comment.is-folded');
    foldableComments(outlet).forEach((li) => {
      setFolded(li, fold, openIds);
      if (!fold) setCollapsed(li, false);
    });
    updateToggleAll(outlet);
    return;
  }

  if (target.closest('[data-action="scroll-comments"]')) {
    e.preventDefault();
    outlet.querySelector('.comments')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }

  const more = target.closest('[data-action="load-replies"]');
  if (more && !more.disabled) {
    const ids = more.dataset.kids.split(',').map(Number).filter(Number.isInteger);
    const label = more.textContent;
    more.disabled = true;
    more.textContent = 'Loading replies…';
    try {
      const replies = await hn.getComments(ids, { signal });
      if (signal.aborted) return;
      more.insertAdjacentHTML('beforebegin', String(commentTree(replies, ctx)));
      more.remove();
    } catch (err) {
      if (isAbortError(err) || signal.aborted) return;
      more.disabled = false;
      more.textContent = 'Couldn’t load replies — try again';
      more.dataset.label = label;
    }
  }
}

/** Top-level comments that have replies to show or hide. */
const foldableComments = (outlet) => [...outlet.querySelectorAll('.comment__replies')].map((btn) => btn.closest('.comment'));

/** Show or hide a top-level comment's replies; its own text stays visible. */
function setFolded(li, folded, openIds) {
  li.classList.toggle('is-folded', folded);
  li.querySelector(':scope > .comment__replies')?.setAttribute('aria-expanded', String(!folded));
  const id = Number(li.dataset.commentId);
  if (folded) openIds.delete(id);
  else openIds.add(id);
}

function updateToggleAll(outlet) {
  const btn = outlet.querySelector('[data-action="toggle-all"]');
  if (btn) btn.textContent = outlet.querySelector('.comment.is-folded') ? 'Expand all' : 'Collapse all';
}

function setCollapsed(li, collapsed) {
  li.classList.toggle('is-collapsed', collapsed);
  const btn = li.querySelector(':scope > .comment__body .comment__toggle');
  btn?.setAttribute('aria-expanded', String(!collapsed));
  btn?.setAttribute('aria-label', collapsed ? 'Expand thread' : 'Collapse thread');
}

/* ---- Async extras ------------------------------------------------------- */

async function loadPoll(slot, options, signal) {
  try {
    const results = await hn.getPollOptions(options, { signal });
    if (!signal.aborted) slot.innerHTML = String(pollResults(results));
  } catch {
    // poll results are supplementary
  }
}

/** Keep points and comment count current via Firebase's `updates` stream. */
function watchStory(outlet, story, signal) {
  let busy = false;
  const stop = hn.watchUpdates(async (value) => {
    if (busy || signal.aborted || document.hidden || !value?.items?.includes(story.id)) return;
    busy = true;
    try {
      const [fresh] = await hn.getStoriesByIds([story.id], { force: true, signal });
      if (!fresh || signal.aborted) return;
      const meta = outlet.querySelector('[data-slot="story-meta"]');
      if (meta) meta.innerHTML = String(storyMeta(fresh));
      const title = outlet.querySelector('#comments-title');
      if (title) title.textContent = plural(fresh.commentCount ?? 0, 'comment');
    } catch {
      // best-effort
    } finally {
      busy = false;
    }
  }, { onError: () => {} });
  signal.addEventListener('abort', stop, { once: true });
}

function showNotFound(outlet) {
  document.title = 'Story not found — The FeedLine';
  outlet.innerHTML = String(emptyState({
    icon: 'alert',
    title: 'This story isn’t available',
    text: 'It may have been deleted, flagged, or not exist yet.',
    action: { label: 'Back to the front page', href: '#/top' },
  }));
}

/** Whether `id` is this comment or one of its loaded replies. */
function containsComment(comment, id) {
  return comment.id === id || comment.children.some((c) => containsComment(c, id));
}

/** Words across a loaded comment tree (sets the discussion's reading time). */
function countCommentWords(comments) {
  let words = 0;
  const walk = (list) => list.forEach((c) => { words += countWords(c.html); walk(c.children); });
  walk(comments);
  return words;
}
