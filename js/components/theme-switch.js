import { html } from '../utils/html.js';
import { icon } from './icons.js';
import { getThemePreference } from '../theme.js';

const OPTIONS = [
  { value: 'system', label: 'Auto', icon: 'system' },
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
];

/** Segmented control for the desktop sidebar. */
export function themeSwitch() {
  const current = getThemePreference();
  return html`
    <div class="theme-switch" role="radiogroup" aria-label="Color theme">
      ${OPTIONS.map((o) => html`
        <button type="button" class="theme-switch__option" role="radio"
                aria-checked="${String(o.value === current)}" data-theme-value="${o.value}">
          ${icon(o.icon)}<span>${o.label}</span>
        </button>`)}
    </div>`;
}

/**
 * Mobile top bar: an icon button showing the current theme that opens a small
 * menu with all three choices. (A cycling button hid "Auto": on a light-mode
 * phone, Auto and Light look identical.)
 */
export function themeMenu() {
  return html`
    <div class="theme-menu">
      ${themeMenuButton()}
      <div class="theme-menu__panel" id="theme-menu-panel" hidden>
        <p class="theme-menu__title overline">Appearance</p>
        ${themeSwitch()}
        <p class="theme-menu__hint">Auto follows your device’s light or dark setting.</p>
      </div>
    </div>`;
}

export function themeMenuButton({ expanded = false } = {}) {
  const current = OPTIONS.find((o) => o.value === getThemePreference()) ?? OPTIONS[0];
  return html`
    <button type="button" class="icon-button theme-menu__button" data-action="theme-menu"
            aria-haspopup="true" aria-expanded="${String(expanded)}" aria-controls="theme-menu-panel"
            aria-label="Theme: ${current.label}. Change theme">
      ${icon(current.icon)}
    </button>`;
}
