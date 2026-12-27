import {
  answerPost,
  answerPrompt,
  inboxMessage,
  MAX_QUESTION_LENGTH,
  questionIn,
} from '../src/bot/utils/question-text.js';

const covered = (
  r: {
    text: string;
    entities: { type: string; offset: number; length: number }[];
  },
  type: string,
) =>
  r.entities
    .filter((e) => e.type === type)
    .map((e) => r.text.slice(e.offset, e.offset + e.length));

describe('anonymous questions', () => {
  const question = 'How did you learn Redis? 😀\nAnd "Go"?';

  it('reads the question back from the inbox message', () => {
    expect(questionIn(inboxMessage(question))).toBe(question);
    expect(questionIn(answerPrompt(question))).toBe(question);
  });

  it('puts the question in a quote above the answer, with the footer', () => {
    const post = answerPost(question, 'By reading the docs')!;
    expect(post.text).toBe(
      `❓ ${question}\n\nBy reading the docs\n\n@devwitheyob\n#TechVibe #sma`,
    );
    expect(covered(post, 'blockquote')).toEqual([`❓ ${question}`]);
  });

  it('reads the question back from a draft, so the answer can be redone', () => {
    expect(questionIn(answerPost(question, 'First try')!)).toBe(question);
  });

  it('keeps the formatting of the answer on the same words', () => {
    const post = answerPost(question, 'See this guide\n#Redis', [
      { type: 'text_link', offset: 9, length: 5, url: 'https://x.dev' },
    ])!;
    expect(covered(post, 'text_link')).toEqual(['guide']);
    expect(post.text.endsWith('\n#TechVibe #sma #Redis')).toBe(true);
  });

  it('does not repeat the tag when the answer already has it', () => {
    const { text } = answerPost(
      'Why?',
      'Because\n@devwitheyob #TechVibe #SMA',
    )!;
    expect(text).toBe('❓ Why?\n\nBecause\n\n@devwitheyob\n#TechVibe #sma');
  });

  it('makes no post from an answer without words', () => {
    expect(answerPost('Why?', '#sma')).toBeUndefined();
  });

  it('finds no question in the other messages the bot sends', () => {
    expect(questionIn({ text: '✅ Saved to your journal' })).toBeUndefined();
    expect(
      questionIn({
        text: 'A quote',
        entities: [{ type: 'blockquote', offset: 0, length: 7 }],
      }),
    ).toBeUndefined();
  });

  it('leaves room for an answer in one post', () => {
    expect(MAX_QUESTION_LENGTH).toBeLessThan(4096 / 2);
  });
});
