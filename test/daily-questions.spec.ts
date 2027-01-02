import { jest } from '@jest/globals';
import { DailyQuestionsService } from '../src/bot/daily/daily-questions.service.js';
import {
  leaderboardScreen,
  playerName,
  sortRanks,
} from '../src/bot/daily/format.js';
import { DAILY_QUESTIONS, TOPICS } from '../src/bot/daily/questions.js';
import {
  dayOf,
  finishDay,
  placeAnswer,
  streakToday,
  weekStart,
} from '../src/bot/daily/rules.js';

describe('the questions', () => {
  it('are complete, different, and short enough to read', () => {
    expect(DAILY_QUESTIONS.length % 3).toBe(0);
    expect(new Set(DAILY_QUESTIONS.map((one) => one.question)).size).toBe(
      DAILY_QUESTIONS.length,
    );
    for (const one of DAILY_QUESTIONS) {
      expect(Object.keys(TOPICS)).toContain(one.topic);
      expect(new Set([one.right, ...one.wrong]).size).toBe(4);
      expect(one.question.length).toBeLessThanOrEqual(200);
      expect(one.why.length).toBeLessThanOrEqual(260);
      expect(one.source).toMatch(/^https:\/\/github\.com\/[\w./-]+#[\w-]+$/);
    }
  });

  it('do not give the answer away by its place or its length', () => {
    const places = [0, 0, 0, 0];
    let longest = 0;
    DAILY_QUESTIONS.forEach((one, i) => {
      const placed = placeAnswer(one.right, one.wrong, i + 1);
      expect(placed.options[placed.correctOptionId]).toBe(one.right);
      places[placed.correctOptionId]++;
      if (one.wrong.every((other) => other.length < one.right.length)) {
        longest++;
      }
    });
    const quarter = DAILY_QUESTIONS.length / 4;
    for (const count of places) {
      expect(Math.abs(count - quarter)).toBeLessThan(quarter / 2);
    }
    expect(longest).toBeLessThan(DAILY_QUESTIONS.length / 3);
  });
});

describe('streaks', () => {
  const state = {
    streak: 4,
    bestStreak: 9,
    lastDay: '2027-01-04',
    savedOn: null as string | null,
  };

  it('grow by one a day, and start at one', () => {
    expect(finishDay(state, 0, '2027-01-05')).toMatchObject({
      streak: 5,
      bestStreak: 9,
      forgiven: false,
    });
    expect(
      finishDay({ ...state, streak: 0, lastDay: null }, 0, '2027-01-05').streak,
    ).toBe(1);
  });

  it('forgive one missed day a week', () => {
    const saved = finishDay(state, 1, '2027-01-06');
    expect(saved).toMatchObject({
      streak: 5,
      savedOn: '2027-01-06',
      forgiven: true,
    });
    expect(streakToday(saved, 1, '2027-01-08')).toBe(0);
    expect(finishDay(saved, 1, '2027-01-08').streak).toBe(1);
    expect(finishDay(saved, 1, '2027-01-13').streak).toBe(6);
  });

  it('end after two missed days, but the best one stays', () => {
    expect(finishDay(state, 2, '2027-01-07')).toMatchObject({
      streak: 1,
      bestStreak: 9,
    });
  });

  it('use days and weeks in Addis Ababa', () => {
    expect(dayOf(new Date('2027-01-02T20:59:00Z'))).toBe('2027-01-02');
    expect(dayOf(new Date('2027-01-02T21:00:00Z'))).toBe('2027-01-03');
    expect(weekStart('2027-01-03')).toBe('2026-12-28');
    expect(weekStart('2027-01-04')).toBe('2027-01-04');
  });
});

describe('leaderboard', () => {
  const rank = (id: number, correct: number, answered: number) => ({
    userId: BigInt(id),
    name: `P${id}`,
    correct,
    answered,
    streak: 0,
  });

  it('puts more right answers first, then fewer tries', () => {
    const order = sortRanks([rank(1, 5, 9), rank(2, 5, 6), rank(3, 6, 20)]);
    expect(order.map((one) => one.name)).toEqual(['P3', 'P2', 'P1']);
  });

  it('shows ten people, and your own place below', () => {
    const ranks = Array.from({ length: 15 }, (_, i) => rank(i + 1, 20 - i, 30));
    const { text } = leaderboardScreen(ranks, 14n, 'all', true);
    expect(text).toContain('P10:');
    expect(text).not.toContain('P11:');
    expect(text).toContain('You: <b>14. P14');
  });

  it('does not carry advertisements', () => {
    expect(playerName('Join t.me/spam')).toBe('Player');
    expect(playerName('  Sara   M ')).toBe('Sara M');
  });
});

describe('reminders', () => {
  const at = (time: string) => new Date(`2027-01-05T${time}:00+03:00`);
  const player = {
    userId: 5n,
    streak: 4,
    bestStreak: 4,
    lastDay: '2027-01-04',
    savedOn: null,
    lastPlayed: '2027-01-04',
    remindHour: 18,
    remindedOn: '2027-01-04',
    lastCallOn: null,
  };

  function setup(left = 30) {
    const me: Record<string, unknown> = { ...player };
    const sendMessage = jest
      .fn<(id: number, text: string) => Promise<object>>()
      .mockResolvedValue({});
    const unasked = [{ id: 1 }, { id: 2 }, { id: 3 }];
    let picked = false;
    const service = new DailyQuestionsService(
      { getOrThrow: () => '42' } as never,
      { telegram: { sendMessage } } as never,
      {
        interviewQuestion: {
          findMany: ({ where }: { where: { askedOn?: string | null } }) =>
            Promise.resolve(
              where.askedOn === null || (where.askedOn && picked)
                ? unasked
                : [],
            ),
          createMany: () => Promise.resolve({}),
          updateMany: () => {
            picked = true;
            return Promise.resolve({});
          },
          count: () => Promise.resolve(left),
          groupBy: () => Promise.resolve([]),
        },
        quizPlayer: {
          findMany: ({ where }: { where: { remindHour: { lte: number } } }) =>
            Promise.resolve(
              (me.remindHour as number) <= where.remindHour.lte
                ? [{ ...me }]
                : [],
            ),
          update: ({ data }: { data: object }) =>
            Promise.resolve(Object.assign(me, data)),
        },
      } as never,
      {} as never,
    );
    return { service, sendMessage, me };
  }

  it('come once at the chosen hour, and once more before a streak ends', async () => {
    const { service, sendMessage } = setup();
    await service.check(at('17:55'));
    expect(sendMessage).not.toHaveBeenCalled();
    await service.check(at('18:00'));
    await service.check(at('18:05'));
    expect(sendMessage).toHaveBeenCalledTimes(1);
    await service.check(at('21:00'));
    await service.check(at('21:05'));
    expect(sendMessage).toHaveBeenCalledTimes(2);
    expect(sendMessage.mock.calls[1][1]).toContain('ends at midnight');
  });

  it('are not sent at night', async () => {
    const { service, sendMessage } = setup();
    await service.check(at('23:10'));
    await service.check(at('06:00'));
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('stop for someone who blocked the bot', async () => {
    const { service, sendMessage, me } = setup();
    sendMessage.mockRejectedValueOnce({ response: { error_code: 403 } });
    await service.check(at('18:00'));
    expect(me.remindHour).toBeNull();
  });

  it.each([
    [15, '15 daily questions are left'],
    [0, 'have run out'],
  ])('tells the admin when %i are left', async (left, words) => {
    const { service, sendMessage } = setup(left);
    await service.check(at('06:00'));
    await service.check(at('06:05'));
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage.mock.calls[0]).toEqual([
      42,
      expect.stringContaining(words),
    ]);
  });
});
