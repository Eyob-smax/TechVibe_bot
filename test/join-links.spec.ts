import { isChannel } from '../src/bot/utils/channel.js';
import { hasJoined, joinReport } from '../src/bot/utils/join-report.js';

const member = (status: string, is_member?: boolean) => ({ status, is_member });

describe('join links', () => {
  it.each([
    ['left', 'member', true],
    ['kicked', 'member', true],
    ['member', 'left', false],
    ['member', 'administrator', false],
    ['left', 'kicked', false],
  ])('%s to %s: joined is %s', (before, after, joined) => {
    expect(hasJoined(member(before), member(after))).toBe(joined);
  });

  it('knows a restricted person may be in or out', () => {
    expect(hasJoined(member('left'), member('restricted', true))).toBe(true);
    expect(hasJoined(member('left'), member('restricted', false))).toBe(false);
    expect(hasJoined(member('restricted', true), member('member'))).toBe(false);
  });

  it('reports the busiest link first', () => {
    const text = joinReport(
      [
        { name: 'LinkedIn', url: 'https://t.me/+a', week: 1, total: 2 },
        { name: 'TikTok', url: 'https://t.me/+b', week: 4, total: 9 },
      ],
      { week: 3, total: 5 },
      new Date('2026-12-27T09:00:00Z'),
    );
    expect(text).toContain('since 27 December 2026');
    expect(text.indexOf('TikTok: 4 this week, 9 in total')).toBeLessThan(
      text.indexOf('LinkedIn: 1 this week, 2 in total'),
    );
    expect(text).toContain('Without one of these links: 3 this week');
  });

  it('recognises the channel by name or id', () => {
    const chat = { id: -1001, username: 'devWithEyob' };
    expect(isChannel('@devwitheyob', chat)).toBe(true);
    expect(isChannel('-1001', chat)).toBe(true);
    expect(isChannel('@devwitheyob', { id: -1001 })).toBe(false);
  });
});
