import { raw } from '../utils/html.js';

/**
 * Inline stroke icons on a 24px grid. Paths marked `fillable` can be filled
 * via CSS for "active" states (e.g. a saved bookmark).
 */
const PATHS = {
  top: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  new: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  best: '<path class="fillable" d="M12 3.6l2.55 5.17 5.7.83-4.13 4.02.98 5.68L12 16.62 6.9 19.3l.98-5.68L3.75 9.6l5.7-.83z"/>',
  ask: '<path class="fillable" d="M20.5 11.6a8 8 0 0 1-11.8 7.1L4 20l1.3-4.3A8 8 0 1 1 20.5 11.6z"/>',
  show: '<rect x="3" y="4.5" width="18" height="12" rx="1.5"/><path d="M8.5 20h7M12 16.5V20"/>',
  jobs: '<rect x="3" y="7" width="18" height="12.5" rx="2"/><path d="M8.5 7V5.5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2V7M3 12.5h18"/>',
  home: '<path class="fillable" d="M4 10.5L12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>',
  bookmark: '<path class="fillable" d="M6.5 4h11v16l-5.5-3.8L6.5 20z"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1L3.5 8.5"/><path d="M3.5 4v4.5H8"/><path d="M12 8v4l2.8 1.8"/>',
  sun: '<circle cx="12" cy="12" r="3.75"/><path d="M12 2.75v2M12 19.25v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.75 12h2M19.25 12h2M4.6 19.4L6 18M18 6l1.4-1.4"/>',
  moon: '<path d="M19.5 14.6A7.75 7.75 0 1 1 9.4 4.5a6.25 6.25 0 0 0 10.1 10.1z"/>',
  system: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none"/>',
  comment: '<path d="M4.5 5.5h15v10.5H10l-5.5 4z"/>',
  external: '<path d="M14 4.5h5.5V10M19.5 4.5L11 13M17.5 14v4.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1H10"/>',
  interests: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  edit: '<path d="M4.5 19.5h4l10-10a2.8 2.8 0 0 0-4-4l-10 10z"/><path d="M13.5 6.5l4 4"/>',
  back: '<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  alert: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.75v5M12 16.25v.01"/>',
  refresh: '<path d="M20 11.5A8 8 0 0 0 6.3 6.3L4 8.5M4 4v4.5h4.5M4 12.5a8 8 0 0 0 13.7 5.2l2.3-2.2M20 20v-4.5h-4.5"/>',
};

/**
 * @param {keyof typeof PATHS} name
 * @param {{ label?: string }} [opts]  label → role="img" + accessible name; otherwise decorative
 */
export function icon(name, { label } = {}) {
  const a11y = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"';
  return raw(
    `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" ${a11y}>${PATHS[name] ?? ''}</svg>`
  );
}

/** Solid up-triangle used beside point counts. */
export function pointsGlyph() {
  return raw('<svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true"><path d="M5 1.5L9 8.5H1z" fill="currentColor"/></svg>');
}
