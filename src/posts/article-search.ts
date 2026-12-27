export interface Article {
  id?: number;
  post: string;
  post_link: string | null;
  date: Date;
  tags: string[];
}

const MAX_RESULTS = 5;
const MAX_TITLE_LENGTH = 90;
/** Shorter words match too much by their beginning: "java" is in "JavaScript". */
const MIN_PREFIX_LENGTH = 5;
/** Longer than this is a sentence, whose words turn up in any article. */
const MAX_TOPIC_WORDS = 4;

const singular = (word: string) =>
  word.length > 3 && word.endsWith('s') && !word.endsWith('ss')
    ? word.slice(0, -1)
    : word;

/** Words people wrap around a topic when they ask for it. */
const FILLER = new Set(
  (
    'a about also an and any are article can do does explain find for from get give good great hello hey hi how ' +
    'i in is it just know like me my need nice not of ok on or please post read send show tell test thank thanks the there think this to very ' +
    'use using want what when which why with work you your'
  )
    .split(' ')
    .map(singular),
);

/** "Node.js" and "nodejs" are the same word; "C#" and "C++" are not "C". */
const wordsOf = (text: string): string[] =>
  (
    text
      .toLowerCase()
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/(?<=[\p{L}\p{N}])\.(?=[\p{L}\p{N}])/gu, '')
      .match(/[\p{L}\p{N}]+(?:\+\+|#)?/gu) ?? []
  ).map(singular);

/**
 * "#SystemDesign" is found by "system design" as well as "systemdesign".
 * "#JavaScript" stays whole: it is not about Java.
 */
const wordsOfTag = (tag: string): string[] => {
  const name = tag.replace(/^#/, '');
  return [
    ...wordsOf(name),
    ...wordsOf(name.replace(/([\p{Ll}\p{N}])(?=\p{Lu}(?!cript))/gu, '$1 ')),
  ];
};

/** Articles open with "Article of the day"; the real title comes after it. */
export function articleTitle(text: string): string {
  const [first = 'Untitled'] = text
    .replace(/^\W*article of the day\b[\s:.–—-]*/i, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (first.length <= MAX_TITLE_LENGTH) return first;
  // A long first line is a paragraph: its first sentence makes a better title.
  const sentence = /^.{15,}?[.!?](?=\s)/u.exec(first)?.[0];
  if (sentence && sentence.length <= MAX_TITLE_LENGTH) return sentence;
  return `${first.slice(0, MAX_TITLE_LENGTH).replace(/\s+\S*$/, '')}…`;
}

/**
 * The articles that best match a topic, best first.
 *
 * Only articles containing as many of the words as any other article does are
 * kept, so "docker caching" is not buried under everything about Docker. For a
 * whole sentence, an article must have one of its words as title or tag.
 */
export function searchArticles<T extends Article>(
  articles: T[],
  query: string,
): T[] {
  const asked = wordsOf(query);
  const isSentence = asked.length > MAX_TOPIC_WORDS;
  const meaningful = [...new Set(asked)].filter((word) => !FILLER.has(word));
  if (meaningful.length === 0) return [];

  const indexed = articles.map((article) => ({
    article,
    title: new Set(wordsOf(articleTitle(article.post))),
    tags: new Set(article.tags.flatMap(wordsOfTag)),
    body: new Set(wordsOf(article.post)),
  }));
  const rank = (
    contains: (words: Set<string>, word: string) => boolean,
  ): T[] => {
    const scored = indexed
      .map(({ article, title, tags, body }) => {
        let found = 0;
        let score = 0;
        let isAbout = false;
        for (const word of meaningful) {
          const topical =
            (contains(title, word) ? 5 : 0) + (contains(tags, word) ? 4 : 0);
          const points = topical + (contains(body, word) ? 1 : 0);
          if (topical > 0) isAbout = true;
          if (points > 0) found += 1;
          score += points;
        }
        return { article, found: isAbout || !isSentence ? found : 0, score };
      })
      .filter(({ found }) => found > 0);
    const most = Math.max(0, ...scored.map(({ found }) => found));
    return scored
      .filter(({ found }) => found === most)
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.article.date.getTime() - a.article.date.getTime(),
      )
      .map(({ article }) => article);
  };

  const exact = rank((words, word) => words.has(word));
  const results =
    exact.length > 0
      ? exact
      : rank(
          (words, word) =>
            word.length >= MIN_PREFIX_LENGTH &&
            [...words].some((w) => w.startsWith(word)),
        );

  // Some articles were saved more than once, under different links.
  const seen = new Set<string>();
  return results
    .filter(({ post }) => {
      const title = articleTitle(post);
      return !seen.has(title) && seen.add(title);
    })
    .slice(0, MAX_RESULTS);
}
