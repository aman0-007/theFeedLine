import { FEEDS, LIBRARY, PERSONAL } from '../config.js';
import { html } from '../utils/html.js';
import { dateline } from '../utils/format.js';
import { icon } from './icons.js';
import { themeSwitch, themeMenu } from './theme-switch.js';

/**
 * Shell components: wordmark, desktop sidebar, mobile top bar + section tabs,
 * mobile bottom navigation. Each link carries data-nav so the router can mark
 * the current section with aria-current without re-rendering.
 */

export function wordmark({ large = false } = {}) {
  return html`
    <a class="wordmark ${large ? 'wordmark--lg' : ''}" href="#/top" aria-label="The FeedLine — front page">
      <span class="wordmark__the">The</span><span class="wordmark__name">FeedLine</span>
    </a>`;
}

export function searchField({ id, large = false, value = '', autofocus = false, kbd = false }) {
  return html`
    <form class="search-field ${large ? 'search-field--lg' : ''}" role="search" data-action="search">
      ${icon('search')}
      <label class="visually-hidden" for="${id}">Search Hacker News</label>
      <input id="${id}" name="q" type="search" placeholder="Search Hacker News" autocomplete="off"
             enterkeyhint="search" value="${value}" ${autofocus ? 'autofocus' : ''}>
      ${kbd ? html`<kbd class="search-field__kbd" aria-hidden="true">/</kbd>` : ''}
    </form>`;
}

function navLink({ key, label, icon: iconName }) {
  return html`
    <li>
      <a class="nav-link" href="#/${key}" data-nav="${key}">
        ${icon(iconName)}<span>${label}</span>
      </a>
    </li>`;
}

export function sidebar() {
  return html`
    <div class="sidebar">
      <div class="sidebar__masthead">
        ${wordmark({ large: true })}
        <p class="sidebar__dateline"><time datetime="${new Date().toISOString().slice(0, 10)}">${dateline()}</time></p>
      </div>

      <div class="sidebar__search">
        ${searchField({ id: 'sidebar-search', kbd: true })}
      </div>

      <nav aria-label="Sections">
        <div class="nav-group">
          <h2 class="nav-group__label overline">Sections</h2>
          <ul class="nav-list">${FEEDS.map(navLink)}</ul>
        </div>
        <div class="nav-group">
          <h2 class="nav-group__label overline">For You</h2>
          <ul class="nav-list">${PERSONAL.map(navLink)}</ul>
        </div>
        <div class="nav-group">
          <h2 class="nav-group__label overline">Library</h2>
          <ul class="nav-list">${LIBRARY.map(navLink)}</ul>
        </div>
      </nav>

      <div class="sidebar__footer">
        ${themeSwitch()}
        <p class="sidebar__credit">Stories and discussion from Hacker News. Independent reader; not affiliated with Y Combinator.</p>
      </div>
    </div>`;
}

export function topbar() {
  return html`
    <div class="topbar__bar">
      <div class="topbar__start">
        <button type="button" class="icon-button topbar__back" data-action="back" aria-label="Back">${icon('back')}</button>
        ${wordmark()}
      </div>
      <div class="topbar__actions">
        <a class="icon-button" href="#/search" aria-label="Search">${icon('search')}</a>
        ${themeMenu()}
      </div>
    </div>
    <nav class="section-tabs" aria-label="Sections">
      ${FEEDS.map((f) => html`<a class="section-tab" href="#/${f.key}" data-nav="${f.key}">${f.label}</a>`)}
    </nav>`;
}

export function bottomNav() {
  const items = [
    { href: '#/top', nav: 'feeds', label: 'Front Page', icon: 'home' },
    { href: '#/interests', nav: 'interests', label: 'Interests', icon: 'interests' },
    { href: '#/search', nav: 'search', label: 'Search', icon: 'search' },
    { href: '#/saved', nav: 'saved', label: 'Saved', icon: 'bookmark' },
    { href: '#/history', nav: 'history', label: 'History', icon: 'history' },
  ];
  return html`
    <div class="bottom-nav">
      ${items.map((i) => html`
        <a class="bottom-nav__item" href="${i.href}" data-nav="${i.nav}">
          ${icon(i.icon)}<span>${i.label}</span>
        </a>`)}
    </div>`;
}

