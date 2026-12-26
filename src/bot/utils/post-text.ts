/**
 * Pure text handling for channel posts: no Telegram calls, no database.
 *
 * Text and formatting entities always travel together. Telegram addresses bold,
 * links, code and so on by character offset, so any edit to the text that does
 * not also move the entities puts the formatting on the wrong words.
 */

export interface TextEntity {
  type: string;
  offset: number;
  length: number;
  [extra: string]: unknown;
}

export interface FormattedText {
  text: string;
  entities: TextEntity[];
}

export interface ParsedPost {
  /** The post without control tags or lines made only of tags. */
  body: FormattedText;
  /** Tags lifted out of the body, to be written back in the footer. */
  footerTags: string[];
  /** Hashtags to store with the post, wherever they appeared. */
  topics: string[];
  skip: boolean;
  save: boolean;
  noTag: boolean;
  wantsGrammar: boolean;
}

export const CHANNEL_MENTION = '@devwitheyob';
export const CHANNEL_TAG = '#TechVibe';
export const ARTICLE_TAG = '#ArticleOfTheDay';

const CONTROL_TAGS = ['#skip', '#save', '#gupdate', '#notag'];
/** Present on every post, so worthless as journal topics. */
const BRANDING_TAGS = [CHANNEL_TAG.toLowerCase()];

/*
 * A tag must start a word: `me@example.com` and `https://x.dev/#intro` contain
 * no tags. Hashtags need a letter, so "we're #1" is left alone as well.
 */
const TAG_PATTERN =
  /(?<![\p{L}\p{N}_/@#.&?=:-])(?:#(?=[\p{N}_]*\p{L})[\p{L}\p{N}_]+|@[A-Za-z][A-Za-z0-9_]*)/gu;

/** `@decorator` in a code block is code, and a `#fragment` belongs to its URL. */
const OPAQUE_ENTITIES = ['code', 'pre', 'url', 'email'];

/** Telegram detects these from the text itself; resending them is pointless. */
const AUTO_DETECTED_ENTITIES = [
  'mention',
  'hashtag',
  'cashtag',
  'bot_command',
  'url',
  'email',
  'phone_number',
];

const sameTag = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function uniqueTags(tags: string[]): string[] {
  return tags.filter((tag, i) => tags.findIndex((t) => sameTag(t, tag)) === i);
}

function findTags(text: string, entities: TextEntity[]) {
  const opaque = entities.filter((e) => OPAQUE_ENTITIES.includes(e.type));
  return Array.from(text.matchAll(TAG_PATTERN))
    .map((m) => ({ tag: m[0], start: m.index, end: m.index + m[0].length }))
    .filter(
      ({ start }) =>
        !opaque.some((e) => start >= e.offset && start < e.offset + e.length),
    );
}

/** Deletes the flagged characters and moves every entity accordingly. */
function removeCharacters(
  text: string,
  entities: TextEntity[],
  drop: boolean[],
): FormattedText {
  // Trim through the same mask, so trimming shifts entities too.
  for (let i = 0; i < text.length && (drop[i] || /\s/.test(text[i])); i++) {
    drop[i] = true;
  }
  for (
    let i = text.length - 1;
    i >= 0 && (drop[i] || /\s/.test(text[i]));
    i--
  ) {
    drop[i] = true;
  }

  let kept = '';
  const newOffset: number[] = [];
  for (let i = 0; i < text.length; i++) {
    newOffset.push(kept.length);
    if (!drop[i]) kept += text[i];
  }
  newOffset.push(kept.length);

  const moved = entities
    .filter((e) => !AUTO_DETECTED_ENTITIES.includes(e.type))
    .map((e) => {
      const offset = newOffset[e.offset];
      return { ...e, offset, length: newOffset[e.offset + e.length] - offset };
    })
    .filter((e) => e.length > 0);

  return { text: kept, entities: moved };
}

export function parsePost(
  text: string,
  entities: TextEntity[] = [],
): ParsedPost {
  const tags = findTags(text, entities);
  const has = (name: string) => tags.some(({ tag }) => sameTag(tag, name));
  const isControl = (tag: string) => CONTROL_TAGS.some((c) => sameTag(c, tag));
  const noTag = has('#notag');

  const drop = new Array<boolean>(text.length).fill(false);
  const dropRange = (start: number, end: number) => drop.fill(true, start, end);
  const lifted: string[] = [];

  // Control tags are instructions to the bot; readers never need to see them.
  for (const { tag, start, end } of tags) {
    if (!isControl(tag)) continue;
    const from =
      start > 0 && /[^\S\n]/.test(text[start - 1]) ? start - 1 : start;
    dropRange(from, end);
  }

  if (!noTag) {
    // Lines made only of tags move to the footer. A tag that shares a line with
    // words may be one of those words ("I love #Rust"), so it stays put.
    let lineStart = 0;
    for (const line of text.split('\n')) {
      const lineEnd = lineStart + line.length;
      const onLine = tags.filter(
        ({ start }) => start >= lineStart && start < lineEnd,
      );
      let cursor = 0;
      let leftover = '';
      for (const { start, end } of onLine) {
        leftover += line.slice(cursor, start - lineStart);
        cursor = end - lineStart;
      }
      leftover += line.slice(cursor);
      if (onLine.length > 0 && leftover.trim() === '') {
        dropRange(lineStart, Math.min(lineEnd + 1, text.length));
        lifted.push(...onLine.map((t) => t.tag).filter((t) => !isControl(t)));
      }
      lineStart = lineEnd + 1;
    }
  }

  return {
    body: removeCharacters(text, entities, drop),
    footerTags: uniqueTags(lifted),
    topics: uniqueTags(tags.map(({ tag }) => tag)).filter(
      (tag) =>
        tag.startsWith('#') &&
        !isControl(tag) &&
        !BRANDING_TAGS.includes(tag.toLowerCase()),
    ),
    skip: has('#skip'),
    save: has('#save'),
    noTag,
    wantsGrammar: has('#gupdate'),
  };
}

/** Appends the channel mention and tags, with the mention in bold. */
export function withFooter(
  body: FormattedText,
  footerTags: string[],
): FormattedText {
  const tags = uniqueTags([CHANNEL_TAG, ...footerTags]).filter(
    (tag) => !sameTag(tag, CHANNEL_MENTION),
  );
  const start = body.text ? `${body.text}\n\n` : '';
  return {
    text: `${start}${CHANNEL_MENTION}\n${tags.join(' ')}`,
    entities: [
      ...body.entities,
      { type: 'bold', offset: start.length, length: CHANNEL_MENTION.length },
    ],
  };
}

/**
 * Carries formatting over to a reworded version of the text.
 *
 * Each entity is re-attached where its exact words still appear; formatting on
 * words that were changed cannot be placed and is dropped.
 */
export function reattachEntities(
  from: FormattedText,
  newText: string,
): FormattedText {
  let cursor = 0;
  const entities: TextEntity[] = [];
  for (const entity of [...from.entities].sort((a, b) => a.offset - b.offset)) {
    const words = from.text.slice(entity.offset, entity.offset + entity.length);
    const ahead = newText.indexOf(words, cursor);
    const offset = ahead !== -1 ? ahead : newText.indexOf(words);
    if (offset === -1) continue;
    entities.push({ ...entity, offset });
    cursor = offset;
  }
  return { text: newText, entities };
}

export function shouldSavePost(post: ParsedPost): boolean {
  const isArticle = post.topics.some((tag) => sameTag(tag, ARTICLE_TAG));
  return post.save || (isArticle && !post.skip);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
