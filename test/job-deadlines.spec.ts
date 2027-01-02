import { jest } from '@jest/globals';
import {
  isDaytime,
  JobDeadlinesService,
} from '../src/bot/job-deadlines.service.js';

const now = new Date('2027-01-02T09:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

const job = (id: number, more: object) => ({
  id,
  title: `Job ${id}`,
  createdAt: daysAgo(5),
  deadline: null,
  remindedAt: null,
  askedAt: null,
  postedById: null,
  ...more,
});

function setup(jobs: object[]) {
  const sendMessage = jest
    .fn<(id: number, text: string) => Promise<object>>()
    .mockResolvedValue({});
  const closeExpired = jest
    .fn<(job: { id: number }) => Promise<boolean>>()
    .mockResolvedValue(true);
  const update = jest.fn(() => Promise.resolve({}));
  const updateMany = jest
    .fn<() => Promise<{ count: number }>>()
    .mockResolvedValue({ count: 1 });
  const service = new JobDeadlinesService(
    { getOrThrow: () => '42' } as never,
    { telegram: { sendMessage } } as never,
    {
      job: { findMany: () => Promise.resolve(jobs), update, updateMany },
      bookmark: {
        findMany: () => Promise.resolve([{ userId: 5n }, { userId: 6n }]),
      },
      jobApplication: {
        findMany: () => Promise.resolve([{ applicantId: 6n }]),
      },
    } as never,
    { closeExpired } as never,
  );
  return { service, sendMessage, closeExpired, update, updateMany };
}

describe('job deadlines', () => {
  it('closes a job the day after its deadline, not on the day', async () => {
    const { service, closeExpired } = setup([
      job(1, { deadline: '1 Jan 2027' }),
      job(2, { deadline: '2 Jan 2027', remindedAt: now }),
    ]);
    await service.check(now);
    expect(closeExpired.mock.calls.map(([one]) => one.id)).toEqual([1]);
  });

  it('reminds people who saved it and have not applied, once', async () => {
    const { service, sendMessage, updateMany } = setup([
      job(1, { deadline: '3 Jan 2027' }),
      job(2, { deadline: '20 Jan 2027' }),
    ]);
    await service.check(now);
    expect(sendMessage.mock.calls.map(([id]) => id)).toEqual([5]);
    updateMany.mockResolvedValue({ count: 0 });
    await service.check(now);
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it('asks about a job without a deadline after a month, and never closes it', async () => {
    const { service, sendMessage, closeExpired } = setup([
      job(1, { createdAt: daysAgo(31), postedById: 7n }),
      job(2, { createdAt: daysAgo(29), deadline: 'Until filled' }),
      job(3, { createdAt: daysAgo(90), askedAt: daysAgo(10) }),
    ]);
    sendMessage.mockRejectedValueOnce(new Error('blocked'));
    await service.check(now);
    // Whoever posted it cannot be reached, so the admin is asked.
    expect(sendMessage.mock.calls.map(([id]) => id)).toEqual([7, 42]);
    expect(closeExpired).not.toHaveBeenCalled();
  });

  it('is quiet at night', async () => {
    const night = new Date('2027-01-02T20:00:00Z');
    expect(isDaytime(night)).toBe(false);
    const { service, closeExpired } = setup([
      job(1, { deadline: '1 Jan 2027' }),
    ]);
    await service.check(night);
    expect(closeExpired).not.toHaveBeenCalled();
  });
});
