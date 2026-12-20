import { FEEDS, PAGE_SIZE } from '../config.js';
import { html } from '../utils/html.js';
import { plural } from '../utils/format.js';
import { pageHeader, pageHeaderMetaSkeleton } from '../components/page-header.js';
import { storyItems, storyListSkeleton } from '../components/story-list.js';
import { storyCard } from '../components/story-card.js';
import { rail, railSkeleton, aboutNote } from '../components/rail.js';
import { discussedStrip, risingPanel } from '../components/highlights.js';
import { emptyState } from '../components/empty-state.js';
import { loadMoreFooter, bindLoadMore } from '../components/load-more.js';
import { hn } from '../services/hn.js';
import { readIds, savedIds, readingProgress } from '../services/library.js';
import { errorState, isAbortError, updatedLabel } from './shared.js';

export const wide = true;

/** Inside these sections the "Ask HN" / "Show HN" / "Hiring" label is redundant. */
const LABELLESS_FEEDS = new Set(['ask', 'show', 'jobs']);

/** If a whole page is dead/deleted items, fetch up to this many more pages before giving up. */
const MAX_EMPTY_PAGE_SKIPS = 3;

/**
 * @param {HTMLElement} outlet
 * @param {{ params: { feed: string }, signal: AbortSignal }} ctx
 */
export async function render(outlet, { params, signal }) {
  const feed = FEEDS.find((f) => f.key === params.feed) ?? FEEDS[0];
  document.title = `${feed.title} — The FeedLine`;

  outlet.innerHTML = String(html`
    <div class="feed-layout">
      <section class="feed-layout__main" aria-labelledby="feed-title">
        ${pageHeader({ id: 'feed-title', kicker: feed.kicker, title: feed.title, meta: pageHeaderMetaSkeleton() })}
        <div data-slot="list" aria-busy="true">${storyListSkeleton(12, { lead: feed.lead })}</div>
        <div class="feed-colophon">${aboutNote()}</div>
      </section>
      <aside class="feed-layout__rail" aria-label="Highlights" data-slot="rail">${railSkeleton()}</aside>
    </div>`);

  const listSlot = outlet.querySelector('[data-slot="list"]');
  const metaSlot = outlet.querySelector('[data-slot="meta"]');
  const railSlot = outlet.querySelector('[data-slot="rail"]');

  const hideLabels = LABELLESS_FEEDS.has(feed.key);
  const showInserts = feed.key !== 'jobs'; // front-page highlights don't belong among job ads
  let page = 0;
  let shown = 0; // stories rendered so far; ranks stay contiguous when dead items are skipped

  /** Fetch the next page with stories in it, skipping pages that were entirely dead/deleted. */
  async function fetchNext() {
    let result;
    for (let skips = 0; skips <= MAX_EMPTY_PAGE_SKIPS; skips += 1) {
      result = await hn.getFeed(feed.key, { page, pageSize: PAGE_SIZE, signal });
      page += 1;
      if (result.stories.length || !result.hasMore) break;
    }
    return result;
  }

  /** Render the first page into the list slot (initial load and live refreshes). */
  function showFirstPage(result, { highlightNew = false } = {}) {
    const before = highlightNew
      ? new Set([...listSlot.querySelectorAll('.story[data-id]')].map((el) => Number(el.dataset.id)))
      : null;

    listSlot.setAttribute('aria-busy', 'false');
    if (!result.stories.length) {
      metaSlot.textContent = '';
      listSlot.innerHTML = String(emptyState({
        icon: feed.icon,
        title: 'Nothing here yet',
        text: 'This section has no stories right now. Check back shortly.',
      }));
      return;
    }

    metaSlot.textContent = `${plural(result.total, 'story', 'stories')} · ${updatedLabel(result.snapshotAt)}`;
    metaSlot.dataset.total = String(result.total);
    metaSlot.dataset.live = 'true'; // pulsing dot: this list updates itself
    metaSlot.dataset.snapshotAt = String(result.snapshotAt);
    listSlot.innerHTML = String(html`
      <ol class="story-list">${storyItems(result.stories, { lead: feed.lead, hideLabels, readIds, savedIds, progress: readingProgress })}</ol>
      ${result.hasMore ? loadMoreFooter('More stories') : ''}`);
    shown = result.stories.length;

    // Stories that just arrived get a brief highlight.
    if (before?.size) {
      listSlot.querySelectorAll('.story[data-id]').forEach((el) => {
        if (!before.has(Number(el.dataset.id))) el.classList.add('is-fresh');
      });
    }
  }

  let first;
  try {
    first = await fetchNext();
  } catch (err) {
    if (isAbortError(err) || signal.aborted) return;
    console.error(err);
    metaSlot.textContent = '';
    listSlot.setAttribute('aria-busy', 'false');
    listSlot.innerHTML = String(errorState(err, { title: 'Couldn’t load stories' }));
    railSlot.innerHTML = '';
    return; // js/pwa.js re-runs failed pages when the connection returns
  }
  if (signal.aborted) return;

  showFirstPage(first);

  // Keep "Updated 3m ago" honest while the page stays open.
  const clock = setInterval(() => {
    const at = Number(metaSlot.dataset.snapshotAt);
    if (at) metaSlot.textContent = `${plural(Number(metaSlot.dataset.total), 'story', 'stories')} · ${updatedLabel(at)}`;
  }, 30_000);
  signal.addEventListener('abort', () => clearInterval(clock), { once: true });

  bindLoadMore(listSlot, {
    signal,
    async load() {
      const pageBefore = page;
      try {
        const next = await fetchNext();
        if (signal.aborted) return false;
        listSlot.querySelector('.story-list')
          ?.insertAdjacentHTML('beforeend', String(html`${storyItems(next.stories, { startRank: shown + 1, hideLabels, readIds, savedIds, progress: readingProgress })}`));
        shown += next.stories.length;
        return next.hasMore;
      } catch (err) {
        page = pageBefore; // retry the same page
        throw err;
      }
    },
  });

  watchLiveScores(listSlot, { signal, hideLabels });

  /** Fetch a fresh ranking and swap it in without a page reload. */
  async function reloadFirstPage() {
    const result = await hn.getFeed(feed.key, { page: 0, pageSize: PAGE_SIZE, refresh: true, signal });
    if (signal.aborted) return;
    page = 1;
    const hadStories = Boolean(listSlot.querySelector('.story[data-id]'));
    showFirstPage(result, { highlightNew: hadStories });
    loadRail({ railSlot, listSlot, signal, inserts: showInserts });
  }

  // Swapping the list is only safe while the reader is near the top of page one.
  keepFresh({
    feedKey: feed.key,
    signal,
    isPristine: () => page <= 1 && window.scrollY < TOP_ZONE,
    refresh: reloadFirstPage,
  });

  // The rail waits for the feed so its requests never compete with the main list.
  // Awaited so the inline highlights are in place before main.js restores the
  // scroll position when the reader comes back to this page.
  await loadRail({ railSlot, listSlot, signal, inserts: showInserts });
}

