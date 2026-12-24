import { FEEDS, DEFAULT_FEED } from './config.js';
import { initTheme, setThemePreference } from './theme.js';
import { createRouter } from './router.js';
import { initPwa } from './pwa.js';
import { sidebar, topbar, bottomNav } from './components/shell.js';
import { themeSwitch, themeMenuButton } from './components/theme-switch.js';
import * as feedView from './views/feed-view.js';
import * as itemView from './views/item-view.js';
import * as userView from './views/user-view.js';
import * as searchView from './views/search-view.js';
import * as placeholders from './views/placeholder-views.js';
import * as library from './views/library-view.js';
import * as interestsView from './views/interests-view.js';
import { setSaved, recordVisit, markCompleted, updateSnapshots } from './services/library.js';
import { hn } from './services/hn.js';

initTheme();

const $ = (sel) => document.querySelector(sel);
const sidebarEl = $('#sidebar');
const topbarEl = $('#topbar');
const bottomNavEl = $('#bottom-nav');
const outlet = $('#view');
const main = $('#main');

/* ---- Shell -------------------------------------------------------------- */

sidebarEl.innerHTML = String(sidebar());
topbarEl.innerHTML = String(topbar());
bottomNavEl.innerHTML = String(bottomNav());
setDetailMode(false);

const FEED_KEYS = new Set(FEEDS.map((f) => f.key));

/** Story and profile pages are "detail" screens: back button, no bottom bar. */
function setDetailMode(detail) {
  document.documentElement.dataset.detail = String(detail);
  topbarEl.dataset.back = detail ? 'visible' : 'hidden';
}

function setActiveNav(key) {
  document.querySelectorAll('[data-nav]').forEach((el) => {
    const nav = el.dataset.nav;
    const active = nav === key || (nav === 'feeds' && FEED_KEYS.has(key));
    if (active) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  topbarEl.dataset.tabs = FEED_KEYS.has(key) ? 'visible' : 'hidden';
  // keep the active tab in view on small screens
  topbarEl.querySelector('.section-tab[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function refreshThemeControls() {
  document.querySelectorAll('.theme-switch').forEach((sw) => { sw.outerHTML = String(themeSwitch()); });
  const btn = topbarEl.querySelector('[data-action="theme-menu"]');
  if (btn) btn.outerHTML = String(themeMenuButton({ expanded: btn.getAttribute('aria-expanded') === 'true' }));
}

/* ---- Theme menu (mobile top bar) ----------------------------------------- */

function setThemeMenu(open) {
  const panel = topbarEl.querySelector('.theme-menu__panel');
  const btn = topbarEl.querySelector('[data-action="theme-menu"]');
  if (!panel || !btn) return;
  panel.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  if (open) panel.querySelector('[aria-checked="true"]')?.focus();
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && topbarEl.querySelector('.theme-menu__panel:not([hidden])')) {
    setThemeMenu(false);
    topbarEl.querySelector('[data-action="theme-menu"]')?.focus();
  }
});

/* ---- Library: saving and reading history -------------------------------- */

/** Fill in a stored snapshot from the (usually already cached) item. */
function rememberStory(id) {
  hn.getStoriesByIds([id]).then(updateSnapshots).catch(() => {});
}

document.addEventListener('themechange', refreshThemeControls);

/** Fetch a saved story's whole thread so the service worker keeps it for offline reading. */
function keepForOffline(id) {
  hn.getStory(id).catch(() => {});
}

/* ---- Global event delegation -------------------------------------------- */

document.addEventListener('click', (e) => {
  const target = /** @type {HTMLElement} */ (e.target);

  // Hash links are routes, so the skip link moves focus itself.
  if (target.closest('.skip-link')) {
    e.preventDefault();
    main.focus();
    return;
  }

  const themeOption = target.closest('[data-theme-value]');
  if (themeOption) {
    setThemePreference(themeOption.dataset.themeValue);
    if (themeOption.closest('.theme-menu__panel')) setTimeout(() => setThemeMenu(false), 180);
    return;
  }

  if (target.closest('[data-action="theme-menu"]')) {
    setThemeMenu(topbarEl.querySelector('.theme-menu__panel')?.hidden ?? false);
    return;
  }
  if (!target.closest('.theme-menu__panel')) setThemeMenu(false);

  // Bookmark toggle — stored on this device (services/library.js).
  const save = target.closest('[data-action="toggle-save"]');
  if (save) {
    const id = Number(save.closest('[data-id]')?.dataset.id);
    const pressed = save.getAttribute('aria-pressed') !== 'true';
    document.querySelectorAll(`[data-id="${id}"] [data-action="toggle-save"]`).forEach((btn) => {
      btn.setAttribute('aria-pressed', String(pressed));
      btn.setAttribute('aria-label', pressed ? 'Remove from saved' : 'Save story');
    });
    setSaved(id, pressed);
    if (pressed) {
      rememberStory(id);
      keepForOffline(id);
    }
    return;
  }

  // Opening a story records it in History. Opening the linked article (an
  // external page whose reading can't be tracked) also counts as reading it.
  const opened = target.closest('a.story__title, a.rail-list__title, a.highlight-card__link, a[data-action="open-article"]');
  if (opened) {
    const id = Number(opened.closest('[data-id]')?.dataset.id);
    if (Number.isInteger(id) && id > 0) {
      recordVisit(id);
      if (opened.target === '_blank') {
        markCompleted(id);
        opened.closest('.story')?.classList.add('is-read');
      }
      rememberStory(id);
    }
  }

  if (target.closest('[data-action="back"]')) {
    goBack();
    return;
  }

  if (target.closest('[data-action="retry"]')) {
    router.refresh();
  }
});

document.addEventListener('submit', (e) => {
  const form = /** @type {HTMLFormElement} */ (e.target);
  if (form.dataset.action !== 'search') return;
  e.preventDefault();
  const q = new FormData(form).get('q')?.toString().trim() ?? '';
  const hash = q ? `#/search?q=${encodeURIComponent(q)}` : '#/search';
  // Same hash → no hashchange event; re-run the route so the search still happens.
  if (location.hash === hash) router.refresh();
  else location.hash = hash;
});

// "/" focuses search (desktop), unless already typing somewhere.
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
  const el = document.activeElement;
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
  const input = /** @type {HTMLInputElement|null} */ (document.querySelector('#page-search') || document.querySelector('#sidebar-search'));
  if (input && input.offsetParent !== null) {
    e.preventDefault();
    input.focus();
  }
});

