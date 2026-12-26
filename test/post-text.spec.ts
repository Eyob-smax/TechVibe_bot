import {
  parsePost,
  reattachEntities,
  shouldSavePost,
  TextEntity,
  withFooter,
} from '../src/bot/utils/post-text.js';
import { findSecret } from '../src/bot/utils/post-rules.js';

const tag = (text: string, entities: TextEntity[] = []) => {
  const post = parsePost(text, entities);
  return withFooter(post.body, post.footerTags);
};
const FOOTER = '\n\n@devwitheyob\n#TechVibe';
/** The words an entity covers, which is what must survive an edit. */
const covered = (r: { text: string; entities: TextEntity[] }, type: string) =>
  r.entities
    .filter((e) => e.type === type)
    .map((e) => r.text.slice(e.offset, e.offset + e.length));

describe('tagging', () => {
  it('adds the footer to a post without tags', () => {
    expect(tag('Hello').text).toBe(`Hello${FOOTER}`);
  });

  it('gives a photo without a caption just the footer', () => {
    expect(tag('').text).toBe('@devwitheyob\n#TechVibe');
  });

  it('moves tag-only lines to the footer', () => {
    expect(tag('Hello\n\n#Rust #Go').text).toBe(`Hello${FOOTER} #Rust #Go`);
    expect(tag('#Rust\nHello').text).toBe(`Hello${FOOTER} #Rust`);
  });

  it('leaves tags that are part of a sentence', () => {
    expect(tag('I use #Rust daily').text).toBe(`I use #Rust daily${FOOTER}`);
    expect(tag('I love #Rust').text).toBe(`I love #Rust${FOOTER}`);
  });

  it('changes nothing the second time', () => {
    const once = tag('Hello\n#Rust #techvibe').text;
    expect(once).toBe(`Hello${FOOTER} #Rust`);
    expect(tag(once).text).toBe(once);
  });

  it.each([
    'mail me@example.com',
    'see https://x.dev/a#intro',
    "we're #1",
    'C# is fine',
  ])('does not see a tag in "%s"', (text) => {
    expect(parsePost(text).topics).toEqual([]);
    expect(tag(text).text).toBe(`${text}${FOOTER}`);
  });

  it('ignores decorators in code blocks', () => {
    const text = 'Look:\n@Injectable\nclass A {}';
    const pre = [{ type: 'pre', offset: 6, length: 22 }];
    expect(tag(text, pre).text).toBe(`${text}${FOOTER}`);
  });

  it('keeps opaque entities containing a matching tag on the same line', () => {
    const text = '#Rust #Rust';
    const code = [{ type: 'code', offset: 0, length: 5 }];
    expect(tag(text, code).text).toBe(`#Rust #Rust${FOOTER}`);
    expect(covered(tag(text, code), 'code')).toEqual(['#Rust']);
  });

  it('reads tags in other scripts', () => {
    expect(parsePost('ሰላም\n#ኢትዮጵያ').topics).toEqual(['#ኢትዮጵያ']);
  });

  it('hides control tags', () => {
    expect(tag('Hello #save there\n#gupdate').text).toBe(
      `Hello there${FOOTER}`,
    );
    expect(parsePost('Hello #notag').body.text).toBe('Hello');
  });

  it('keeps formatting on the same words when text before it goes', () => {
    const text = '#Rust\n😀 Read this link now\n#Go';
    const result = tag(text, [
      { type: 'hashtag', offset: 0, length: 5 },
      { type: 'text_link', offset: 19, length: 4, url: 'https://x.dev' },
    ]);
    expect(covered(result, 'text_link')).toEqual(['link']);
    expect(covered(result, 'bold')).toEqual(['@devwitheyob']);
    expect(covered(result, 'hashtag')).toEqual([]);
  });
});

