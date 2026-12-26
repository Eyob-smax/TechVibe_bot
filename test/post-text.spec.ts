import {
  parsePost,
  reattachEntities,
  shouldSavePost,
  TextEntity,
  withFooter,
} from '../src/bot/utils/post-text.js';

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
