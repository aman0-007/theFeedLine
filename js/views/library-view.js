import { html } from '../utils/html.js';
import { plural } from '../utils/format.js';
import { pageHeader } from '../components/page-header.js';
import { storyCard } from '../components/story-card.js';
import { emptyState } from '../components/empty-state.js';
import { hn } from '../services/hn.js';
import { getSaved, getHistory, clearHistory, updateSnapshots, savedIds, readIds, readingProgress } from '../services/library.js';

/**
 * Saved and History: the reader's own lists, stored on this device.
 * Rows render instantly from stored snapshots (works offline), then refresh
 * points and comment counts from Firebase when online.
 */

/* ---- Saved ------------------------------------------------------------------ */

export const saved = {
  render(outlet, { signal }) {
    document.title = 'Saved — The FeedLine';
    const entries = getSaved();

    outlet.innerHTML = String(html`
      ${pageHeader({
        kicker: 'Library',
        title: 'Saved',
        meta: entries.length ? `${plural(entries.length, 'story', 'stories')} · kept on this device` : '',
        showDate: false,
      })}
      <div data-slot="list"></div>`);

    const listSlot = outlet.querySelector('[data-slot="list"]');

    if (!entries.length) {
      listSlot.innerHTML = String(emptyState({
        icon: 'bookmark',
        title: 'No saved stories yet',
        text: 'Tap the bookmark on any story to keep it here. Saved stories stay on this device and open offline.',
        action: { label: 'Browse the front page', href: '#/top' },
      }));
      return;
    }

    listSlot.innerHTML = String(html`<ol class="story-list story-list--plain">${entries.map((e) => row(e))}</ol>`);
    refreshRows(listSlot, entries, signal);
  },
};

/* ---- History ---------------------------------------------------------------- */

export const history = {
  render(outlet, { signal }) {
    document.title = 'History — The FeedLine';
    const entries = getHistory();

    outlet.innerHTML = String(html`
      ${pageHeader({
        kicker: 'Library',
        title: 'History',
        meta: entries.length ? `${plural(entries.length, 'story', 'stories')} read on this device` : '',
        showDate: false,
      })}
      ${entries.length
        ? html`<div class="library-actions">
            <button type="button" class="button button--quiet" data-action="clear-history">Clear history</button>
          </div>`
        : ''}
      <div data-slot="list"></div>`);

    const listSlot = outlet.querySelector('[data-slot="list"]');

    if (!entries.length) {
      listSlot.innerHTML = String(emptyHistory());
      return;
    }

    listSlot.innerHTML = String(html`${groupByDay(entries).map(({ label, items }) => html`
      <section class="history-day" aria-label="${label}">
        <h2 class="history-day__title">${label}</h2>
        <ol class="story-list story-list--plain">${items.map((e) => row(e, { saved: savedIds.has(e.id) }))}</ol>
      </section>`)}`);
    refreshRows(listSlot, entries, signal);

    // Two-step confirm: first tap arms, second tap (within 4 s) clears.
    let armed = 0;
    outlet.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="clear-history"]');
      if (!btn) return;
      if (!armed) {
        btn.textContent = 'Tap again to clear';
        btn.classList.add('is-armed');
        armed = setTimeout(() => {
          armed = 0;
          btn.textContent = 'Clear history';
          btn.classList.remove('is-armed');
        }, 4000);
        return;
      }
      clearTimeout(armed);
      clearHistory();
      outlet.querySelector('.library-actions')?.remove();
      outlet.querySelector('[data-slot="meta"]').textContent = '';
      listSlot.innerHTML = String(emptyHistory());
    }, { signal });
  },
};

function emptyHistory() {
  return emptyState({
    icon: 'history',
    title: 'Nothing read yet',
    text: 'Stories you open will appear here, so you can find your way back to them.',
    action: { label: 'Browse the front page', href: '#/top' },
  });
}

/* ---- Shared ------------------------------------------------------------------- */

/** One row from a stored entry; a placeholder title if no snapshot exists yet. */
function row(entry, { saved = savedIds.has(entry.id) } = {}) {
  const story = entry.story ?? { id: entry.id, title: `Story ${entry.id}`, time: Math.floor(entry.at / 1000), commentCount: 0, type: 'story' };
  return html`<li data-row="${entry.id}">${storyCard(story, cardState(entry.id, saved))}</li>`;
}

/** Read/progress state shown on library rows. */
function cardState(id, saved) {
  return { saved, read: readIds.has(id), progress: readingProgress.get(id) ?? 0 };
}

/** Refresh rows with live data; keep the stored snapshot if a story can't be fetched. */
async function refreshRows(root, entries, signal) {
  if (!navigator.onLine) return;
  try {
    const fresh = await hn.getStoriesByIds(entries.map((e) => e.id), { signal });
    if (signal.aborted) return;
    updateSnapshots(fresh);
    for (const story of fresh) {
      root.querySelectorAll(`[data-row="${story.id}"]`).forEach((li) => {
        li.innerHTML = String(storyCard(story, cardState(story.id, savedIds.has(story.id))));
      });
    }
  } catch {
    // stored snapshots are good enough
  }
}

/** Group entries (newest first) under "Today", "Yesterday", or a date. */
function groupByDay(entries) {
  const groups = [];
  const today = startOfDay(new Date());
  const DAY = 86_400_000;
  for (const entry of entries) {
    const day = startOfDay(new Date(entry.at));
    const diff = Math.round((today - day) / DAY);
    const label = diff === 0 ? 'Today'
      : diff === 1 ? 'Yesterday'
      : new Date(day).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(diff > 300 ? { year: 'numeric' } : {}) });
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(entry);
    else groups.push({ label, items: [entry] });
  }
  return groups;
}

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
