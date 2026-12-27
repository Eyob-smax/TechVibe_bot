import {
  findQuestionSecret,
  findResourceSecret,
  formatQuestionReview,
  formatResourceReview,
  parseStoredQuestion,
  parseStoredResource,
} from '../src/bot/utils/submissions-format.js';

describe('submissions format and validation', () => {
  it('formats a resource review card and escapes HTML', () => {
    const html = formatResourceReview(
      7,
      {
        category: 'books',
        title: 'Systems <101>',
        url: 'https://example.com/?a=1&b=2',
        note: 'Good & practical',
      },
      '@abebe_dev',
    );
    expect(html).toContain('Resource submission #7');
    expect(html).toContain('<b>From:</b> @abebe_dev');
    expect(html).toContain('📚 Books');
    expect(html).toContain('Systems &lt;101&gt;');
    expect(html).toContain('https://example.com/?a=1&amp;b=2');
    expect(html).toContain('Good &amp; practical');
  });

  it('formats a question review card marking only the right option', () => {
    const html = formatQuestionReview(
      3,
      {
        question: 'Which method is <b>not</b> idempotent?',
        options: ['GET', 'POST', 'DELETE'],
        correctOptionId: 1,
        explanation: 'POST & side effects',
      },
      'Abebe',
    );
    expect(html).toContain('Interview question submission #3');
    expect(html).toContain('<b>From:</b> Abebe');
    expect(html).toContain('&lt;b&gt;not&lt;/b&gt;');
    expect(html).toContain('• GET');
    expect(html).toContain('✅ POST');
    expect(html).toContain('• DELETE');
    expect(html).toContain('POST &amp; side effects');
  });

  it('detects secrets in resource and question submissions', () => {
    const token = 'ghp_' + 'a1'.repeat(18);
    expect(
      findResourceSecret({
        category: 'links',
        title: 'Tool',
        note: `use ${token}`,
      }),
    ).toBe('a GitHub token');
    expect(
      findQuestionSecret({
        question: 'Q?',
        options: ['A', token],
        correctOptionId: 0,
      }),
    ).toBe('a GitHub token');
    expect(
      findResourceSecret({
        category: 'books',
        title: 'DDIA',
        url: 'https://dataintensive.net',
      }),
    ).toBeUndefined();
  });

  it('validates stored JSON payloads safely before publishing', () => {
    expect(
      parseStoredResource({
        category: 'video',
        title: 'Event Loop',
        url: 'https://youtu.be/abc',
      }),
    ).toEqual({
      category: 'videos',
      title: 'Event Loop',
      url: 'https://youtu.be/abc',
    });
    expect(
      parseStoredResource({ category: 'bad', title: 'X' }),
    ).toBeUndefined();
    expect(parseStoredResource(null)).toBeUndefined();

    expect(
      parseStoredQuestion({
        question: 'Q?',
        options: ['A', 'B'],
        correctOptionId: 1,
        explanation: 'Because',
      }),
    ).toEqual({
      question: 'Q?',
      options: ['A', 'B'],
      correctOptionId: 1,
      explanation: 'Because',
    });
    expect(
      parseStoredQuestion({
        question: 'Q?',
        options: ['A', 'B'],
        correctOptionId: 5,
      }),
    ).toBeUndefined();
  });
});