/* ---- Staying current ---------------------------------------------------------- */

const TOP_ZONE = 160;            // px from the top where a list swap is unnoticeable
const MIN_REFRESH_GAP = 45_000;  // ms between automatic ranking refreshes
const STALE_AFTER_HIDDEN = 60_000;

/**
 * Keep a feed current with no reloads:
 *   - ranking changes stream in from Firebase
 *   - coming back online refreshes immediately
 *   - returning to the app after a while refreshes
 * If the reader is scrolled down or has loaded more pages, the refresh waits
 * until they're back at the top, so content never moves under their thumb.
 */
function keepFresh({ feedKey, signal, isPristine, refresh }) {
  let lastRun = Date.now();
  let pending = false;
  let running = false;
  let hiddenAt = 0;

  /** force: skip the rate limit. user: the reader asked (pull-to-refresh), so refresh even mid-list. */
  async function run({ force = false, user = false } = {}) {
    if (signal.aborted || running) return;
    if (!navigator.onLine || document.hidden) { pending = true; return; }
    if (!force && Date.now() - lastRun < MIN_REFRESH_GAP) { pending = true; return; }
    if (!user && !isPristine()) { pending = true; return; }

    running = true;
    pending = false;
    lastRun = Date.now();
    try {
      await refresh();
    } catch (err) {
      if (!isAbortError(err)) pending = true; // try again on the next trigger
    } finally {
      running = false;
    }
  }

  const stop = hn.watchFeed(feedKey, () => run(), { onError: () => {} });

  addEventListener('online', () => run({ force: true }), { signal });
  addEventListener('scroll', () => {
    if (pending && window.scrollY < TOP_ZONE) run();
  }, { passive: true, signal });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (pending || (hiddenAt && Date.now() - hiddenAt > STALE_AFTER_HIDDEN)) run({ force: true });
  }, { signal });
  // Pull-to-refresh (js/pwa.js) asks the current feed to refresh.
  document.addEventListener('feedline:refresh', (e) => {
    e.preventDefault();
    window.scrollTo({ top: 0 });
    e.detail.waitUntil(run({ force: true, user: true }));
  }, { signal });

  // Re-check periodically so pending refreshes land even if no event fires.
  const timer = setInterval(() => { if (pending) run(); }, MIN_REFRESH_GAP);

  signal.addEventListener('abort', () => { stop(); clearInterval(timer); }, { once: true });
}

