/**
 * The one data module views import. It decides which API serves what, merges
 * their strengths and returns normalized models (see normalize.js).
 *
 *   Feeds, story meta, users, live updates  → Firebase (authoritative, fresh)
 *   Comment trees, search, submissions      → Algolia  (one request instead of hundreds)
 *
 * Every function accepts { signal } for cancellation.
 */
import { firebase as defaultFirebase, STORY_LISTS } from './firebase.js';
import { algolia as defaultAlgolia } from './algolia.js';
import {
  storyFromFirebase, commentFromFirebase, threadFromAlgolia, hitFromAlgolia,
  userFromFirebase, userFromAlgolia, isVisibleStory, pruneComments,
} from './normalize.js';

const DAY = 86_400;
const STORY_TREE_TYPES = new Set(['story', 'job', 'poll']);
const MAX_PARENT_HOPS = 100;
/**
 * How long a story page waits for both APIs before going ahead with one. Longer
 * than NETWORK_TIMEOUT in sw.js, so a cached thread still gets used.
 */
const SLOW_API_WAIT = 5_000;
/**
 * Searches per personal-feed load (Algolia allows 10k requests/hour; stay polite).
 * Room for every custom keyword (up to 12) plus 10 topics.
 */
const MAX_INTEREST_QUERIES = 22;

/** Time windows for search, in seconds. */
export const SEARCH_RANGES = { all: 0, '24h': DAY, week: 7 * DAY, month: 30 * DAY, year: 365 * DAY };

/**
 * @param {{ firebase?: ReturnType<typeof import('./firebase.js').createFirebaseClient>,
 *           algolia?: ReturnType<typeof import('./algolia.js').createAlgoliaClient>,
 *           snapshotTtl?: number, slowApiWait?: number, now?: () => number }} [deps]
 */
