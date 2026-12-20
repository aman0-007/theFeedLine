import { html } from '../utils/html.js';
import { icon } from './icons.js';

/** Thin bar pinned under the top bar (top of the viewport on desktop). */
export function readingProgressBar() {
  return html`
    <div class="reading-progress" role="progressbar" aria-label="Reading progress"
         aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
      <span class="reading-progress__bar"></span>
    </div>`;
}

/** Offer to jump back to where the reader stopped last time. */
export function resumePrompt(percent) {
  return html`
    <button type="button" class="resume-prompt" data-action="resume-reading">
      ${icon('history')}<span>Continue where you left off · ${percent}%</span>
    </button>`;
}