/* ---- Live updates ----------------------------------------------------------- */

/**
 * Firebase's `updates` stream lists recently changed items. When any of them
 * are on screen, re-fetch those stories and re-render their cards in place so
 * points and comment counts stay current without reloading the list.
 */
function watchLiveScores(listSlot, { signal, hideLabels }) {
  let busy = false;

  const stop = hn.watchUpdates(async (value) => {
    if (busy || signal.aborted || document.hidden) return;
    const changed = (value?.items ?? []).filter((id) => listSlot.querySelector(`.story[data-id="${id}"]`));
    if (!changed.length) return;

    busy = true;
    try {
      const fresh = await hn.getStoriesByIds(changed, { force: true, signal });
      if (!signal.aborted) fresh.forEach((story) => patchCard(listSlot, story, hideLabels));
    } catch {
      // live updates are best-effort
    } finally {
      busy = false;
    }
  }, { onError: () => {} });

  signal.addEventListener('abort', stop, { once: true });
}

/** Re-render one card, keeping its rank, lead and saved/read state. */
function patchCard(root, story, hideLabel) {
  const el = root.querySelector(`.story[data-id="${story.id}"]`);
  if (!el) return;
  const rank = Number(el.querySelector('.story__rank')?.textContent) || undefined;
  el.outerHTML = String(storyCard(story, {
    rank,
    lead: el.classList.contains('story--lead'),
    read: readIds.has(story.id),
    saved: savedIds.has(story.id),
    progress: readingProgress.get(story.id) ?? 0,
    hideLabel,
  }));
}

/* ---- Rail ----------------------------------------------------------------- */

const RISING_WINDOW = 2 * 60 * 60; // seconds

/**
 * Most discussed: today's front page by comment count.
 * Rising: the best-scoring submissions on New from the last couple of hours.
 * Both reuse the feed snapshot/item caches, so on Top or New most items are already loaded.
 */
async function loadRail({ railSlot: slot, listSlot, signal, inserts }) {
  try {
    const [top, latest] = await Promise.all([
      hn.getFeed('top', { page: 0, pageSize: PAGE_SIZE, signal }),
      hn.getFeed('new', { page: 0, pageSize: PAGE_SIZE, signal }),
    ]);
    if (signal.aborted) return;

    const byScore = (a, b) => (b.score ?? 0) - (a.score ?? 0);
    const mostDiscussed = top.stories
      .filter((s) => s.type !== 'job' && s.commentCount > 0)
      .sort((a, b) => b.commentCount - a.commentCount)
      .slice(0, 5);

    const now = Date.now() / 1000;
    const candidates = latest.stories.filter((s) => s.type !== 'job');
    const recent = candidates.filter((s) => now - s.time < RISING_WINDOW);
    const rising = (recent.length ? recent : candidates).sort(byScore).slice(0, 4);

    if (!mostDiscussed.length && !rising.length) {
      slot.innerHTML = '';
      return;
    }
    slot.innerHTML = String(rail({ mostDiscussed, rising }));
    if (inserts) placeInserts(listSlot, { mostDiscussed, rising });
  } catch {
    if (!signal.aborted) slot.innerHTML = ''; // the rail is optional
  }
}

/* ---- Inline highlights (screens without the rail) ------------------------------- */

const DISCUSSED_AFTER = 5;   // stories before the "Most discussed" strip
const RISING_AFTER = 12;     // stories before the "Rising on New" panel

/** Weave the rail's modules into the list; CSS hides them where the rail shows. */
function placeInserts(listSlot, { mostDiscussed, rising }) {
  const list = listSlot.querySelector('.story-list');
  if (!list) return;
  list.querySelectorAll(':scope > .feed-insert').forEach((el) => el.remove());

  const stories = [...list.children];
  const after = (n, markup) => {
    const anchor = stories[n - 1];
    if (anchor && markup) anchor.insertAdjacentHTML('afterend', String(markup));
  };
  after(RISING_AFTER, risingPanel(rising));
  after(DISCUSSED_AFTER, discussedStrip(mostDiscussed));
}
