import { html } from '../utils/html.js';
import { compactNumber } from '../utils/format.js';
import { searchField } from '../components/shell.js';
import { chipGroup, selectChip } from '../components/filters.js';
import { storyListSkeleton } from '../components/story-list.js';
import { hitItems } from '../components/hit-list.js';
import { emptyState } from '../components/empty-state.js';
import { loadMoreFooter, bindLoadMore } from '../components/load-more.js';
import { hn } from '../services/hn.js';
import { readIds, savedIds, readingProgress } from '../services/library.js';
import { errorState, isAbortError, childController } from './shared.js';

const HITS_PER_PAGE = 20;
const DEBOUNCE_MS = 350;

const SORTS = [
  { value: 'relevance', label: 'Relevance' },
  { value: 'date', label: 'Newest' },
];
const TYPES = [
  { value: 'story', label: 'Stories' },
  { value: 'comment', label: 'Comments' },
  { value: 'ask', label: 'Ask HN' },
  { value: 'show', label: 'Show HN' },
  { value: 'job', label: 'Jobs' },
  { value: 'all', label: 'Everything' },
];
/** Values match hn.SEARCH_RANGES. */
const RANGES = [
  { value: 'all', label: 'All time' },
  { value: '24h', label: 'Past day' },
  { value: 'week', label: 'Past week' },
  { value: 'month', label: 'Past month' },
  { value: 'year', label: 'Past year' },
];

const DEFAULTS = { q: '', sort: 'relevance', type: 'story', range: 'all' };
const oneOf = (list, value, fallback) => (list.some((o) => o.value === value) ? value : fallback);

/**
 * #/search?q=…&sort=date&type=comment&range=week
 *
 * Results update in place as the reader types or changes a filter; the URL is
 * kept in sync with history.replaceState so it can be shared or reloaded
 * without re-rendering the page (and losing focus) on every keystroke.
 *
 * @param {HTMLElement} outlet
 * @param {{ query: URLSearchParams, signal: AbortSignal }} ctx
 */
