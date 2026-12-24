import { html } from '../utils/html.js';
import { plural } from '../utils/format.js';
import { pageHeader, pageHeaderMetaSkeleton } from '../components/page-header.js';
import { storyCard } from '../components/story-card.js';
import { storyListSkeleton } from '../components/story-list.js';
import { chipGroup } from '../components/filters.js';
import { emptyState } from '../components/empty-state.js';
import { loadMoreFooter, bindLoadMore } from '../components/load-more.js';
import { icon } from '../components/icons.js';
import { hn } from '../services/hn.js';
import { readIds, savedIds, readingProgress } from '../services/library.js';
import {
  TOPICS, getInterests, setInterests, hasInterests, activeTopics, rankForInterests, MAX_CUSTOM_KEYWORDS,
} from '../services/interests.js';
import { errorState, isAbortError, childController, updatedLabel } from './shared.js';

const PAGE_SIZE = 20;

/**
 * #/interests — "My Interests": pick topics (and your own keywords), then read
 * a feed of recent stories ranked by how well they match and how hot they are.
 * The selection lives on this device (services/interests.js).
 *
 * @param {HTMLElement} outlet
 * @param {{ signal: AbortSignal }} ctx
 */
export async function render(outlet, { signal }) {
  document.title = 'My Interests — The FeedLine';
  let interests = getInterests();
  /** @type {AbortController|null} */
  let run = null;

  outlet.addEventListener('click', onClick, { signal });
  outlet.addEventListener('change', onChange, { signal });
  outlet.addEventListener('submit', onSubmit, { signal });

  if (hasInterests(interests)) await showFeed();
  else showEditor({ firstTime: true });

  /* ---- Editor ----------------------------------------------------------------- */

  function showEditor({ firstTime = false } = {}) {
    run?.abort();
    outlet.innerHTML = String(html`
      ${pageHeader({
        kicker: 'For You',
        title: 'My Interests',
        meta: firstTime ? 'Choose what you’d like to follow' : 'Edit the topics in your feed',
        showDate: false,
      })}
      <form class="interests-editor" data-form="editor" novalidate>
        <p class="interests-editor__intro">
          Pick topics and add your own keywords. Your feed brings together this week’s stories that match —
          by headline, link and post text — ranked by how much they’re being discussed.
        </p>

        ${chipGroup({
          name: 'topic',
          legend: 'Topics',
          multiple: true,
          wrap: true,
          value: interests.topics,
          options: TOPICS.map((t) => ({ value: t.id, label: t.label })),
        })}

        <fieldset class="interests-custom">
          <legend class="chip-group__legend">Your keywords</legend>
          <div class="interests-custom__field">
            <label class="visually-hidden" for="interest-keyword">Add a keyword</label>
            <input class="interests-custom__input" id="interest-keyword" name="keyword" type="text"
                   maxlength="40" autocomplete="off" enterkeyhint="done" placeholder="e.g. Postgres, robotics, Figma">
            <button type="button" class="button" data-action="add-keyword">Add</button>
          </div>
          <ul class="interests-custom__list" data-slot="keywords">${keywordChips(interests.custom)}</ul>
        </fieldset>

        <div class="interests-editor__actions">
          <button type="submit" class="button button--primary" data-slot="done" ${hasInterests(interests) ? '' : 'disabled'}>
            Show my feed
          </button>
          <span class="interests-editor__count" data-slot="count" aria-live="polite">${selectionLabel(interests)}</span>
        </div>
      </form>`);
  }

  function refreshEditorState() {
    outlet.querySelector('[data-slot="keywords"]').innerHTML = String(keywordChips(interests.custom));
    outlet.querySelector('[data-slot="count"]').textContent = selectionLabel(interests);
    outlet.querySelector('[data-slot="done"]').disabled = !hasInterests(interests);
  }

  function addKeyword() {
    const input = outlet.querySelector('#interest-keyword');
    const value = input?.value.trim();
    if (!value) return;
    if (interests.custom.length >= MAX_CUSTOM_KEYWORDS) {
      input.setCustomValidity(`Up to ${MAX_CUSTOM_KEYWORDS} keywords`);
      input.reportValidity();
      return;
    }
    interests = setInterests({ ...interests, custom: [...interests.custom, value] });
    input.value = '';
    input.setCustomValidity('');
    refreshEditorState();
    input.focus();
  }

  /* ---- Feed ------------------------------------------------------------------- */

  async function showFeed() {
    run?.abort();
    run = childController(signal);
    const runSignal = run.signal;
    const topics = activeTopics(interests);

    outlet.innerHTML = String(html`
      ${pageHeader({ kicker: 'For You', title: 'My Interests', meta: pageHeaderMetaSkeleton() })}
      <div class="interests-bar">
        <form class="interests-bar__filter" data-form="focus" aria-label="Filter by topic">
          ${chipGroup({
            name: 'focus',
            legend: 'Show',
            hideLegend: true,
            value: 'all',
            options: [{ value: 'all', label: 'All' }, ...topics.map((t) => ({ value: t.id, label: t.label }))],
          })}
        </form>
        <button type="button" class="button button--quiet interests-bar__edit" data-action="edit-interests">
          ${icon('edit')}<span>Edit</span>
        </button>
      </div>
      <div data-slot="list" aria-busy="true">${storyListSkeleton(10)}</div>`);

    const metaSlot = outlet.querySelector('[data-slot="meta"]');
    const listSlot = outlet.querySelector('[data-slot="list"]');

    let pool;
    try {
      // Custom keywords first: topics also match popular stories, niche keywords rely on their search.
      const queries = [...activeTopics({ topics: [], custom: interests.custom }), ...topics].map((t) => t.query);
      pool = await hn.getInterestPool({ queries, signal: runSignal });
    } catch (err) {
      if (isAbortError(err) || runSignal.aborted) return;
      console.error(err);
      metaSlot.textContent = '';
      listSlot.setAttribute('aria-busy', 'false');
      listSlot.innerHTML = String(errorState(err, { title: 'Couldn’t build your feed' }));
      return;
    }
    if (runSignal.aborted) return;

    const ranked = rankForInterests(pool.stories, topics);
    metaSlot.textContent = `${plural(ranked.length, 'story', 'stories')} on ${plural(topics.length, 'topic')} · ${updatedLabel(pool.fetchedAt)}`;
    listSlot.setAttribute('aria-busy', 'false');

    let focusController = null;
    const showList = (focus) => {
      focusController?.abort();
      focusController = childController(runSignal);
      const entries = focus === 'all' ? ranked : ranked.filter((r) => r.topics.some((t) => t.id === focus));

      if (!entries.length) {
        listSlot.innerHTML = String(emptyState({
          icon: 'interests',
          title: 'Nothing matched this week',
          text: 'Try adding a few more topics or keywords — broader ones find more stories.',
          action: { label: 'Edit interests', action: 'edit-interests' },
        }));
        return;
      }

      let shown = 0;
      const nextItems = () => {
        const slice = entries.slice(shown, shown + PAGE_SIZE);
        shown += slice.length;
        return html`${slice.map(({ story, topics: matched }) => html`
          <li>${storyCard(story, {
            kicker: (focus === 'all' ? matched[0] : matched.find((t) => t.id === focus) ?? matched[0]).label,
            read: readIds.has(story.id),
            saved: savedIds.has(story.id),
            progress: readingProgress.get(story.id) ?? 0,
          })}</li>`)}`;
      };

      listSlot.innerHTML = String(html`
        <ol class="story-list story-list--plain">${nextItems()}</ol>
        ${shown < entries.length ? loadMoreFooter('More stories') : ''}`);

      bindLoadMore(listSlot, {
        signal: focusController.signal,
        skeletonRows: 0,
        async load() {
          listSlot.querySelector('.story-list').insertAdjacentHTML('beforeend', String(nextItems()));
          return shown < entries.length;
        },
      });
    };

    showList('all');
    outlet.querySelector('[data-form="focus"]').addEventListener('change', (e) => {
      showList(/** @type {HTMLInputElement} */ (e.target).value);
    }, { signal: runSignal });
  }

  /* ---- Events ----------------------------------------------------------------- */

  function onClick(e) {
    const target = /** @type {HTMLElement} */ (e.target);
    if (target.closest('[data-action="edit-interests"]')) {
      showEditor();
      window.scrollTo(0, 0);
      return;
    }
    if (target.closest('[data-action="add-keyword"]')) {
      addKeyword();
      return;
    }
    const remove = target.closest('[data-action="remove-keyword"]');
    if (remove) {
      interests = setInterests({ ...interests, custom: interests.custom.filter((k) => k !== remove.dataset.keyword) });
      refreshEditorState();
    }
  }

  function onChange(e) {
    const el = /** @type {HTMLInputElement} */ (e.target);
    if (el.name !== 'topic') return;
    const topics = el.checked ? [...interests.topics, el.value] : interests.topics.filter((id) => id !== el.value);
    interests = setInterests({ ...interests, topics });
    refreshEditorState();
  }

  function onSubmit(e) {
    const form = /** @type {HTMLFormElement} */ (e.target);
    e.preventDefault();
    if (form.dataset.form !== 'editor') return;
    // Enter in the keyword box adds the keyword rather than leaving the editor.
    if (document.activeElement?.id === 'interest-keyword' && document.activeElement.value.trim()) {
      addKeyword();
      return;
    }
    if (!hasInterests(interests)) return;
    window.scrollTo(0, 0);
    showFeed();
  }
}

function keywordChips(keywords) {
  return keywords.map((k) => html`
    <li class="keyword-chip">
      <span>${k}</span>
      <button type="button" class="keyword-chip__remove" data-action="remove-keyword" data-keyword="${k}" aria-label="Remove ${k}">
        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
      </button>
    </li>`);
}

function selectionLabel({ topics, custom }) {
  const n = topics.length + custom.length;
  return n ? `${n} selected` : 'Pick at least one';
}