/* ---- Routing ------------------------------------------------------------ */

let controller = null;
let firstRender = true;

/*
 * In-app history. Each history entry gets an index in history.state so the
 * back button knows whether there's an in-app page to return to (otherwise it
 * goes to the front page instead of leaving the app), and so returning to a
 * page restores its scroll position.
 */
history.scrollRestoration = 'manual';
let entryIndex = 0;
/** @type {Map<number, number>} scrollY per history entry */
const scrollPositions = new Map();

/** @returns {boolean} true when returning to an entry seen before (back/forward/refresh) */
function enterHistoryEntry() {
  const state = history.state;
  if (state && Number.isInteger(state.feedlineIndex)) {
    entryIndex = state.feedlineIndex;
    return true;
  }
  entryIndex = firstRender ? 0 : entryIndex + 1;
  history.replaceState({ ...(state ?? {}), feedlineIndex: entryIndex }, '');
  return false;
}

function goBack() {
  if (entryIndex > 0) history.back();
  else location.replace(`#/${DEFAULT_FEED}`);
}

function show(navKey, view, match, { detail = false } = {}) {
  if (!firstRender) scrollPositions.set(entryIndex, window.scrollY);
  const revisit = enterHistoryEntry();

  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  setActiveNav(navKey);
  setDetailMode(detail);
  outlet.classList.toggle('app__view--wide', Boolean(view.wide));

  const rendered = view.render(outlet, { ...match, signal });

  const saved = scrollPositions.get(entryIndex);
  if (revisit && saved) {
    // Wait for the page's data so there is something to scroll to.
    Promise.resolve(rendered).then(() => {
      if (!signal.aborted) requestAnimationFrame(() => window.scrollTo(0, saved));
    }, () => {});
  } else if (!firstRender) {
    window.scrollTo(0, 0);
  }
  const autofocus = outlet.querySelector('[autofocus]');
  if (autofocus) autofocus.focus({ preventScroll: true });
  else if (!firstRender) main.focus({ preventScroll: true });
  firstRender = false;
}

const router = createRouter({
  defaultPath: `/${DEFAULT_FEED}`,
  routes: [
    { pattern: '/search', handler: (m) => show('search', searchView, m) },
    { pattern: '/interests', handler: (m) => show('interests', interestsView, m) },
    { pattern: '/saved', handler: (m) => show('saved', library.saved, m) },
    { pattern: '/history', handler: (m) => show('history', library.history, m) },
    { pattern: '/item/:id', handler: (m) => show(null, itemView, m, { detail: true }) },
    { pattern: '/user/:id', handler: (m) => show(null, userView, m, { detail: true }) },
    {
      pattern: '/:feed',
      handler: (m) => (FEED_KEYS.has(m.params.feed)
        ? show(m.params.feed, feedView, m)
        : show(null, placeholders.notFound, m)),
    },
  ],
  fallback: (m) => show(null, placeholders.notFound, m),
});

router.start();

initPwa({ outlet, main, refreshRoute: () => router.refresh() });