describe('channel rules', () => {
  const footerOf = (text: string) => tag(text).text.split('@devwitheyob\n')[1];

  it('corrects misspelled channel tags', () => {
    expect(footerOf('Hello\n#Techavibe #articleofday #Rust')).toBe(
      '#TechVibe #ArticleOfTheDay #Rust',
    );
  });

  it('recognises an article by its first line and saves it', () => {
    const post = parsePost('Article of the Day\n\nConsistent Hashing\nA ring.');
    expect(post.footerTags).toEqual(['#ArticleOfTheDay', '#SystemDesign']);
    expect(shouldSavePost(post)).toBe(true);
    expect(shouldSavePost(parsePost('Article of the day\nx #skip'))).toBe(
      false,
    );
    expect(shouldSavePost(parsePost('My article of the day'))).toBe(false);
  });

  it('picks topics only when none were written', () => {
    expect(footerOf('Redis is fast')).toBe('#TechVibe #Redis');
    expect(footerOf('Redis is fast\n#Caching')).toBe('#TechVibe #Caching');
    expect(footerOf('I use #Rust with Redis')).toBe('#TechVibe');
  });

  it('picks at most three, and ignores a mention in passing', () => {
    const many = 'Docker, Redis, Kafka, Linux and GraphQL';
    expect(parsePost(many).suggestedTags).toHaveLength(3);
    expect(footerOf('My day\nI also opened Docker.')).toBe('#TechVibe');
    expect(footerOf('My day\nDocker broke. I fixed Docker.')).toBe(
      '#TechVibe #Docker',
    );
  });

  it.each([
    'React to this post',
    'My car has rust',
    'Go home early',
    'See https://redis.io/docs',
  ])('finds no topic in "%s"', (text) => {
    expect(parsePost(text).suggestedTags).toEqual([]);
  });

  it('tidies space but not code, and keeps formatting in place', () => {
    const text = 'One  \n\n\n\nTwo\n\n#Go\n\nThree\na  \n\n\nb';
    const pre = { type: 'pre', offset: text.indexOf('a  '), length: 7 };
    const bold = { type: 'bold', offset: text.indexOf('Three'), length: 5 };
    const { body } = parsePost(text, [bold, pre]);
    expect(body.text).toBe('One\n\nTwo\n\nThree\na  \n\n\nb');
    expect(covered(body, 'bold')).toEqual(['Three']);
    expect(covered(body, 'pre')).toEqual(['a  \n\n\nb']);
  });

  it('is stable when it reads its own work', () => {
    const once = tag('Article of the day\n\n\nRedis tips  \nUse it.').text;
    expect(tag(once).text).toBe(once);
    expect(parsePost(once).body.text).toBe(
      'Article of the day\n\nRedis tips\nUse it.',
    );
  });
});

describe('secrets', () => {
  // Built from pieces, so scanners do not mistake this file for a leak.
  it.each([
    ['123456789:' + 'A'.repeat(35), 'a Telegram bot token'],
    ['ghp_' + 'a1'.repeat(18), 'a GitHub token'],
    ['AKIA' + 'ABCD1234'.repeat(2), 'an AWS access key'],
    ['sk-' + 'proj-' + 'a1B2'.repeat(10), 'an AI provider key'],
    ['-----BEGIN RSA ' + 'PRIVATE KEY-----', 'a private key'],
    ['postgres://me:' + 'hunter2@db.example.com/app', 'a database password'],
  ])('spots %s', (text, kind) => {
    expect(findSecret(`Look: ${text} oops`)).toBe(kind);
  });

  it.each([
    'Set BOT_TOKEN in .env',
    'postgres://user:password@host/db',
    'postgres://postgres:dev@localhost:5432/app',
    'The meeting is at 10:30, id 123456789',
    'sk-learn is a library',
  ])('allows "%s"', (text) => {
    expect(findSecret(text)).toBeUndefined();
  });
});

describe('saving', () => {
  const saves = (text: string) => shouldSavePost(parsePost(text));

  it('saves articles and anything marked #save', () => {
    expect(saves('x\n#ArticleOfTheDay')).toBe(true);
    expect(saves('x\n#articleoftheday')).toBe(true);
    expect(saves('x\n#save')).toBe(true);
    expect(saves('x\n#ArticleOfTheDay #skip')).toBe(false);
    expect(saves('x\n#Rust')).toBe(false);
  });

  it('stores topics without branding, controls or mentions', () => {
    expect(parsePost('x\n#Rust #save #rust @someone #TechVibe').topics).toEqual(
      ['#Rust'],
    );
  });
});

it('reattaches formatting to reworded text where the words survive', () => {
  const from = {
    text: 'teh cat like docs',
    entities: [
      { type: 'bold', offset: 0, length: 3 },
      { type: 'text_link', offset: 13, length: 4, url: 'https://x.dev' },
    ],
  };
  const result = reattachEntities(from, 'The cat likes docs');
  expect(covered(result, 'text_link')).toEqual(['docs']);
  expect(covered(result, 'bold')).toEqual([]);
});
