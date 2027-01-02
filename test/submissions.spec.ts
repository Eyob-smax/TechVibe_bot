import {
  findJobSecret,
  findQuestionSecret,
  findResourceSecret,
  formatJobReview,
  formatQuestionReview,
  formatResourceReview,
  parseStoredJob,
  parseStoredQuestion,
  parseStoredResource,
  contributorLink,
  thanksForPublished,
  thanksForSubmitting,
} from '../src/bot/utils/submissions-format.js';

describe('thanking contributors', () => {
  it('thanks by name and says what happens next', () => {
    const text = thanksForSubmitting('job', 'Selam');
    expect(text).toContain(
      'Thank you, Selam! You are helping someone on the other side',
    );
    expect(text).toContain('your job will appear in Jobs');
    expect(thanksForSubmitting('resource')).toContain('Thank you!');
  });

  it('links to people without a username and escapes names', () => {
    expect(contributorLink('@abebe_dev', 5)).toBe(
      '<a href="tg://user?id=5">@abebe_dev</a>',
    );
    expect(contributorLink('<b>', 5)).toBe(
      '<a href="tg://user?id=5">&lt;b&gt;</a> (no username)',
    );
    expect(contributorLink('Abebe')).toBe('Abebe');
  });

  it('escapes the title of what went live', () => {
    expect(thanksForPublished('interview_question', 'a < b')).toContain(
      'Your interview question is approved and will be one of the daily questions soon:\n\n<b>a &lt; b</b>',
    );
  });
});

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

  it('formats, checks secrets, and parses job submissions', () => {
    const token = 'ghp_' + 'a1'.repeat(18);
    expect(
      findJobSecret({
        title: 'Backend Dev',
        location: 'Remote',
        details: `Token ${token}`,
      }),
    ).toBe('a GitHub token');
    expect(
      findJobSecret({
        title: 'Backend Dev',
        location: 'Remote',
        details: 'Build APIs',
        applyUrl: `https://example.com/?token=${token}`,
      }),
    ).toBe('a GitHub token');

    const html = formatJobReview(
      9,
      {
        title: 'React <Dev>',
        location: 'Addis',
        details: 'Build UI & APIs',
        compensation: 'Paid',
        deadline: 'Jan 20',
        applyUrl: 'https://jobs.example.com/react?ref=tv',
      },
      '@selam_dev',
    );
    expect(html).toContain('Job submission #9');
    expect(html).toContain('<b>From:</b> @selam_dev');
    expect(html).toContain('React &lt;Dev&gt;');
    expect(html).toContain('Build UI &amp; APIs');
    expect(html).toContain('Paid');
    expect(html).toContain('Jan 20');
    expect(html).toContain(
      '<b>Apply link:</b> https://jobs.example.com/react?ref=tv',
    );

    expect(
      parseStoredJob({
        title: 'Frontend Dev',
        location: 'Remote',
        details: 'Build React UI',
        compensation: 'Paid',
        applyUrl: 'https://jobs.example.com/fe',
      }),
    ).toEqual({
      title: 'Frontend Dev',
      location: 'Remote',
      details: 'Build React UI',
      compensation: 'Paid',
      deadline: undefined,
      applyUrl: 'https://jobs.example.com/fe',
    });
    expect(parseStoredJob({ title: 'Only title' })).toBeUndefined();
  });
});