export function createHnService({
  firebase = defaultFirebase,
  algolia = defaultAlgolia,
  snapshotTtl = 5 * 60_000,
  slowApiWait = SLOW_API_WAIT,
  now = Date.now,
} = {}) {
  /**
   * Feed snapshots: the ID list is captured on page 0 and reused for later
   * pages, so rankings shifting between requests can't duplicate or skip
   * stories while the reader scrolls.
   * @type {Map<string, { ids: number[], takenAt: number }>}
   */
  const snapshots = new Map();

  async function snapshotFor(feed, { page, refresh, signal }) {
    const existing = snapshots.get(feed);
    const fresh = existing && now() - existing.takenAt < snapshotTtl;
    if (existing && !refresh && (page > 0 || fresh)) return existing;
    const ids = await firebase.getStoryIds(feed, { signal, force: refresh });
    const snap = { ids, takenAt: now() };
    snapshots.set(feed, snap);
    return snap;
  }

  /**
   * One page of a ranked feed.
   * @param {'top'|'new'|'best'|'ask'|'show'|'jobs'} feed
   * @param {{ page?: number, pageSize?: number, refresh?: boolean, signal?: AbortSignal }} [opts]
   *   refresh: take a new snapshot (pull-to-refresh)
   * @returns {Promise<{ stories: import('./normalize.js').Story[], page: number, pageSize: number,
   *                     total: number, hasMore: boolean, missing: number, snapshotAt: number }>}
   *   `missing` counts IDs skipped because they were deleted, dead or unavailable.
   */
  async function getFeed(feed, { page = 0, pageSize = 30, refresh = false, signal } = {}) {
    if (!STORY_LISTS[feed]) throw new TypeError(`Unknown feed "${feed}"`);
    const snap = await snapshotFor(feed, { page, refresh, signal });
    const start = page * pageSize;
    const ids = snap.ids.slice(start, start + pageSize);
    const raw = await firebase.getItems(ids, { signal, force: refresh });

    const stories = [];
    raw.forEach((item, i) => {
      const story = storyFromFirebase(item);
      if (isVisibleStory(story)) stories.push({ ...story, rank: start + i + 1 });
    });

    return {
      stories,
      page,
      pageSize,
      total: snap.ids.length,
      hasMore: start + pageSize < snap.ids.length,
      missing: ids.length - stories.length,
      snapshotAt: snap.takenAt,
    };
  }

  /**
   * A story (or any item) with its comment thread.
   *
   * Fetches Firebase (fresh score/count + ranked top-level order) and Algolia
   * (whole tree in one request) in parallel. If Algolia doesn't have the item
   * yet (common for posts under a few minutes old) or is slow, falls back to Firebase
   * top-level comments; their replies load on demand via getComments().
   *
   * @param {number} id
   * @returns {Promise<{ story: import('./normalize.js').Story,
   *                     comments: import('./normalize.js').Comment[],
   *                     commentsFailed?: boolean,
   *                     source: 'algolia'|'firebase' } | null>}
   *   `commentsFailed`: the story loaded but its comments couldn't be fetched.
   */
  async function getStory(id, { signal } = {}) {
    /** @type {PromiseSettledResult<any>|null} null while the request is still running */
    let fbResult = null;
    let alResult = null;
    const settle = (promise, store) => promise.then(
      (value) => store({ status: 'fulfilled', value }),
      (reason) => store({ status: 'rejected', reason }),
    );
    const fbDone = settle(firebase.getItem(id, { signal }), (r) => { fbResult = r; });
    const alDone = settle(algolia.getItem(id, { signal }), (r) => { alResult = r; });
    const bothDone = Promise.all([fbDone, alDone]);
    // Algolia serves comments from the same endpoint; only story-like trees are threads.
    const getThread = () => {
      const tree = alResult?.value;
      return tree && STORY_TREE_TYPES.has(tree.type) ? threadFromAlgolia(tree) : null;
    };
    const usable = () => Boolean(storyFromFirebase(fbResult?.value) || getThread());

    // Prefer having both, but don't let one slow API hold the page hostage.
    let timer = 0;
    await Promise.race([bothDone, new Promise((resolve) => { timer = setTimeout(resolve, slowApiWait); })]);
    clearTimeout(timer);
    if (!usable()) await Promise.race([fbDone, alDone]);
    if (!usable()) await bothDone;
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const fbItem = fbResult?.value ?? null;
    const thread = getThread();

    // Both failed outright → surface the error rather than "not found".
    if (fbResult?.status === 'rejected' && alResult?.status === 'rejected') throw fbResult.reason;

    const fbStory = storyFromFirebase(fbItem);

    if (!fbStory && !thread) {
      // Missing, or not a story (e.g. a comment id) — let the caller decide.
      if (fbResult?.status === 'rejected') throw fbResult.reason;
      return null;
    }

    if (thread) return withThread(fbStory, thread);

    // Algolia unavailable / slow / not indexed: first level from Firebase. If
    // Algolia is still running, its full thread is used should it arrive first.
    const sources = [getComments(fbStory.kids, { signal }).then((comments) => ({ story: fbStory, comments, source: 'firebase' }))];
    if (!alResult) {
      sources.push(new Promise((resolve) => {
        alDone.then(() => {
          const late = getThread();
          if (late) resolve(withThread(fbStory, late));
        });
      }));
    }
    try {
      return await Promise.race(sources);
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') throw err;
      // The story itself loaded; don't lose it because its comments didn't.
      return { story: fbStory, comments: [], commentsFailed: true, source: 'firebase' };
    }
  }

  /**
   * Comments by ID from Firebase (one level; each has `kids` for its replies).
   * Use to lazily expand threads that came from the Firebase fallback.
   * Deleted/dead comments without replies are dropped.
   * @param {number[]} ids
   */
  async function getComments(ids = [], { signal } = {}) {
    if (!ids.length) return [];
    const raw = await firebase.getItems(ids, { signal });
    return pruneComments(raw.map(commentFromFirebase));
  }

  /**
   * Full-text search.
   * @param {{ query?: string, sort?: 'relevance'|'date', type?: 'all'|'story'|'comment'|'ask'|'show'|'job'|'poll',
   *           range?: keyof typeof SEARCH_RANGES, page?: number, hitsPerPage?: number,
   *           author?: string, minPoints?: number, signal?: AbortSignal }} params
   */
  async function search({
    query = '', sort = 'relevance', type = 'story', range = 'all',
    page = 0, hitsPerPage = 20, author, minPoints, signal,
  } = {}) {
    const typeTag = { all: ['story', 'comment', 'poll'], story: 'story', comment: 'comment', ask: 'ask_hn', show: 'show_hn', poll: 'poll', job: 'job' }[type];
    if (!typeTag) throw new TypeError(`Unknown search type "${type}"`);

    const tags = [typeTag];
    if (author) tags.push(`author_${author}`);

    const numericFilters = {};
    const span = SEARCH_RANGES[range];
    if (span) numericFilters.created_at_i = ['>', Math.floor(now() / 1000) - span];
    if (minPoints) numericFilters.points = ['>=', minPoints];

    const params = { query: query.trim(), tags, numericFilters, page, hitsPerPage };
    const res = await (sort === 'date' ? algolia.searchByDate : algolia.search)(params, { signal });
    return searchResult(res, params);
  }

  /**
   * Most popular stories posted on a calendar day (UTC) — the "daily edition".
   * @param {string|Date} date  'YYYY-MM-DD' or Date
   */
  async function getTopStoriesForDate(date, { page = 0, hitsPerPage = 30, signal } = {}) {
    const day = typeof date === 'string' ? new Date(`${date}T00:00:00Z`) : date;
    if (Number.isNaN(day.getTime())) throw new TypeError(`Invalid date "${date}"`);
    const start = Math.floor(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()) / 1000);
    const params = {
      tags: ['story'],
      numericFilters: { created_at_i: [['>=', start], ['<', start + DAY]] },
      page, hitsPerPage,
    };
    return searchResult(await algolia.search(params, { signal }), params);
  }

  /** The current front page as indexed by Algolia (tag `front_page`). */
  async function getFrontPage({ signal } = {}) {
    const params = { tags: ['front_page'], hitsPerPage: 50 };
    return searchResult(await algolia.search(params, { signal }), params);
  }

  /**
   * User profile. Firebase is authoritative (has `created`, clean null for
   * unknown users); Algolia is used only if Firebase is unreachable.
   * @returns {Promise<import('./normalize.js').User|null>}
   */
  async function getUser(username, { signal } = {}) {
    try {
      return userFromFirebase(await firebase.getUser(username, { signal }));
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      try {
        return userFromAlgolia(await algolia.getUser(username, { signal }));
      } catch {
        throw err; // report the Firebase failure, it's the meaningful one
      }
    }
  }

  /**
   * A user's submissions, newest first, paginated via Algolia (Firebase's
   * `submitted` is an unpaginated, mixed list of every item ever posted).
   * @param {string} username
   * @param {{ type?: 'story'|'comment'|'all', page?: number, hitsPerPage?: number, signal?: AbortSignal }} [opts]
   */
  async function getUserSubmissions(username, { type = 'story', page = 0, hitsPerPage = 30, signal } = {}) {
    const typeTag = { story: 'story', comment: 'comment', all: ['story', 'comment', 'poll'] }[type];
    const params = { tags: [typeTag, `author_${username}`], page, hitsPerPage };
    return searchResult(await algolia.searchByDate(params, { signal }), params);
  }

  /**
   * Fresh copies of specific stories, in the given order, hidden ones dropped.
   * Used to patch on-screen scores and comment counts from live updates.
   * @param {number[]} ids
   * @param {{ force?: boolean, signal?: AbortSignal }} [opts]
   */
  async function getStoriesByIds(ids = [], { force = false, signal } = {}) {
    if (!ids.length) return [];
    const raw = await firebase.getItems(ids, { signal, force });
    return raw.map(storyFromFirebase).filter(isVisibleStory);
  }

  /**
   * Poll options (Firebase `pollopt` items) in poll order.
   * @param {(number|{ id: number })[]} options  IDs, or Algolia option objects
   * @returns {Promise<{ id: number, text: string, score: number }[]>}
   */
  async function getPollOptions(options = [], { signal } = {}) {
    const ids = options.map((o) => (typeof o === 'object' && o ? o.id : o)).filter(Number.isInteger);
    if (!ids.length) return [];
    const raw = await firebase.getItems(ids, { signal });
    return raw
      .filter((o) => o && o.type === 'pollopt' && !o.deleted && !o.dead)
      .map((o) => ({ id: o.id, text: o.text ?? '', score: o.score ?? 0 }));
  }

  /**
   * The story a comment belongs to, so comment permalinks can open in context.
   * Algolia answers in one request; otherwise walk Firebase `parent` links.
   * @param {number} id
   * @returns {Promise<number|null>} story id, or null if `id` is not a comment
   */
  async function getStoryIdForComment(id, { signal } = {}) {
    try {
      const tree = await algolia.getItem(id, { signal });
      if (tree?.type === 'comment' && Number.isInteger(tree.story_id)) return tree.story_id;
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
    }
    let item = await firebase.getItem(id, { signal });
    if (item?.type !== 'comment') return null;
    for (let hops = 0; item?.type === 'comment' && hops < MAX_PARENT_HOPS; hops += 1) {
      item = await firebase.getItem(item.parent, { signal });
    }
    return item && STORY_TREE_TYPES.has(item.type) ? item.id : null;
  }

  /**
   * Candidate stories for the personal "My Interests" feed, merged from:
   *   - the live front page (Firebase top stories, first 60 — usually cached)
   *   - the most popular stories of the last few days (Algolia, one request)
   *   - a targeted Algolia search per topic query (recent stories only)
   * Duplicates are merged, preferring Firebase's fresher points/comment counts.
   * Fails only if every source fails. `queries` past the limit are dropped, so
   * put the most important first.
   *
   * @param {{ queries?: string[], days?: number, signal?: AbortSignal }} [opts]
   * @returns {Promise<{ stories: import('./normalize.js').Story[], fetchedAt: number }>}
   */
  async function getInterestPool({ queries = [], days = 4, signal } = {}) {
    const since = Math.floor(now() / 1000) - days * DAY;
    const recent = { created_at_i: ['>', since] };
    const asStories = (res) => res.hits.filter((h) => h.kind === 'story').map((h) => h.story);

    const sources = [
      getFeed('top', { page: 0, pageSize: 30, signal }).then((r) => r.stories),
      getFeed('top', { page: 1, pageSize: 30, signal }).then((r) => r.stories),
      algolia.search({ tags: ['story'], numericFilters: { ...recent, points: ['>', 8] }, hitsPerPage: 300 }, { signal })
        .then((res) => asStories(searchResult(res, {}))),
      ...[...new Set(queries)].slice(0, MAX_INTEREST_QUERIES).map((query) =>
        algolia.search({ query, tags: ['story'], numericFilters: recent, hitsPerPage: 40 }, { signal })
          .then((res) => asStories(searchResult(res, { query })))),
    ];

    const settled = await Promise.allSettled(sources);
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const failures = settled.filter((r) => r.status === 'rejected');
    if (failures.length === settled.length) throw failures[0].reason;

    /** @type {Map<number, import('./normalize.js').Story>} */
    const byId = new Map();
    for (const result of settled) {
      if (result.status !== 'fulfilled') continue;
      for (const story of result.value) {
        const existing = byId.get(story.id);
        if (!existing || (story.source === 'firebase' && existing.source !== 'firebase')) {
          byId.set(story.id, existing ? { ...existing, ...story, excerpt: story.excerpt ?? existing.excerpt } : story);
        }
      }
    }
    return { stories: [...byId.values()].filter(isVisibleStory), fetchedAt: now() };
  }

  /** Changed item IDs and profiles since the last poll. */
  const getUpdates = (opts) => firebase.getUpdates(opts);
  const getMaxItem = (opts) => firebase.getMaxItem(opts);

  /** Live updates stream. @returns {() => void} unsubscribe */
  const watchUpdates = (onUpdate, opts) => firebase.subscribe('updates', onUpdate, opts);

  /**
   * Live ranking changes for a feed (Firebase stream of the ID list). The
   * callback fires after each change with the current IDs; the initial value
   * the stream sends on connect is skipped. @returns {() => void} unsubscribe
   */
  function watchFeed(feed, onChange, opts) {
    const endpoint = STORY_LISTS[feed];
    if (!endpoint) throw new TypeError(`Unknown feed "${feed}"`);
    let initial = true;
    return firebase.subscribe(endpoint, (value) => {
      if (initial) { initial = false; return; }
      const ids = Array.isArray(value) ? value : Object.values(value ?? {});
      onChange(ids.filter(Number.isInteger));
    }, opts);
  }

  /** Forget a feed's snapshot so the next page-0 load re-ranks. */
  const resetFeed = (feed) => snapshots.delete(feed);

  return {
    getFeed, getStory, getComments, search, getTopStoriesForDate, getFrontPage,
    getUser, getUserSubmissions, getUpdates, getMaxItem, watchUpdates, resetFeed,
    getStoriesByIds, getPollOptions, getStoryIdForComment, watchFeed, getInterestPool,
  };
}

