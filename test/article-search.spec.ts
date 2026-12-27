import { articleTitle, searchArticles } from '../src/posts/article-search.js';

let day = 0;
const article = (post: string, ...tags: string[]) => ({
  post,
  tags,
  post_link: `https://t.me/devwitheyob/${++day}`,
  date: new Date(Date.UTC(2026, 0, day)),
});

const articles = [
  article(
    'Article of the day\n\nDocker layer caching\n\nIt is fast.',
    '#Docker',
  ),
  article(
    'Article of the day: Consistent Hashing\n\n12 Redis servers.',
    '#SystemDesign',
  ),
  article(
    'Article of the day\n\nJavaScript closures\n\nThey capture.',
    '#JavaScript',
  ),
  article('Article of the day\n\nDocker Compose\n\nMany services.', '#Docker'),
  article(
    'Article of the day\n\nComposite Indexes\n\nOrder matters.',
    '#PostgreSQL',
  ),
  article(
    'Article of the day\n\nEvent loops in Node.js\n\nI maintain it.',
    '#NodeJS',
  ),
];
const search = (query: string) =>
  searchArticles(articles, query).map(({ post }) => articleTitle(post));

describe('article titles', () => {
  it.each([
    ['Article of the day: DRM\n\nHow it works', 'DRM'],
    ['Article Of The Day\n\nAdvanced git\n\nBefore', 'Advanced git'],
    ['Today I learned about hashes.', 'Today I learned about hashes.'],
    [
      `HTTP/3 is not just faster. ${'It changes a lot '.repeat(9)}`,
      'HTTP/3 is not just faster.',
    ],
    ['', 'Untitled'],
  ])('reads %j', (post, title) => {
    expect(articleTitle(post)).toBe(title);
  });

  it('cuts a long line at a word', () => {
    const title = articleTitle('word '.repeat(40));
    expect(title).toMatch(/word…$/);
    expect(title.length).toBeLessThanOrEqual(91);
  });
});

describe('article search', () => {
  it('puts articles about the topic first, newest first', () => {
    expect(search('docker')).toEqual([
      'Docker Compose',
      'Docker layer caching',
    ]);
  });

  it('finds a topic mentioned only in the text', () => {
    expect(search('Redis')).toEqual(['Consistent Hashing']);
  });

  it('prefers articles with all the words', () => {
    expect(search('docker caching')).toEqual(['Docker layer caching']);
  });

  it('understands a question', () => {
    expect(search('How does docker caching work?')).toEqual([
      'Docker layer caching',
    ]);
  });

  it('ignores ordinary sentences', () => {
    const chat = article('Article of the day\n\nThe Pen Test\n\nJust try it.');
    const query = 'read is good and this is just a test😁';
    expect(searchArticles([...articles, chat], query)).toEqual([]);
  });

  it('finds the topic in a long question', () => {
    expect(search('Can you explain to me how docker caching works?')).toEqual([
      'Docker layer caching',
    ]);
  });

  it('matches whole words', () => {
    expect(search('java')).toEqual([]);
    expect(search('AI')).toEqual([]);
  });

  it.each([
    ['system design', 'Consistent Hashing'],
    ['#systemdesign', 'Consistent Hashing'],
    ['index', 'Composite Indexes'],
    ['postgres', 'Composite Indexes'],
    ['nodejs', 'Event loops in Node.js'],
    ['node.js', 'Event loops in Node.js'],
  ])('finds "%s"', (query, title) => {
    expect(search(query)).toEqual([title]);
  });

  it('shows an article that was saved twice once', () => {
    const twice = [...articles, { ...articles[0], post_link: null }];
    expect(searchArticles(twice, 'layer')).toHaveLength(1);
  });

  it('finds nothing for filler words or symbols', () => {
    expect(search('what is this?')).toEqual([]);
    expect(search('hi there')).toEqual([]);
    expect(search('😀 ...')).toEqual([]);
  });
});
