/**
 * Everything that makes The FeedLine behave like an installed app:
 *
 *   - registers the service worker (offline support, see /sw.js)
 *   - shows a quiet note while offline; recovers failed pages when back online
 *   - pull-to-refresh in the installed app (feeds refresh in place)
 *   - blocks pinch / double-tap zoom on touch devices
 *   - marks <html data-standalone> so CSS can adapt to the installed app
 */

const PULL_TRIGGER = 72;   // px of pull needed to refresh
const PULL_MAX = 110;

/**
 * @param {{ outlet: HTMLElement, main: HTMLElement, refreshRoute: () => void }} deps
 */
export function initPwa({ outlet, main, refreshRoute }) {
  registerServiceWorker();
  markStandalone();
  watchConnectivity({ outlet, main, refreshRoute });
  blockZoom();
  if (isStandalone() && 'ontouchstart' in window) pullToRefresh({ refreshRoute });
}

/* ---- Service worker --------------------------------------------------------- */

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Service worker not registered', err));
  });
}

/* ---- Installed-app detection ---------------------------------------------- */

const standaloneQuery = matchMedia('(display-mode: standalone), (display-mode: fullscreen)');
const isStandalone = () => standaloneQuery.matches || navigator.standalone === true;

function markStandalone() {
  const apply = () => { document.documentElement.dataset.standalone = String(isStandalone()); };
  apply();
  standaloneQuery.addEventListener?.('change', apply);
}

/* ---- Connectivity ------------------------------------------------------------ */

function watchConnectivity({ outlet, main, refreshRoute }) {
  const note = document.createElement('p');
  note.className = 'offline-note';
  note.setAttribute('role', 'status');
  note.textContent = 'You’re offline — showing stories saved on this device.';
  main.prepend(note);

  const update = () => {
    const offline = navigator.onLine === false;
    document.documentElement.toggleAttribute('data-offline', offline);
    note.hidden = !offline;
  };
  update();

  addEventListener('offline', update);
  addEventListener('online', () => {
    update();
    // Feeds refresh themselves; pages that failed while offline get another go.
    if (outlet.querySelector('.empty-state--error, .comments__empty--error')) refreshRoute();
  });
}

/* ---- Zoom ------------------------------------------------------------------- */

/**
 * The viewport meta disables zoom where browsers honour it; iOS Safari ignores
 * that, so cancel its pinch gestures and multi-finger moves directly.
 * (Double-tap zoom is turned off in CSS with touch-action: manipulation.)
 */
function blockZoom() {
  const cancel = (e) => e.preventDefault();
  document.addEventListener('gesturestart', cancel, { passive: false });
  document.addEventListener('gesturechange', cancel, { passive: false });
  document.addEventListener('touchmove', (e) => {
    if (e.touches.length > 1) e.preventDefault();
  }, { passive: false });
}

/* ---- Pull to refresh ------------------------------------------------------- */

/**
 * Installed apps have no browser reload button, so pulling down at the top of
 * a page refreshes it. Feed views handle `feedline:refresh` themselves (an
 * in-place update); any other page is re-rendered.
 */
function pullToRefresh({ refreshRoute }) {
  const indicator = document.createElement('div');
  indicator.className = 'pull-indicator';
  indicator.setAttribute('aria-hidden', 'true');
  indicator.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5A8 8 0 0 0 6.3 6.3L4 8.5M4 4v4.5h4.5M4 12.5a8 8 0 0 0 13.7 5.2l2.3-2.2M20 20v-4.5h-4.5"/></svg>';
  document.body.append(indicator);

  let startY = 0;
  let pull = 0;
  let tracking = false;
  let busy = false;

  const setPull = (px) => {
    pull = px;
    indicator.style.setProperty('--pull', `${px}px`);
    indicator.style.setProperty('--turn', `${(px / PULL_TRIGGER) * 270}deg`);
    indicator.classList.toggle('is-armed', px >= PULL_TRIGGER);
    indicator.classList.toggle('is-visible', px > 4);
  };

  document.addEventListener('touchstart', (e) => {
    if (busy || e.touches.length !== 1 || window.scrollY > 0) return;
    if (e.target.closest('input, textarea, .chip-group__options, .section-tabs')) return;
    startY = e.touches[0].clientY;
    tracking = true;
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!tracking) return;
    const dy = e.touches[0].clientY - startY;
    if (dy <= 0 || window.scrollY > 0) { setPull(0); return; }
    setPull(Math.min(PULL_MAX, dy * 0.5)); // resistance
  }, { passive: true });

  document.addEventListener('touchend', async () => {
    if (!tracking) return;
    tracking = false;
    if (pull < PULL_TRIGGER) { setPull(0); return; }

    busy = true;
    navigator.vibrate?.(8);
    indicator.classList.add('is-refreshing');
    setPull(PULL_TRIGGER * 0.75);

    const jobs = [];
    const event = new CustomEvent('feedline:refresh', {
      cancelable: true,
      detail: { waitUntil: (p) => jobs.push(Promise.resolve(p)) },
    });
    const handled = !document.dispatchEvent(event);
    if (!handled) refreshRoute();

    // Give the spinner a moment either way, so the gesture feels acknowledged.
    await Promise.allSettled([...jobs, new Promise((r) => setTimeout(r, 600))]);
    indicator.classList.remove('is-refreshing');
    setPull(0);
    busy = false;
  });
}
