import { html } from '../utils/html.js';
import { storyCard } from './story-card.js';
import { commentHit } from './comment.js';

/**
 * <li> items for an unranked list of search hits (stories and comments mixed),
 * as returned by hn.search / hn.getUserSubmissions. Use inside
 * <ol class="story-list story-list--plain">.
 *
 * @param {({ kind: 'story', story: any } | { kind: 'comment', comment: any })[]} hits
 * @param {{ readIds?: Set<number>, savedIds?: Set<number>, progress?: Map<number, number> }} [opts]
 */
export function hitItems(hits, { readIds = new Set(), savedIds = new Set(), progress = new Map() } = {}) {
  return hits.map((hit) => html`
    <li>${hit.kind === 'comment'
      ? commentHit(hit.comment)
      : storyCard(hit.story, {
          read: readIds.has(hit.story.id),
          saved: savedIds.has(hit.story.id),
          progress: progress.get(hit.story.id) ?? 0,
        })}</li>`);
}
