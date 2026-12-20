/**
 * App-wide configuration. Feeds and library sections are defined once here and
 * every navigation component (sidebar, tabs, bottom nav) renders from them.
 */

/** @typedef {{ key: string, label: string, title: string, kicker: string, icon: string, lead?: boolean }} FeedDef */

/** @type {FeedDef[]} */
export const FEEDS = [
  { key: 'top',  label: 'Top',  title: 'Top Stories',  kicker: 'Front Page',     icon: 'top',  lead: true },
  { key: 'new',  label: 'New',  title: 'Newest',       kicker: 'Latest',         icon: 'new' },
  { key: 'best', label: 'Best', title: 'Best Stories', kicker: 'Highest Rated',  icon: 'best', lead: true },
  { key: 'ask',  label: 'Ask',  title: 'Ask HN',       kicker: 'Discussion',     icon: 'ask' },
  { key: 'show', label: 'Show', title: 'Show HN',      kicker: 'Projects',       icon: 'show' },
  { key: 'jobs', label: 'Jobs', title: 'Jobs',         kicker: 'Hiring',         icon: 'jobs' },
];

/** Personalised sections (sidebar "For You" group, bottom navigation). */
export const PERSONAL = [
  { key: 'interests', label: 'My Interests', icon: 'interests' },
];

export const LIBRARY = [
  { key: 'saved',   label: 'Saved',   icon: 'bookmark' },
  { key: 'history', label: 'History', icon: 'history' },
];

export const DEFAULT_FEED = 'top';
export const PAGE_SIZE = 30;

/** Mirrors the media queries in css/tokens.css */
export const BREAKPOINTS = { md: 640, lg: 1024, xl: 1280 };

/** Comment count at which a story's comment link is highlighted */
export const HOT_COMMENT_THRESHOLD = 300;
