/**
 * Reading progress on a story page: drives the progress bar, remembers the
 * furthest point reached (across sessions, via services/library.js), offers
 * to resume, and marks the story read once the reader reaches the end.
 */
import { readingProgressBar, resumePrompt } from '../components/reading-progress.js';
import { getProgress, setProgress, markCompleted } from '../services/library.js';
import { READING_WPM } from '../utils/format.js';

const COMPLETE_AT = 0.96;      // share of the page that counts as "finished"
const SAVE_EVERY = 1500;       // ms between progress writes while scrolling
const RESUME_RANGE = [0.08, 0.92];

/**
 * @param {{ outlet: HTMLElement, storyId: number, words: number, signal: AbortSignal,
 *           allowResume?: boolean, content?: HTMLElement | null }} opts
 *   words:   everything being tracked that's worth reading — sets how long the
 *            reader must stay before reaching the end counts as having read it
 *   content: when given, progress runs to this element's bottom edge (e.g. the
 *            post itself, leaving out the comments) instead of the whole page
 */
export function trackReading({ outlet, storyId, words, signal, allowResume = true, content = null }) {
  outlet.insertAdjacentHTML('afterbegin', String(readingProgressBar()));
  const bar = outlet.querySelector('.reading-progress');
  const fill = bar.querySelector('.reading-progress__bar');

  const saved = getProgress(storyId);
  let completed = Boolean(saved?.done);
  let furthest = completed ? 1 : saved?.p ?? 0;
  if (completed) bar.classList.add('is-complete');

  // Skimming to the bottom isn't reading: require a share of the estimated time.
  const estimatedMs = (words / READING_WPM) * 60_000;
  const minDwell = Math.min(30_000, Math.max(5_000, estimatedMs * 0.3));
  const openedAt = Date.now();

  let lastSave = 0;
  let frame = 0;

  const span = () => scrollSpan(content);
  const measure = () => {
    const max = span();
    return max <= 0 ? 1 : Math.min(1, Math.max(0, window.scrollY / max));
  };

  const save = () => {
    if (!completed && furthest > 0) setProgress(storyId, furthest);
    lastSave = Date.now();
  };

  function update() {
    frame = 0;
    if (signal.aborted) return;
    const p = measure();
    fill.style.transform = `scaleX(${p})`;
    bar.setAttribute('aria-valuenow', String(Math.round(p * 100)));

    if (p > furthest) {
      furthest = p;
      if (Date.now() - lastSave > SAVE_EVERY) save();
    }
    if (!completed && furthest >= COMPLETE_AT && Date.now() - openedAt >= minDwell) {
      completed = true;
      markCompleted(storyId);
      bar.classList.add('is-complete');
    }
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };

  addEventListener('scroll', schedule, { passive: true, signal });
  addEventListener('resize', schedule, { signal });
  // Comments expanding, collapsing or loading change the page length.
  const resize = new ResizeObserver(schedule);
  resize.observe(outlet);
  // A short page reaches the end immediately; re-check once the dwell time passes.
  const dwellTimer = setTimeout(schedule, minDwell + 50);
  // Save when leaving the page or backgrounding the app.
  const onHide = () => { if (document.visibilityState === 'hidden') save(); };
  document.addEventListener('visibilitychange', onHide, { signal });
  addEventListener('pagehide', save, { signal });

  signal.addEventListener('abort', () => {
    save();
    resize.disconnect();
    clearTimeout(dwellTimer);
    if (frame) cancelAnimationFrame(frame);
  }, { once: true });

  schedule();

  if (allowResume && !completed && furthest >= RESUME_RANGE[0] && furthest <= RESUME_RANGE[1]) {
    offerResume({ outlet, target: furthest, signal, span });
  }
}

/** How far the page can scroll before the tracked region's end is in view. */
function scrollSpan(content) {
  if (content?.isConnected) {
    const end = content.getBoundingClientRect().bottom + window.scrollY;
    return end - window.innerHeight;
  }
  return document.documentElement.scrollHeight - window.innerHeight;
}

/** A small floating button that scrolls back to the saved position. */
function offerResume({ outlet, target, signal, span }) {
  setTimeout(() => {
    // Skip if the page was already scrolled (e.g. restored on Back).
    if (signal.aborted || window.scrollY > 40) return;
    outlet.insertAdjacentHTML('beforeend', String(resumePrompt(Math.round(target * 100))));
    const prompt = outlet.querySelector('.resume-prompt');

    const dismiss = () => {
      prompt.classList.add('is-leaving');
      setTimeout(() => prompt.remove(), 250);
      removeEventListener('scroll', onScroll);
      clearTimeout(timer);
    };
    const onScroll = () => { if (window.scrollY > 240) dismiss(); };
    const timer = setTimeout(dismiss, 9000);

    prompt.addEventListener('click', () => {
      window.scrollTo({ top: target * Math.max(0, span()), behavior: 'smooth' });
      dismiss();
    });
    addEventListener('scroll', onScroll, { passive: true, signal });
    signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  }, 500);
}
