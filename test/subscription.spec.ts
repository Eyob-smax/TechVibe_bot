import { jest } from '@jest/globals';
import { ConfigService } from '@nestjs/config';
import type { Context, Telegraf } from 'telegraf';
import { SubscriptionService } from '../src/bot/subscription.service.js';
import type { ChannelInfoService } from '../src/bot/channel-info.service.js';
import type { MenuService } from '../src/bot/menu.service.js';
import type { QuestionsService } from '../src/bot/questions.service.js';
import type { StatsService } from '../src/bot/stats.service.js';

function makeService(requireSubscription?: string) {
  const getChatMember = jest
    .fn<() => Promise<{ status: string }>>()
    .mockResolvedValue({ status: 'left' });
  const config = {
    getOrThrow: () => '@devwitheyob',
    get: (key: string) =>
      key === 'REQUIRE_SUBSCRIPTION' ? requireSubscription : undefined,
  } as unknown as ConfigService;
  const bot = { telegram: { getChatMember } } as unknown as Telegraf;
  const channel = {
    latestPosts: () => Promise.resolve([]),
  } as unknown as ChannelInfoService;
  const menu = {} as MenuService;
  const questions = { isAdmin: () => false } as unknown as QuestionsService;
  const stats = {
    trackFrom: jest.fn(),
    track: jest.fn(),
  } as unknown as StatsService;

  const service = new SubscriptionService(
    config,
    bot,
    channel,
    menu,
    questions,
    stats,
  );
  return { service, getChatMember };
}

const privateCtx = () =>
  ({
    chat: { type: 'private' },
    from: { id: 999 },
    message: { text: 'hello' },
    replyWithHTML: jest
      .fn<() => Promise<undefined>>()
      .mockResolvedValue(undefined),
  }) as unknown as Context;

describe('SubscriptionService', () => {
  it('allows non-subscribers by default when REQUIRE_SUBSCRIPTION is unset', async () => {
    const { service, getChatMember } = makeService(undefined);
    expect(await service.admit(privateCtx())).toBe(true);
    expect(getChatMember).not.toHaveBeenCalled();
  });

  it('blocks non-subscribers when REQUIRE_SUBSCRIPTION=true', async () => {
    const { service, getChatMember } = makeService('true');
    const ctx = privateCtx();
    expect(await service.admit(ctx)).toBe(false);
    expect(getChatMember).toHaveBeenCalledTimes(1);
    expect(
      (ctx as unknown as { replyWithHTML: jest.Mock }).replyWithHTML,
    ).toHaveBeenCalled();
  });
});