export function render(outlet, { query, signal }) {
  const state = {
    q: query.get('q') ?? DEFAULTS.q,
    sort: oneOf(SORTS, query.get('sort'), DEFAULTS.sort),
    type: oneOf(TYPES, query.get('type'), DEFAULTS.type),
    range: oneOf(RANGES, query.get('range'), DEFAULTS.range),
  };
  setTitle(state.q);

  // Compact head: the search box is the page header; type chips on one
  // scrollable row; sort and date as dropdowns sharing a row with the count.
  outlet.innerHTML = String(html`
    <header class="search-head">
      <h1 class="visually-hidden">Search Hacker News</h1>
      ${searchField({ id: 'page-search', large: true, value: state.q, autofocus: !state.q })}
      <form class="search-filters search-filters--compact" data-slot="filters" aria-label="Search filters">
        ${chipGroup({ name: 'type', legend: 'Type', value: state.type, options: TYPES, hideLegend: true })}
        <div class="search-filters__row">
          ${selectChip({ name: 'sort', label: 'Sort by', value: state.sort, options: SORTS })}
          ${selectChip({ name: 'range', label: 'Date range', value: state.range, options: RANGES })}
          <p class="search-filters__meta" data-slot="meta" aria-live="polite"></p>
        </div>
      </form>
    </header>
    <div class="search-results" data-slot="results"></div>`);

  const input = /** @type {HTMLInputElement} */ (outlet.querySelector('#page-search'));
  const form = outlet.querySelector('.search-head > form.search-field');
  const filters = outlet.querySelector('[data-slot="filters"]');
  const resultsSlot = outlet.querySelector('[data-slot="results"]');
  const metaSlot = outlet.querySelector('[data-slot="meta"]');

  /** @type {AbortController|null} */
  let run = null;
  let timer = 0;

  async function search() {
    clearTimeout(timer);
    run?.abort();
    run = childController(signal);
    const runSignal = run.signal;

    syncUrl(state);
    setTitle(state.q);

    const queryText = state.q.trim();
    if (!queryText) {
      metaSlot.textContent = '';
      resultsSlot.innerHTML = String(emptyState({
        icon: 'search',
        title: 'Search every story and comment',
        text: 'Find discussions across the full Hacker News archive. Filter by type, sort by relevance or date, and narrow to a time range.',
      }));
      return;
    }

    metaSlot.textContent = 'Searching…';
    resultsSlot.setAttribute('aria-busy', 'true');
    resultsSlot.innerHTML = String(storyListSkeleton(8));

    const params = { query: queryText, sort: state.sort, type: state.type, range: state.range, hitsPerPage: HITS_PER_PAGE };
    let page = 0;

    try {
      const res = await hn.search({ ...params, page, signal: runSignal });
      if (runSignal.aborted) return;
      resultsSlot.setAttribute('aria-busy', 'false');

      if (!res.hits.length) {
        metaSlot.textContent = 'No results';
        resultsSlot.innerHTML = String(emptyState({
          icon: 'search',
          title: `No results for “${queryText}”`,
          text: 'Try different words, a wider date range, or another type.',
        }));
        return;
      }

      metaSlot.textContent = resultsLabel(res.nbHits, state);
      resultsSlot.innerHTML = String(html`
        <ol class="story-list story-list--plain">${hitItems(res.hits, { readIds, savedIds, progress: readingProgress })}</ol>
        ${res.hasMore ? loadMoreFooter('More results') : ''}`);

      const list = resultsSlot.querySelector('.story-list');
      bindLoadMore(resultsSlot, {
        signal: runSignal,
        async load() {
          const next = await hn.search({ ...params, page: page + 1, signal: runSignal });
          if (runSignal.aborted) return false;
          page += 1;
          list.insertAdjacentHTML('beforeend', String(html`${hitItems(next.hits, { readIds, savedIds, progress: readingProgress })}`));
          return next.hasMore;
        },
      });
    } catch (err) {
      if (isAbortError(err) || runSignal.aborted) return;
      console.error(err);
      metaSlot.textContent = '';
      resultsSlot.setAttribute('aria-busy', 'false');
      resultsSlot.innerHTML = String(errorState(err, { title: 'Search didn’t go through', action: 'retry-search' }));
    }
  }

  // Typing: debounce. Enter: search now (and keep the global handler from re-routing).
  input.addEventListener('input', () => {
    state.q = input.value;
    clearTimeout(timer);
    timer = setTimeout(search, DEBOUNCE_MS);
  }, { signal });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    e.stopPropagation();
    state.q = input.value;
    search();
  }, { signal });

  filters.addEventListener('change', (e) => {
    const el = /** @type {HTMLInputElement} */ (e.target);
    if (el.name in state) {
      state[el.name] = el.value;
      search();
    }
  }, { signal });
  filters.addEventListener('submit', (e) => e.preventDefault(), { signal });

  resultsSlot.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="retry-search"]')) search();
  }, { signal });

  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });

  search();
}

/** Short, because it shares a row with the dropdowns (the range is visible there). */
function resultsLabel(nbHits, { type }) {
  const noun = type === 'comment' ? 'comment' : type === 'all' ? 'result' : 'story';
  const nouns = noun === 'story' ? 'stories' : `${noun}s`;
  return `${compactNumber(nbHits)} ${nbHits === 1 ? noun : nouns}`;
}

function syncUrl(state) {
  const qs = new URLSearchParams();
  for (const key of Object.keys(DEFAULTS)) {
    const value = key === 'q' ? state.q.trim() : state[key];
    if (value && value !== DEFAULTS[key]) qs.set(key, value);
  }
  const hash = qs.toString() ? `#/search?${qs}` : '#/search';
  if (location.hash !== hash) history.replaceState(history.state, '', hash);
}

function setTitle(q) {
  document.title = q.trim() ? `“${q.trim()}” — Search — The FeedLine` : 'Search — The FeedLine';
}