/* ---- helpers ------------------------------------------------------------ */

/** Algolia's thread with Firebase's fresher story fields and comment ranking, if available. */
function withThread(fbStory, thread) {
  const story = fbStory
    ? { ...thread.story, ...pick(fbStory, ['score', 'commentCount', 'title', 'url', 'html', 'excerpt', 'deleted', 'dead', 'kids']), source: 'firebase' }
    : thread.story;
  return { story, comments: orderByKids(thread.comments, fbStory?.kids), source: 'algolia' };
}

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

/**
 * Put top-level comments in HN's ranked order (Firebase `kids`); anything
 * Firebase doesn't list (newer than its snapshot) goes last, newest first.
 */
function orderByKids(comments, kids) {
  if (!kids?.length) return comments;
  const rank = new Map(kids.map((id, i) => [id, i]));
  return [...comments].sort((a, b) => {
    const ra = rank.get(a.id) ?? Infinity;
    const rb = rank.get(b.id) ?? Infinity;
    return ra === rb ? b.time - a.time : ra - rb;
  });
}

function searchResult(res, params) {
  const hitsPerPage = res.hitsPerPage ?? params.hitsPerPage ?? 20;
  const page = res.page ?? params.page ?? 0;
  const reachable = Math.min(res.nbHits ?? 0, 1000); // Algolia never pages past 1,000 hits
  return {
    hits: (res.hits ?? []).map(hitFromAlgolia),
    page,
    hitsPerPage,
    nbHits: res.nbHits ?? 0,
    nbPages: res.nbPages ?? 0,
    hasMore: (page + 1) * hitsPerPage < reachable,
    query: params.query ?? '',
  };
}

/** Shared default service. */
export const hn = createHnService();
