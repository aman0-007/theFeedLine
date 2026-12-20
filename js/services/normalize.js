/**
 * Map Firebase and Algolia payloads onto one app model. Views only ever see
 * these shapes, never raw API responses.
 *
 * HTML fields (`html`, `about`, `titleHighlight`) are UNSANITIZED API markup and
 * must go through the sanitizer before reaching innerHTML.
 */
import { htmlToText, truncate, decodeEntities, countWords } from '../utils/text.js';

/**
 * @typedef {'story'|'ask'|'show'|'job'|'poll'} StoryKind
 *
 * @typedef {Object} Story
 * @property {number} id
 * @property {StoryKind} type
 * @property {string} title
 * @property {string} [url]
 * @property {string} [by]
 * @property {number} [score]
 * @property {number} time            Unix seconds
 * @property {number} commentCount
 * @property {string} [html]          Body of text posts (Ask HN etc.), raw HN HTML
 * @property {string} [excerpt]       Plain-text preview of `html`
 * @property {number} wordCount       Words in the post's own text (0 for link posts)
 * @property {number[]} [kids]        Top-level comment IDs (Firebase only)
 * @property {number[]} [pollOptions] Poll option IDs
 * @property {number} [rank]          1-based position in its feed
 * @property {boolean} deleted
 * @property {boolean} dead
 * @property {'firebase'|'algolia'} source
 *
 * @typedef {Object} Comment
 * @property {number} id
 * @property {string|null} by         null when deleted
 * @property {number} time
 * @property {string} html            raw HN HTML ('' when deleted)
 * @property {number|null} parentId
 * @property {number|null} storyId
 * @property {boolean} deleted
 * @property {boolean} dead
 * @property {Comment[]} children     loaded replies
 * @property {number[]} kids          reply IDs (may exceed `children` when not yet loaded)
 * @property {boolean} childrenLoaded
 * @property {number} descendantCount number of visible replies beneath this comment
 *
 * @typedef {Object} User
 * @property {string} id
 * @property {number} karma
 * @property {number} [created]
 * @property {string} [about]         raw HN HTML
 * @property {number} [submittedCount]
 */

const ASK = /^Ask HN\b/i;
const SHOW = /^Show HN\b/i;

/** Firebase/Algolia type + title → app kind. */
export function storyKind(type, title = '') {
  if (type === 'job') return 'job';
  if (type === 'poll') return 'poll';
  if (ASK.test(title)) return 'ask';
  if (SHOW.test(title)) return 'show';
  return 'story';
}

const EXCERPT_LENGTH = 280;
const excerptOf = (html) => (html ? truncate(htmlToText(html), EXCERPT_LENGTH) : undefined);
const clean = (s) => (typeof s === 'string' && s.length ? s : undefined);

const STORY_TYPES = new Set(['story', 'job', 'poll']);

/**
 * Firebase item → Story. Returns null for missing items and non-story types.
 * Deleted/dead stories are returned (flagged) so callers can decide.
 * @param {any} item
 * @returns {Story|null}
 */
export function storyFromFirebase(item) {
  if (!item || !STORY_TYPES.has(item.type)) return null;
  const html = clean(item.text);
  return {
    id: item.id,
    type: storyKind(item.type, item.title),
    title: decodeEntities(item.title ?? (item.deleted ? '[deleted]' : '')),
    url: clean(item.url),
    by: clean(item.by),
    score: item.type === 'job' ? undefined : item.score,
    time: item.time ?? 0,
    commentCount: item.descendants ?? 0,
    html,
    excerpt: excerptOf(html),
    wordCount: countWords(html),
    kids: item.kids ?? [],
    pollOptions: item.parts,
    deleted: Boolean(item.deleted),
    dead: Boolean(item.dead),
    source: 'firebase',
  };
}

/**
 * Firebase comment → Comment (children not loaded; `kids` lists reply IDs).
 * @returns {Comment|null}
 */
export function commentFromFirebase(item) {
  if (!item || item.type !== 'comment') return null;
  return {
    id: item.id,
    by: item.deleted ? null : clean(item.by) ?? null,
    time: item.time ?? 0,
    html: item.deleted ? '' : item.text ?? '',
    parentId: item.parent ?? null,
    storyId: null,
    deleted: Boolean(item.deleted),
    dead: Boolean(item.dead),
    children: [],
    kids: item.kids ?? [],
    childrenLoaded: !(item.kids?.length),
    descendantCount: item.kids?.length ?? 0,
  };
}

/**
 * Algolia comment-tree node → Comment (recursive). Algolia already omits
 * deleted and dead comments, so every node here is visible.
 * @returns {Comment}
 */
