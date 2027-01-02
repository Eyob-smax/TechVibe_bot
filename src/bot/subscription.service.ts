import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Markup, Telegraf } from 'telegraf';
import { ChannelInfoService } from './channel-info.service.js';
import { MenuService } from './menu.service.js';
import { QuestionsService } from './questions.service.js';
import { StatsService } from './stats.service.js';
import { isChannel } from './utils/channel.js';
import { CHANNEL_URL } from './utils/menu-buttons.js';
import { CHANNEL_MENTION, escapeHtml } from './utils/post-text.js';

const JOINED = 'gate:joined';
/** How long a subscriber is let in without asking Telegram again. */
const REMEMBER_MS = 10 * 60 * 1000;

interface Member {
  status: string;
  is_member?: boolean;
}

const isSubscribed = ({ status, is_member }: Member) =>
  ['creator', 'administrator', 'member'].includes(status) ||
  (status === 'restricted' && is_member === true);

/** Only subscribers of the channel can use the bot in private. */
@Injectable()
export class SubscriptionService {
  private readonly logger = new Logger(SubscriptionService.name);
  private readonly channelId: string;
  private readonly requireSubscription: boolean;
  /** Who is subscribed, and until when to believe it. Only in memory. */
  private readonly subscribed = new Map<number, number>();

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly channel: ChannelInfoService,
    private readonly menu: MenuService,
    private readonly questions: QuestionsService,
    private readonly stats: StatsService,
  ) {
    this.channelId = config.getOrThrow<string>('CHANNEL_ID').trim();
    this.requireSubscription =
      config.get<string>('REQUIRE_SUBSCRIPTION')?.trim().toLowerCase() ===
      'true';
  }

  /** Returns whether the update may go on to the rest of the bot. */
  async admit(ctx: Context): Promise<boolean> {
    if (ctx.chat?.type !== 'private' || !ctx.from) return true;
    if (!ctx.message && !ctx.callbackQuery) return true;

    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : undefined;
    if (data?.startsWith(JOINED)) {
      await this.onJoined(ctx, data);
      return false;
    }
    if (this.questions.isAdmin(ctx)) return true;
    if (!this.requireSubscription) return true;
    if (await this.check(ctx.from.id)) return true;

    if (query) await ctx.answerCbQuery();
    await this.askToJoin(ctx);
    return false;
  }

  /** Forgets someone who left, so the bot stops at once. */
  onChatMember(ctx: Context) {
    const update = ctx.chatMember;
    if (!update || !isChannel(this.channelId, update.chat as never)) return;
    this.subscribed.delete(update.new_chat_member.user.id);
  }

  private async check(userId: number): Promise<boolean> {
    if ((this.subscribed.get(userId) ?? 0) > Date.now()) return true;
    this.subscribed.delete(userId);
    try {
      const member = await this.bot.telegram.getChatMember(
        this.channelId,
        userId,
      );
      if (!isSubscribed(member)) return false;
    } catch (error) {
      // A problem at Telegram must not lock subscribers out.
      this.logger.warn(`Subscription unknown: ${(error as Error).message}`);
      return true;
    }
    if (this.subscribed.size > 1000) {
      const now = Date.now();
      for (const [id, until] of this.subscribed) {
        if (until <= now) this.subscribed.delete(id);
      }
    }
    this.subscribed.set(userId, Date.now() + REMEMBER_MS);
    return true;
  }

  private async askToJoin(ctx: Context) {
    this.stats.trackFrom(ctx, 'gate_hit');
    const posts = await this.channel.latestPosts();
    const text = (ctx.message as { text?: string } | undefined)?.text;
    // After joining, people get what they came for.
    const wanted =
      /^\/(?:start )?(ask|projects|experience|resume|resources|questions|daily|jobs|saved|recap|applications|community|apply-\d+|res-\d+)\b/.exec(
        text ?? '',
      )?.[1];
    await ctx.replyWithHTML(
      [
        `🔒 This bot is for subscribers of ${CHANNEL_MENTION}. Joining is free.`,
        '',
        '1. Press <b>Join the channel</b>',
        '2. Come back and press <b>I joined</b>',
        ...(posts.length
          ? [
              '',
              '<b>The last posts there:</b>',
              ...posts.map(({ preview }) => `• ${escapeHtml(preview)}`),
            ]
          : []),
      ].join('\n'),
      {
        link_preview_options: { is_disabled: true },
        ...Markup.inlineKeyboard([
          [Markup.button.url('📢 Join the channel', CHANNEL_URL)],
          [
            Markup.button.callback(
              '✅ I joined',
              wanted ? `${JOINED}:${wanted}` : JOINED,
            ),
          ],
        ]),
      },
    );
  }

  private async onJoined(ctx: Context, data: string) {
    const admin = this.questions.isAdmin(ctx);
    if (!admin && !(await this.check(ctx.from!.id))) {
      await ctx.answerCbQuery(
        'You are not in the channel yet. Press Join the channel first.',
        { show_alert: true },
      );
      return;
    }
    await ctx.answerCbQuery('Thank you for joining!');
    if (!admin) this.stats.track('gate_joined');
    // The invitation is done. An old message can no longer be deleted.
    await ctx.deleteMessage().catch(() => undefined);
    await this.menu.welcome(ctx);
    await this.menu.openLink(ctx, data.slice(JOINED.length + 1));
  }
}
