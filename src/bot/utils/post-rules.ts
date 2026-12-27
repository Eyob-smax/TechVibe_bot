/**
 * What the bot knows about the channel's habits: which topics posts are about,
 * how its tags are spelled, and what must never be published.
 */

export const CHANNEL_TAG = '#TechVibe';
export const ARTICLE_TAG = '#ArticleOfTheDay';

/** Enough to be found by, few enough not to look like spam. */
const MAX_SUGGESTED_TAGS = 3;

/** For news from elsewhere. Eyob's own articles have ARTICLE_TAG. */
export const NEWS_TAG = '#articles';

/** Misspellings seen on the channel, in lower case. */
const TAG_CORRECTIONS: Record<string, string> = {
  '#techvibe': CHANNEL_TAG,
  '#techvibes': CHANNEL_TAG,
  '#techavibe': CHANNEL_TAG,
  '#tecvibe': CHANNEL_TAG,
  '#articleoftheday': ARTICLE_TAG,
  '#articleofday': ARTICLE_TAG,
  '#articlesoftheday': ARTICLE_TAG,
  '#artcileoftheday': ARTICLE_TAG,
};

/*
 * Case matters where the word is also plain English: "rust", "react" and
 * "swift" are only technologies when capitalised, and "Go" only next to a word
 * that makes it one.
 */
const TOPICS: [tag: string, pattern: RegExp][] = [
  ['#TypeScript', /\btypescript\b/gi],
  ['#JavaScript', /\bjavascript\b/gi],
  ['#NodeJS', /\bnode\.?js\b/gi],
  ['#NestJS', /\bnest\.?js\b/gi],
  ['#NextJS', /\bnext\.?js\b/gi],
  ['#React', /\bReact(?:\.?js)?\b(?! (?:to|with)\b)/g],
  ['#Bun', /\bBun\b/g],
  ['#Python', /\bpython\b/gi],
  [
    '#Golang',
    /\bgolang\b|\bgoroutines?\b|\bGo (?:code|developers?|modules?|programs?|services?)\b/gi,
  ],
  ['#Rust', /\bRust\b/g],
  ['#Java', /\bJava\b/g],
  ['#PostgreSQL', /\bpostgres(?:ql)?\b/gi],
  ['#Redis', /\bredis\b/gi],
  ['#MongoDB', /\bmongo(?:db)?\b/gi],
  ['#Kafka', /\bkafka\b/gi],
  ['#Docker', /\bdocker\b/gi],
  ['#Kubernetes', /\bkubernetes\b|\bk8s\b/gi],
  ['#Linux', /\blinux\b/gi],
  ['#Git', /\bgit(?:hub)?\b/gi],
  ['#AWS', /\bAWS\b/g],
  ['#GraphQL', /\bgraphql\b/gi],
  ['#API', /\bAPIs?\b/g],
  ['#Microservices', /\bmicro-?services?\b/gi],
  [
    '#SystemDesign',
    /\bsystem design\b|\bconsistent hashing\b|\bload balanc(?:er|ers|ing)\b|\bdistributed systems?\b/gi,
  ],
  ['#Database', /\bdatabases?\b/gi],
  ['#Security', /\b(?:cyber)?security\b|\bvulnerabilit(?:y|ies)\b/gi],
  ['#AI', /\bAI\b|\bartificial intelligence\b/g],
  ['#LLM', /\bLLMs?\b|\blarge language models?\b/gi],
  ['#Telegram', /\btelegram\b/gi],
  ['#OpenSource', /\bopen[- ]source\b/gi],
  ['#Career', /\bcareers?\b|\bjob interviews?\b/gi],
];

/*
 * Only shapes that are secrets and nothing else. A false alarm holds a post
 * back, so "password: hunter2" is deliberately not on the list.
 */
const SECRETS: [name: string, pattern: RegExp][] = [
  [
    'a Telegram bot token',
    /(?<!\d)\d{8,10}:[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])/,
  ],
  [
    'a GitHub token',
    /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{40,})/,
  ],
  ['an AWS access key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['a Google API key', /\bAIza[A-Za-z0-9_-]{35}/],
  ['an AI provider key', /\bsk-(?:[a-z]+-)*[A-Za-z0-9_-]{32,}/],
  ['a Slack token', /\bxox[abprs]-[A-Za-z0-9-]{20,}/],
  ['a private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/],
  [
    'a database password',
    /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|rediss?):\/\/[^\s:@/]*:(?!(?:pass(?:word)?|pwd|secret|x+|\*+|<[^>]*>|\[[^\]]*\]|\$\{?\w+\}?)@)[^\s@/]+@(?!localhost|127\.0\.0\.1)/i,
  ],
];

/** Fixes the spelling and capitals of the channel's own tags. */
export const correctTag = (tag: string): string =>
  TAG_CORRECTIONS[tag.toLowerCase()] ?? tag;

export const isArticle = (text: string): boolean =>
  /^\W*article of the day\b/i.test(text);

/**
 * Tags for a post that came without any.
 *
 * A single mention in passing does not make a topic: the word has to be in the
 * opening lines, or come up again.
 */
export function suggestTopics(text: string): string[] {
  const prose = text.replace(/https?:\/\/\S+/g, ' ');
  const lines = prose.split('\n').filter((line) => line.trim());
  const opening = lines
    .slice(0, isArticle(prose) ? 2 : 1)
    .join('\n')
    .slice(0, 200);

  return TOPICS.map(([tag, pattern]) => ({
    tag,
    inOpening: opening.search(pattern) !== -1,
    mentions: prose.match(pattern)?.length ?? 0,
  }))
    .filter(({ inOpening, mentions }) => inOpening || mentions > 1)
    .sort(
      (a, b) =>
        Number(b.inOpening) - Number(a.inOpening) || b.mentions - a.mentions,
    )
    .slice(0, MAX_SUGGESTED_TAGS)
    .map(({ tag }) => tag);
}

/** Names the kind of secret in the text, never the secret itself. */
export const findSecret = (text: string): string | undefined =>
  SECRETS.find(([, pattern]) => pattern.test(text))?.[0];

export const RULES = [
  'What I do with every new post on @devwitheyob:',
  '',
  '• Add the channel name and #TechVibe at the end, and move your tags there.',
  '• Pick up to three topic tags if you wrote none.',
  '• Correct misspelled channel tags, and remove extra blank lines and spaces.',
  '• Save posts that start with "Article of the day" to the journal. The same article is never saved twice.',
  '• Update the journal when you edit a saved post.',
  '• If a post contains a key, token or password, leave it alone and warn the admin.',
  '',
  'Tags that give me instructions. I remove them from the post:',
  '',
  '#save – save this post to the journal',
  '#skip – do not save it',
  '#gupdate – suggest a grammar fix',
  '#notag – do not add anything at the end',
].join('\n');