export function commentFromAlgolia(node) {
  const children = (node.children ?? [])
    .filter((c) => c && c.type === 'comment')
    .map(commentFromAlgolia)
    .sort((a, b) => a.time - b.time); // Algolia order isn't HN's; oldest-first is stable and predictable
  return {
    id: node.id,
    by: node.author ?? null,
    time: node.created_at_i ?? 0,
    html: node.text ?? '',
    parentId: node.parent_id ?? null,
    storyId: node.story_id ?? null,
    deleted: node.author == null && node.text == null,
    dead: false,
    children,
    kids: children.map((c) => c.id),
    childrenLoaded: true,
    descendantCount: children.reduce((n, c) => n + 1 + c.descendantCount, 0),
  };
}

/**
 * Algolia /items/:id → { story, comments }.
 * @returns {{ story: Story, comments: Comment[] } | null}
 */
export function threadFromAlgolia(tree) {
  if (!tree) return null;
  const comments = (tree.children ?? []).filter((c) => c?.type === 'comment').map(commentFromAlgolia);
  const html = clean(tree.text);
  const story = {
    id: tree.id,
    type: storyKind(tree.type, tree.title ?? ''),
    title: decodeEntities(tree.title ?? ''),
    url: clean(tree.url),
    by: clean(tree.author),
    score: tree.type === 'job' ? undefined : tree.points ?? undefined,
    time: tree.created_at_i ?? 0,
    commentCount: comments.reduce((n, c) => n + 1 + c.descendantCount, 0),
    html,
    excerpt: excerptOf(html),
    wordCount: countWords(html),
    kids: comments.map((c) => c.id),
    pollOptions: tree.options?.length ? tree.options : undefined,
    deleted: false,
    dead: false,
    source: 'algolia',
  };
  return { story, comments };
}

/**
 * Algolia search hit → { kind: 'story', story } | { kind: 'comment', comment }.
 * Highlight markup (<em>) is kept separately in `titleHighlight` / `html`.
 */
export function hitFromAlgolia(hit) {
  const id = Number(hit.objectID);
  const time = hit.created_at_i ?? 0;
  const tags = hit._tags ?? [];

  if (tags.includes('comment')) {
    return {
      kind: 'comment',
      comment: {
        id,
        by: hit.author ?? null,
        time,
        html: hit.comment_text ?? '',
        excerpt: truncate(htmlToText(hit.comment_text ?? ''), EXCERPT_LENGTH),
        parentId: hit.parent_id ?? null,
        storyId: hit.story_id ?? null,
        storyTitle: decodeEntities(hit.story_title ?? ''),
        storyUrl: clean(hit.story_url),
        highlight: hit._highlightResult?.comment_text?.value,
      },
    };
  }

  const type = tags.includes('poll') ? 'poll' : tags.includes('job') ? 'job' : 'story';
  const html = clean(hit.story_text);
  return {
    kind: 'story',
    story: {
      id,
      type: storyKind(type, hit.title ?? ''),
      title: decodeEntities(hit.title ?? ''),
      url: clean(hit.url),
      by: clean(hit.author),
      score: hit.points ?? undefined,
      time,
      commentCount: hit.num_comments ?? 0,
      html,
      excerpt: excerptOf(html),
      wordCount: countWords(html),
      deleted: false,
      dead: false,
      source: 'algolia',
      titleHighlight: hit._highlightResult?.title?.value,
      frontPage: tags.includes('front_page'),
    },
  };
}

/**
 * Firebase user (+ optional Algolia user) → User.
 * @returns {User|null}
 */
export function userFromFirebase(user) {
  if (!user || !user.id) return null;
  return {
    id: user.id,
    karma: user.karma ?? 0,
    created: user.created,
    about: clean(user.about),
    submittedCount: user.submitted?.length ?? 0,
  };
}

export function userFromAlgolia(user) {
  if (!user || !user.username) return null;
  return { id: user.username, karma: user.karma ?? 0, about: clean(user.about) };
}

/**
 * Whether a story should appear in lists. Deleted and dead stories are hidden.
 * @param {Story|null} story
 */
export const isVisibleStory = (story) => Boolean(story && !story.deleted && !story.dead && story.title);

/**
 * Prune a Firebase-built comment list: deleted/dead comments with no replies
 * disappear; those with replies stay as placeholders so the thread keeps its shape.
 * @param {Comment[]} comments
 */
export function pruneComments(comments) {
  return comments
    .filter(Boolean)
    .map((c) => ({ ...c, children: pruneComments(c.children) }))
    .filter((c) => !(c.deleted || c.dead) || c.children.length > 0 || c.kids.length > 0);
}
