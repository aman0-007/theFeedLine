import { html } from '../utils/html.js';
import { storyCard, storyCardSkeleton } from './story-card.js';

/**
 * Rendered as an <ol> of <li> so ranks are meaningful to assistive tech.
 * @param {import('./story-card.js').Story[]} stories
 * @param {{ startRank?: number, lead?: boolean, hideLabels?: boolean, readIds?: Set<number>, savedIds?: Set<number>,
 *           progress?: Map<number, number> }} opts  progress: story id → share of its page read (0–1)
 */
export function storyItems(stories, { startRank = 1, lead = false, hideLabels = false, readIds = new Set(), savedIds = new Set(), progress = new Map() } = {}) {
  return stories.map((story, i) => html`
    <li>${storyCard(story, {
      rank: startRank + i,
      lead: lead && startRank + i === 1,
      read: readIds.has(story.id),
      saved: savedIds.has(story.id),
      progress: progress.get(story.id) ?? 0,
      hideLabel: hideLabels,
    })}</li>`);
}

export function storyListSkeleton(count = 10, { lead = false } = {}) {
  return html`
    <div class="story-list story-list--loading" role="status">
      <span class="visually-hidden">Loading stories…</span>
      ${Array.from({ length: count }, (_, i) => storyCardSkeleton({ lead: lead && i === 0 }))}
    </div>`;
}
