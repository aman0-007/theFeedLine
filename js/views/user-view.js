import { html } from '../utils/html.js';
import { sanitizeHtml } from '../utils/sanitize.js';
import { compactNumber } from '../utils/format.js';
import { pageHeader, pageHeaderMetaSkeleton } from '../components/page-header.js';
import { chipGroup } from '../components/filters.js';
import { storyListSkeleton } from '../components/story-list.js';
import { hitItems } from '../components/hit-list.js';
import { emptyState } from '../components/empty-state.js';
import { loadMoreFooter, bindLoadMore } from '../components/load-more.js';
import { hn } from '../services/hn.js';
import { readIds, savedIds, readingProgress } from '../services/library.js';
import { errorState, isAbortError, childController, backLink } from './shared.js';

const HITS_PER_PAGE = 20;
const TABS = [
  { value: 'story', label: 'Submissions' },
  { value: 'comment', label: 'Comments' },
];

/**
 * #/user/:id — profile from Firebase (karma, join date, about), activity from
 * Algolia (paginated, newest first).
 *
 * @param {HTMLElement} outlet
 * @param {{ params: { id: string }, query: URLSearchParams, signal: AbortSignal }} ctx
 */
export async function render(outlet, { params, query, signal }) {
  const username = params.id;
  let tab = TABS.some((t) => t.value === query.get('tab')) ? query.get('tab') : 'story';
  document.title = `${username} — The FeedLine`;

  outlet.innerHTML = String(html`
    ${backLink()}
    ${pageHeader({ kicker: 'Profile', title: username, meta: pageHeaderMetaSkeleton(), showDate: false })}
    <div data-slot="profile"></div>`);

  const metaSlot = outlet.querySelector('[data-slot="meta"]');
  const profileSlot = outlet.querySelector('[data-slot="profile"]');

  let user;
  try {
    user = await hn.getUser(username, { signal });
  } catch (err) {
    if (isAbortError(err) || signal.aborted) return;
    console.error(err);
    metaSlot.textContent = '';
    profileSlot.innerHTML = String(errorState(err, { title: 'Couldn’t load this profile' }));
    return;
  }
  if (signal.aborted) return;

  if (!user) {
    metaSlot.textContent = '';
    profileSlot.innerHTML = String(emptyState({
      icon: 'alert',
      title: 'No such user',
      text: `There’s no Hacker News account called “${username}”. Usernames are case-sensitive.`,
      action: { label: 'Back to the front page', href: '#/top' },
    }));
    return;
  }

  metaSlot.textContent = profileMeta(user);
  profileSlot.innerHTML = String(html`
    ${user.about ? html`<div class="profile__about prose">${sanitizeHtml(user.about)}</div>` : ''}
    <div class="profile__links">
      <a class="button button--quiet" href="https://news.ycombinator.com/user?id=${encodeURIComponent(user.id)}" target="_blank" rel="noopener noreferrer">View on HN</a>
    </div>
    <form class="search-filters profile__tabs" aria-label="Activity">
      ${chipGroup({ name: 'tab', legend: 'Show', value: tab, options: TABS })}
    </form>
    <div class="profile__activity" data-slot="activity" aria-live="polite"></div>`);

  const activitySlot = profileSlot.querySelector('[data-slot="activity"]');
  const tabsForm = profileSlot.querySelector('.profile__tabs');

  /** @type {AbortController|null} */
  let run = null;

  async function loadActivity() {
    run?.abort();
    run = childController(signal);
    const runSignal = run.signal;
    let page = 0;

    activitySlot.setAttribute('aria-busy', 'true');
    activitySlot.innerHTML = String(storyListSkeleton(6));

    try {
      const res = await hn.getUserSubmissions(user.id, { type: tab, page, hitsPerPage: HITS_PER_PAGE, signal: runSignal });
      if (runSignal.aborted) return;
      activitySlot.setAttribute('aria-busy', 'false');

      if (!res.hits.length) {
        activitySlot.innerHTML = String(emptyState({
          icon: tab === 'comment' ? 'comment' : 'top',
          title: tab === 'comment' ? 'No comments yet' : 'No submissions yet',
          text: `${user.id} hasn’t ${tab === 'comment' ? 'commented' : 'submitted a story'} — or it hasn’t been indexed yet.`,
        }));
        return;
      }

      activitySlot.innerHTML = String(html`
        <ol class="story-list story-list--plain">${hitItems(res.hits, { readIds, savedIds, progress: readingProgress })}</ol>
        ${res.hasMore ? loadMoreFooter(tab === 'comment' ? 'More comments' : 'More submissions') : ''}`);

      const list = activitySlot.querySelector('.story-list');
      bindLoadMore(activitySlot, {
        signal: runSignal,
        async load() {
          const next = await hn.getUserSubmissions(user.id, { type: tab, page: page + 1, hitsPerPage: HITS_PER_PAGE, signal: runSignal });
          if (runSignal.aborted) return false;
          page += 1;
          list.insertAdjacentHTML('beforeend', String(html`${hitItems(next.hits, { readIds, savedIds, progress: readingProgress })}`));
          return next.hasMore;
        },
      });
    } catch (err) {
      if (isAbortError(err) || runSignal.aborted) return;
      console.error(err);
      activitySlot.setAttribute('aria-busy', 'false');
      activitySlot.innerHTML = String(errorState(err, { title: 'Couldn’t load activity', action: 'retry-activity' }));
    }
  }

  tabsForm.addEventListener('change', (e) => {
    tab = /** @type {HTMLInputElement} */ (e.target).value;
    const hash = `#/user/${encodeURIComponent(user.id)}${tab === 'story' ? '' : `?tab=${tab}`}`;
    history.replaceState(history.state, '', hash);
    loadActivity();
  }, { signal });
  tabsForm.addEventListener('submit', (e) => e.preventDefault(), { signal });

  activitySlot.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="retry-activity"]')) loadActivity();
  }, { signal });

  loadActivity();
}

function profileMeta(user) {
  const parts = [`${compactNumber(user.karma)} karma`];
  if (user.created) {
    parts.push(`Joined ${new Date(user.created * 1000).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}`);
  }
  if (user.submittedCount) parts.push(`${compactNumber(user.submittedCount)} posts and comments`);
  return parts.join(' · ');
}
