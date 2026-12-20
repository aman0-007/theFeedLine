/**
 * Static views: the 404 page.
 */
import { html } from '../utils/html.js';
import { pageHeader } from '../components/page-header.js';
import { emptyState } from '../components/empty-state.js';

function page(outlet, { title, kicker, body }) {
  document.title = `${title} — The FeedLine`;
  outlet.innerHTML = String(html`${pageHeader({ kicker, title, showDate: false })}${body}`);
}

export const notFound = {
  render(outlet) {
    page(outlet, {
      title: 'Page not found',
      kicker: 'Error 404',
      body: emptyState({
        icon: 'alert',
        title: 'This page doesn’t exist',
        text: 'The link may be broken, or the page may have moved.',
        action: { label: 'Go to the front page', href: '#/top' },
      }),
    });
  },
};
