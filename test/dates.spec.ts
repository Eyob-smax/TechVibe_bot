import {
  parseDeadline,
  postedLive,
  postedWhen,
  takePostedLine,
} from '../src/bot/utils/dates.js';

const now = new Date('2027-01-02T09:00:00Z');

describe('when something was posted', () => {
  it.each([
    ['2027-01-02T01:00:00Z', 'today'],
    // 22:00 UTC is already the next day in Addis Ababa.
    ['2027-01-01T22:00:00Z', 'today'],
    ['2027-01-01T12:00:00Z', '1 day ago'],
    ['2026-12-30T12:00:00Z', '3 days ago'],
    ['2026-12-29T12:00:00Z', '29 Dec 2026'],
  ])('%s is %s', (at, words) => {
    expect(postedWhen(new Date(at), now)).toBe(words);
  });

  it('stays right in a channel post, and is a date after three days', () => {
    expect(postedLive(new Date('2027-01-01T12:00:00Z'), now)).toBe(
      '<tg-time unix="1798804800" format="r">1 Jan 2027</tg-time>',
    );
    expect(postedLive(new Date('2026-12-20T12:00:00Z'), now)).toBe(
      '20 Dec 2026',
    );
  });

  it('replaces the line the job app writes', () => {
    expect(takePostedLine('🕒 Posted: 2 days ago\n\nBuild APIs', now)).toEqual({
      details: 'Build APIs',
      postedAt: new Date('2026-12-31T09:00:00Z'),
    });
    const old = takePostedLine('🕒 Posted: 29 Dec 2026\n\nBuild', now);
    expect(postedWhen(old.postedAt!, now)).toBe('29 Dec 2026');
    expect(takePostedLine('Build APIs', now)).toEqual({
      details: 'Build APIs',
    });
  });
});

describe('deadlines', () => {
  const day = (text: string) =>
    parseDeadline(text, now)?.toISOString().slice(0, 10);

  it.each([
    ['15 Jan 2027', '2027-01-15'],
    ['February 9, 2027', '2027-02-09'],
    ['2027-03-01', '2027-03-01'],
    ['25/01/2027', '2027-01-25'],
    ['Apply by 20th of January', '2027-01-20'],
  ])('reads %s', (text, expected) => {
    expect(day(text)).toBe(expected);
  });

  it.each([
    '01/02/2027',
    'Until filled',
    'ASAP',
    '31 Feb 2027',
    'soon',
    '30 Dec',
    '',
  ])('does not guess from "%s"', (text) => {
    expect(day(text)).toBeUndefined();
  });

  it('lasts until the end of the day in Addis Ababa', () => {
    expect(parseDeadline('2 Jan 2027', now)?.toISOString()).toBe(
      '2027-01-02T20:59:59.000Z',
    );
  });
});
