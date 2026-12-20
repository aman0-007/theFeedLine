import { html } from '../utils/html.js';
import { icon } from './icons.js';

/**
 * @param {{ icon: string, title: string, text: string, action?: { label: string, href?: string, action?: string }, tone?: 'error' }} opts
 */
export function emptyState({ icon: iconName, title, text, action, tone }) {
  const actionEl = !action
    ? ''
    : action.href
      ? html`<a class="button" href="${action.href}">${action.label}</a>`
      : html`<button type="button" class="button" data-action="${action.action}">${action.label}</button>`;

  return html`
    <div class="empty-state ${tone === 'error' ? 'empty-state--error' : ''}" ${tone === 'error' ? html`role="alert"` : ''}>
      <span class="empty-state__icon">${icon(iconName)}</span>
      <h2 class="empty-state__title">${title}</h2>
      <p class="empty-state__text">${text}</p>
      ${actionEl}
    </div>`;
}
