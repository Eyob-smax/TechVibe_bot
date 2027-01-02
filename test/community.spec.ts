import {
  communityText,
  monthKey,
  monthlyThanksText,
  monthRange,
  numbersTable,
  previousMonth,
  rankContributors,
} from '../src/bot/utils/community-format.js';

describe('community', () => {
  const people = rankContributors([
    { userId: 1n, name: 'Abebe', kind: 'job' },
    { userId: 2n, name: 'Sara <3', kind: 'job' },
    { userId: 2n, name: '@sara', kind: 'resource' },
    { userId: 2n, name: '@sara', kind: 'resource' },
  ]);

  it('puts the most active people first, under their latest name', () => {
    expect(people.map(({ name }) => name)).toEqual(['@sara', 'Abebe']);
  });

  it('lines numbers up in columns', () => {
    expect(
      numbersTable([
        ['Jobs', 9],
        ['Subscribers', 1224],
      ]),
    ).toBe('Jobs             9\nSubscribers  1,224');
  });

  it('escapes names, and leaves out a number it does not have', () => {
    const text = communityText(
      {
        people: 1,
        contributors: 1,
        contributions: 1,
        openJobs: 1,
        applications: 1,
        resources: 1,
        questions: 1,
        articles: 1,
      },
      [{ name: '<b>x', jobs: 1, resources: 0, questions: 2 }],
    );
    expect(text).toContain('🥇 &lt;b&gt;x: 1 job, 2 questions');
    expect(text).not.toContain('Channel subscribers');
  });

  it('works out months in Addis Ababa', () => {
    // 22:00 UTC on the last day is already the next month there.
    expect(monthKey(new Date('2026-12-31T22:00:00Z'))).toBe('2027-01');
    expect(previousMonth(new Date('2027-01-02T09:00:00Z'))).toBe('2026-12');
    expect(monthRange('2026-12').to.toISOString()).toBe(
      '2026-12-31T21:00:00.000Z',
    );
  });

  it('writes the monthly thank-you', () => {
    const post = monthlyThanksText('2026-12', people);
    expect(post).toContain('shared something in December 2026!');
    expect(post).toContain('🥇 @sara: 1 job, 2 resources');
    expect(post).toMatch(/@devwitheyob\n#TechVibe$/);
  });
});
