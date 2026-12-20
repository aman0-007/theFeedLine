/**
 * Theme preference: 'system' | 'light' | 'dark'.
 * The resolved theme is written to <html data-theme>, which tokens.css reads.
 * The inline script in index.html performs the same resolution before first paint.
 */

const STORAGE_KEY = 'feedline:theme';
const media = matchMedia('(prefers-color-scheme: dark)');

export function getThemePreference() {
  try {
    return localStorage.getItem(STORAGE_KEY) || 'system';
  } catch {
    return 'system';
  }
}

function resolve(pref) {
  if (pref === 'system') return media.matches ? 'dark' : 'light';
  return pref;
}

function apply(pref) {
  const root = document.documentElement;
  root.dataset.theme = resolve(pref);
  root.dataset.themePref = pref;
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
}

export function setThemePreference(pref) {
  try {
    localStorage.setItem(STORAGE_KEY, pref);
  } catch {
    /* private mode — preference lasts for this session only */
  }
  apply(pref);
  document.dispatchEvent(new CustomEvent('themechange', { detail: { pref } }));
}

export function initTheme() {
  apply(getThemePreference());
  media.addEventListener('change', () => {
    if (getThemePreference() === 'system') apply('system');
  });
}
