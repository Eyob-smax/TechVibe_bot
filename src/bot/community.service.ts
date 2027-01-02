import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Markup, Telegraf } from 'telegraf';
import { DatabaseService } from '../database/database.service.js';
import { ChannelInfoService } from './channel-info.service.js';
import { DraftsService } from './drafts.service.js';
import {
  communityText,
  type Contributor,
  monthKey,
  monthlyThanksText,
  monthRange,
  previousMonth,
  rankContributors,
} from './utils/community-format.js';
import { EAT_OFFSET_MS } from './utils/dates.js';

const CHECK_INTERVAL_MS = 30 * 60 * 1000;
const TOP = 10;
const HTML = {
  parse_mode: 'HTML' as const,
  link_preview_options: { is_disabled: true },
};

const { callback } = Markup.button;

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Who is here, who shares things, and thanking them. */
@Injectable()
export class CommunityService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CommunityService.name);
  private readonly adminId: number;
  private timer?: NodeJS.Timeout;

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly database: DatabaseService,
    private readonly channel: ChannelInfoService,
    private readonly drafts: DraftsService,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
  }

  onModuleInit() {
    this.timer = setInterval(
      () => void this.prepareMonthlyThanks(new Date()),
      CHECK_INTERVAL_MS,
    );
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async sendCommunity(ctx: Context) {
    const approved = { status: 'approved' };
    const [
      subscribers,
      people,
      names,
      contributions,
      openJobs,
      applications,
      resources,
      questions,
      articles,
      top,
    ] = await Promise.all([
      this.channel.subscribers(),
      this.database.botSubscriber.count(),
      // Older contributions have only a name, newer ones also an id.
      this.database.pendingSubmission.findMany({
        where: approved,
        select: { submitterId: true, contributor: true },
      }),
      this.database.pendingSubmission.count({ where: approved }),
      this.database.job.count({ where: { status: 'open' } }),
      this.database.jobApplication.count(),
      this.database.resource.count(),
      this.database.interviewQuestion.count(),
      this.database.post.count(),
      this.contributors(),
    ]);
    const contributors = new Set(
      names.map((one) => one.contributor ?? String(one.submitterId)),
    ).size;
    await ctx.reply(
      communityText(
        {
          subscribers,
          people,
          contributors,
          contributions,
          openJobs,
          applications,
          resources,
          questions,
          articles,
        },
        top.slice(0, 5),
      ),
      {
        ...HTML,
        ...Markup.inlineKeyboard([
          [
            callback('💼 Share a job', 'job:submit'),
            callback('📚 Share a resource', 'res:add'),
          ],
        ]),
      },
    );
  }

  /** People who agreed to be named, with what they shared. */
  private async contributors(range?: {
    from: Date;
    to: Date;
  }): Promise<Contributor[]> {
    const agreed = await this.database.botSubscriber.findMany({
      where: { showName: true },
      select: { userId: true },
    });
    if (agreed.length === 0) return [];
    const rows = await this.database.pendingSubmission.findMany({
      where: {
        status: 'approved',
        contributor: { not: null },
        submitterId: { in: agreed.map(({ userId }) => userId) },
        ...(range ? { createdAt: { gte: range.from, lt: range.to } } : {}),
      },
      orderBy: { createdAt: 'asc' },
      select: { submitterId: true, contributor: true, kind: true },
    });
    return rankContributors(
      rows.map((row) => ({
        userId: row.submitterId!,
        name: row.contributor!,
        kind: row.kind,
      })),
    );
  }

  /** Asks once, after something they shared went live. */
  async askToShowName(userId: number) {
    if (userId === this.adminId) return;
    try {
      const known = await this.database.botSubscriber.findUnique({
        where: { userId: BigInt(userId) },
        select: { showName: true },
      });
      if (typeof known?.showName === 'boolean') return;
      await this.bot.telegram.sendMessage(
        userId,
        '🏆 May I thank you by name? It would be in the monthly thank-you post on the channel and in the list of top contributors here. You can change this anytime with /thanks.',
        Markup.inlineKeyboard([
          [
            callback('✅ Yes, show my name', 'thanks:yes'),
            callback('No, thank you', 'thanks:no'),
          ],
        ]),
      );
    } catch (error) {
      this.logger.warn(`Could not ask about the name: ${errorMessage(error)}`);
    }
  }

  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    if (data === 'menu:community') {
      await ctx.answerCbQuery();
      await this.sendCommunity(ctx);
      return true;
    }
    if (data !== 'thanks:yes' && data !== 'thanks:no') return false;
    const showName = data === 'thanks:yes';
    const userId = BigInt(ctx.from?.id ?? 0);
    await this.database.botSubscriber.upsert({
      where: { userId },
      create: { userId, showName },
      update: { showName },
    });
    await ctx.answerCbQuery();
    await ctx.editMessageText(
      showName
        ? '🏆 Good, I will thank you by name. Change it anytime with /thanks.'
        : 'Good, your name stays private. Change it anytime with /thanks.',
    );
    return true;
  }

  /** For the admin this month's post so far; for others, their choice. */
  async handleThanksCommand(ctx: Context) {
    if (ctx.from?.id === this.adminId) {
      if (!(await this.sendThanksDraft(monthKey(new Date())))) {
        await ctx.reply(
          'Nobody to thank by name this month yet. People are asked if they agree after something they shared goes live.',
        );
      }
      return;
    }
    const known = await this.database.botSubscriber.findUnique({
      where: { userId: BigInt(ctx.from?.id ?? 0) },
      select: { showName: true },
    });
    await ctx.reply(
      `When something you shared goes live, I can thank you by name on the channel and in the list of top contributors.\n\nNow: ${known?.showName ? 'your name is shown.' : 'your name is private.'}`,
      Markup.inlineKeyboard([
        [
          callback('✅ Show my name', 'thanks:yes'),
          callback('🔒 Keep it private', 'thanks:no'),
        ],
      ]),
    );
  }

  /** In the first days of a month, gives the admin last month's post. */
  async prepareMonthlyThanks(now: Date): Promise<boolean> {
    const local = new Date(now.getTime() + EAT_OFFSET_MS);
    if (local.getUTCDate() > 3) return false;
    if (local.getUTCHours() < 9 || local.getUTCHours() >= 21) return false;
    const month = previousMonth(now);
    try {
      const { count } = await this.database.monthlyThanks.createMany({
        data: [{ month }],
        skipDuplicates: true,
      });
      if (count === 0) return false;
      try {
        return await this.sendThanksDraft(month);
      } catch (error) {
        // Not sent, so the next check may try again.
        await this.database.monthlyThanks.deleteMany({ where: { month } });
        throw error;
      }
    } catch (error) {
      this.logger.warn(`Monthly thanks not sent: ${errorMessage(error)}`);
      return false;
    }
  }

  private async sendThanksDraft(month: string): Promise<boolean> {
    const people = (await this.contributors(monthRange(month))).slice(0, TOP);
    if (people.length === 0) return false;
    await this.bot.telegram.sendMessage(
      this.adminId,
      monthlyThanksText(month, people),
      this.drafts.reviewButtons(),
    );
    return true;
  }
}
