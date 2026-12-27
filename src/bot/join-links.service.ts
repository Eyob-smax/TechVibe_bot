import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Telegraf } from 'telegraf';
import { DatabaseService } from '../database/database.service.js';
import { isChannel } from './utils/channel.js';
import { hasJoined, joinReport } from './utils/join-report.js';

/** Telegram's own limit for the name of an invite link. */
const MAX_NAME_LENGTH = 32;
const WEEK = 7 * 24 * 60 * 60 * 1000;
const NO_PREVIEW = { link_preview_options: { is_disabled: true } };

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** One invite link per place, to see which places bring followers. */
@Injectable()
export class JoinLinksService {
  private readonly logger = new Logger(JoinLinksService.name);
  private readonly channelId: string;

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly database: DatabaseService,
  ) {
    this.channelId = config.getOrThrow<string>('CHANNEL_ID').trim();
  }

  /** `/links` reports, `/links TikTok` makes a link or shows the one there is. */
  async handleCommand(ctx: Context, name: string) {
    try {
      await ctx.reply(
        name ? await this.linkFor(name) : await this.report(),
        NO_PREVIEW,
      );
    } catch (error) {
      this.logger.error(`Join links failed: ${errorMessage(error)}`);
      await ctx.reply(`🚨 That did not work: ${errorMessage(error)}`);
    }
  }

  /** Counts a new follower, without recording who it is. */
  async onChatMember(ctx: Context) {
    const update = ctx.chatMember;
    if (!update || !isChannel(this.channelId, update.chat)) return;
    if (!hasJoined(update.old_chat_member, update.new_chat_member)) return;

    const url = update.invite_link?.invite_link;
    const link = url
      ? await this.database.joinLink.findUnique({ where: { url } })
      : null;
    await this.database.channelJoin.create({
      data: { date: new Date(update.date * 1000), linkId: link?.id },
    });
  }

  private async linkFor(name: string): Promise<string> {
    if (name.length > MAX_NAME_LENGTH) {
      return `That name is too long. Use up to ${MAX_NAME_LENGTH} characters.`;
    }
    const existing = await this.database.joinLink.findFirst({
      where: { name: { equals: name, mode: 'insensitive' } },
    });
    if (existing) return `Your ${existing.name} link:\n${existing.url}`;

    const { invite_link: url } = await this.bot.telegram.createChatInviteLink(
      this.channelId,
      { name },
    );
    await this.database.joinLink.create({ data: { name, url } });
    return `Your new ${name} link:\n${url}\n\nUse it only there. /links shows how many people joined through it.`;
  }

  private async report(): Promise<string> {
    const weekAgo = new Date(Date.now() - WEEK);
    const [links, total, week] = await Promise.all([
      this.database.joinLink.findMany({ orderBy: { createdAt: 'asc' } }),
      this.countByLink(),
      this.countByLink(weekAgo),
    ]);
    if (links.length === 0) {
      return 'You have no join links yet. Send /links and a name to make one, like /links TikTok.';
    }
    const countsFor = (id: number | null) => ({
      week: week.get(id) ?? 0,
      total: total.get(id) ?? 0,
    });
    return joinReport(
      links.map(({ id, name, url }) => ({ name, url, ...countsFor(id) })),
      countsFor(null),
      links[0].createdAt,
    );
  }

  private async countByLink(since?: Date) {
    const rows = await this.database.channelJoin.groupBy({
      by: ['linkId'],
      _count: true,
      where: since ? { date: { gte: since } } : {},
    });
    return new Map(rows.map(({ linkId, _count }) => [linkId, _count]));
  }
}
