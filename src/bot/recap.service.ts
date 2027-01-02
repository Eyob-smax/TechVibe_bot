import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Markup, Telegraf } from 'telegraf';
import { AiService } from '../ai/ai.service.js';
import { DatabaseService } from '../database/database.service.js';
import { BotService, ChannelPost } from './bot.service.js';
import { StatsService } from './stats.service.js';
import { CHANNEL_URL, communityBotButton } from './utils/menu-buttons.js';
import {
  buildSummaryPromptInput,
  eatSundayWeekKey,
  fallbackOneSentence,
  formatWeeklyRecap,
  isSundayRecapWindow,
  RecapInput,
  recapItemCount,
  sanitizeAiSummary,
} from './utils/recap-format.js';

const CHECK_INTERVAL_MS = 15 * 60 * 1000;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const HTML = {
  parse_mode: 'HTML' as const,
  link_preview_options: { is_disabled: true },
};

const { callback, url } = Markup.button;

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

@Injectable()
export class RecapService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RecapService.name);
  private readonly adminId: number;
  private readonly channelId: string;
  private timer?: NodeJS.Timeout;
  private running = false;
  private readonly posting = new Set<string>();

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly database: DatabaseService,
    private readonly ai: AiService,
    private readonly botService: BotService,
    private readonly stats: StatsService,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
    this.channelId = config.getOrThrow<string>('CHANNEL_ID').trim();
  }

  onModuleInit() {
    // Do NOT run immediately on startup: avoid unsolicited DMs on Sunday restarts or e2e runs.
    this.timer = setInterval(() => {
      void this.runScheduledCheck(new Date());
    }, CHECK_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async runScheduledCheck(now: Date): Promise<boolean> {
    if (this.running || !isSundayRecapWindow(now)) return false;

    const weekKey = eatSundayWeekKey(now);
    this.running = true;
    try {
      const existing = await this.database.weeklyRecap.findUnique({
        where: { weekKey },
        select: { sentToAdminAt: true, postedMessageId: true },
      });
      if (existing?.sentToAdminAt || existing?.postedMessageId) return false;

      const recap = await this.getOrGenerate(weekKey, false);
      if (!recap || recap.itemCount === 0) return false;

      await this.bot.telegram.sendMessage(this.adminId, recap.html, {
        ...HTML,
        ...Markup.inlineKeyboard(this.adminButtons(weekKey, false)),
      });

      await this.database.weeklyRecap.update({
        where: { weekKey },
        data: { sentToAdminAt: now },
      });
      return true;
    } catch (error) {
      this.logger.warn(`Weekly recap check failed: ${errorMessage(error)}`);
      return false;
    } finally {
      this.running = false;
    }
  }

  async getOrGenerate(weekKey: string, forceRegen = false) {
    if (!forceRegen) {
      const cached = await this.database.weeklyRecap.findUnique({
        where: { weekKey },
      });
      if (cached && cached.itemCount > 0) return cached;
    }

    const since = new Date(Date.now() - WEEK_MS);
    const [articles, jobs, resources, newQuestionsCount] = await Promise.all([
      this.database.post.findMany({
        where: { date: { gte: since } },
        orderBy: { date: 'desc' },
        take: 10,
        select: { post: true, post_link: true },
      }),
      this.database.job.findMany({
        where: { createdAt: { gte: since }, status: 'open' },
        orderBy: { createdAt: 'desc' },
        take: 6,
        select: { id: true, title: true, location: true },
      }),
      this.database.resource.findMany({
        where: { createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: { title: true, url: true, category: true },
      }),
      // Only the ones people added: a month's set is loaded all at once.
      this.database.interviewQuestion.count({
        where: { createdAt: { gte: since }, position: null },
      }),
    ]);

    const input: RecapInput = {
      articles,
      jobs,
      resources,
      newQuestionsCount,
      botUsername: this.bot.botInfo?.username,
    };
    const itemCount = recapItemCount(input);
    if (itemCount === 0) return null;

    let summary: string | undefined;
    try {
      const raw = await this.ai.summarizeWeek(buildSummaryPromptInput(input));
      summary = sanitizeAiSummary(raw);
    } catch (error) {
      this.logger.warn(
        `AI weekly summary failed, using fallback: ${errorMessage(error)}`,
      );
    }
    const finalSummary = summary ?? fallbackOneSentence(input);
    const html = formatWeeklyRecap(input, finalSummary);

    return this.database.weeklyRecap.upsert({
      where: { weekKey },
      create: { weekKey, summary: finalSummary, html, itemCount },
      update: { summary: finalSummary, html, itemCount },
    });
  }

  async sendRecap(ctx: Context, forceRegen = false) {
    const weekKey = eatSundayWeekKey(new Date());
    const isAdmin = ctx.from?.id === this.adminId;

    if (isAdmin) {
      const recap = await this.getOrGenerate(weekKey, forceRegen);
      if (!recap) {
        await ctx.reply(
          'Nothing new in the last 7 days yet (no articles, open jobs, resources, or quizzes).',
          Markup.inlineKeyboard([[url('📢 Open the channel', CHANNEL_URL)]]),
        );
        return;
      }
      await ctx.reply(recap.html, {
        ...HTML,
        ...Markup.inlineKeyboard(
          this.adminButtons(weekKey, recap.postedMessageId !== null),
        ),
      });
      return;
    }

    const latest =
      (await this.database.weeklyRecap.findFirst({
        where: { itemCount: { gt: 0 } },
        orderBy: { weekKey: 'desc' },
      })) ?? (await this.getOrGenerate(weekKey, false));

    if (!latest) {
      await ctx.reply(
        'No weekly recap is available yet. Check back Sunday evening!',
        Markup.inlineKeyboard([[url('📢 Open the channel', CHANNEL_URL)]]),
      );
      return;
    }

    await ctx.reply(latest.html, {
      ...HTML,
      ...Markup.inlineKeyboard([[url('📢 Open the channel', CHANNEL_URL)]]),
    });
  }

  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    if (!data.startsWith('recap:')) return false;

    if (query?.from.id !== this.adminId) {
      await ctx.answerCbQuery();
      return true;
    }

    const match = /^recap:(post|regen|discard):(\d{4}-\d{2}-\d{2})$/.exec(data);
    if (!match) {
      await ctx.answerCbQuery();
      return true;
    }

    const [, action, weekKey] = match;
    if (action === 'discard') {
      await ctx.deleteMessage().catch(() => undefined);
      await ctx.answerCbQuery('Discarded.');
      return true;
    }

    if (action === 'regen') {
      const recap = await this.getOrGenerate(weekKey, true);
      if (!recap) {
        await ctx.answerCbQuery('Nothing new in the last 7 days.', {
          show_alert: true,
        });
        return true;
      }
      try {
        await ctx.editMessageText(recap.html, {
          ...HTML,
          ...Markup.inlineKeyboard(
            this.adminButtons(weekKey, recap.postedMessageId !== null),
          ),
        });
        await ctx.answerCbQuery('Regenerated!');
      } catch (error) {
        if (/message is not modified/i.test(errorMessage(error))) {
          await ctx.answerCbQuery('Already up to date.');
          return true;
        }
        throw error;
      }
      return true;
    }

    await this.postToChannel(ctx, weekKey);
    return true;
  }

  private async postToChannel(ctx: Context, weekKey: string) {
    if (this.posting.has(weekKey)) {
      await ctx.answerCbQuery();
      return;
    }
    this.posting.add(weekKey);
    try {
      const recap = await this.database.weeklyRecap.findUnique({
        where: { weekKey },
      });
      if (!recap) {
        await ctx.answerCbQuery('Recap not found.', { show_alert: true });
        return;
      }
      if (recap.postedMessageId !== null) {
        await ctx.answerCbQuery('Already posted to channel.');
        return;
      }

      const botBtn = communityBotButton(ctx.botInfo?.username);
      const sent = (await this.bot.telegram.sendMessage(
        this.channelId,
        recap.html,
        {
          ...HTML,
          ...(botBtn ? Markup.inlineKeyboard([[botBtn]]) : {}),
        },
      )) as unknown as ChannelPost;

      await this.database.weeklyRecap.update({
        where: { weekKey },
        data: { postedMessageId: sent.message_id },
      });

      this.stats.track('recap_posted');
      this.logger.log(
        `[Audit] action=recap.post week=${weekKey} messageId=${sent.message_id}`,
      );
      await ctx.editMessageReplyMarkup(undefined).catch(() => undefined);
      await ctx.answerCbQuery('Posted to channel!');
      await ctx.reply(
        `📣 Posted weekly recap: ${this.botService.linkTo(sent)}`,
      );
    } catch (error) {
      this.logger.error(`Could not post weekly recap: ${errorMessage(error)}`);
      await ctx.answerCbQuery('Failed to post. Try again.');
    } finally {
      this.posting.delete(weekKey);
    }
  }

  private adminButtons(weekKey: string, alreadyPosted: boolean) {
    return [
      ...(alreadyPosted
        ? []
        : [[callback('📣 Post to channel', `recap:post:${weekKey}`)]]),
      [
        callback('🔄 Regenerate', `recap:regen:${weekKey}`),
        callback('🗑️ Discard', `recap:discard:${weekKey}`),
      ],
    ];
  }
}
