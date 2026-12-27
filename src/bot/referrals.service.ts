import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Markup, Telegraf } from 'telegraf';
import { DatabaseService } from '../database/database.service.js';
import { StatsService } from './stats.service.js';
import { isChannel } from './utils/channel.js';
import {
  FREE_PREVIEW_COUNT,
  hashInvitedUser,
  REQUIRED_INVITES,
} from './utils/interview-question.js';
import { hasJoined } from './utils/join-report.js';

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

@Injectable()
export class ReferralsService {
  private readonly logger = new Logger(ReferralsService.name);
  private readonly channelId: string;

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly database: DatabaseService,
    private readonly stats: StatsService,
  ) {
    this.channelId = config.getOrThrow<string>('CHANNEL_ID').trim();
  }

  async inviteCount(userId: number): Promise<number> {
    const referral = await this.database.referral.findUnique({
      where: { userId: BigInt(userId) },
      select: { _count: { select: { joins: true } } },
    });
    return referral?._count.joins ?? 0;
  }

  async getOrCreateInvite(
    userId: number,
  ): Promise<{ inviteUrl: string; count: number }> {
    const existing = await this.database.referral.findUnique({
      where: { userId: BigInt(userId) },
      select: { inviteUrl: true, _count: { select: { joins: true } } },
    });
    if (existing) {
      return { inviteUrl: existing.inviteUrl, count: existing._count.joins };
    }

    const { invite_link: inviteUrl } =
      await this.bot.telegram.createChatInviteLink(this.channelId, {
        name: `ref-${userId}`,
      });
    const created = await this.database.referral.create({
      data: { userId: BigInt(userId), inviteUrl },
      select: { inviteUrl: true },
    });
    return { inviteUrl: created.inviteUrl, count: 0 };
  }

  async onChatMember(ctx: Context) {
    const update = ctx.chatMember;
    if (!update || !isChannel(this.channelId, update.chat)) return;
    if (!hasJoined(update.old_chat_member, update.new_chat_member)) return;

    const url = update.invite_link?.invite_link;
    if (!url) return;

    const referral = await this.database.referral.findUnique({
      where: { inviteUrl: url },
    });
    if (!referral) return;

    const invitedUserId = update.new_chat_member.user.id;
    // Self-invites do not count.
    if (BigInt(invitedUserId) === referral.userId) return;

    const invitedHash = hashInvitedUser(invitedUserId);
    const already = await this.database.referralJoin.findUnique({
      where: { invitedHash },
      select: { id: true },
    });
    if (already) return;

    try {
      await this.database.referralJoin.create({
        data: { referralId: referral.id, invitedHash },
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === 'P2002') return;
      throw error;
    }

    const count = await this.database.referralJoin.count({
      where: { referralId: referral.id },
    });
    if (count === REQUIRED_INVITES) {
      this.stats.track('referral_unlock');
      try {
        await this.bot.telegram.sendMessage(
          Number(referral.userId),
          `🎉 ${REQUIRED_INVITES} friends joined through your link! All Interview Questions are now unlocked.`,
          Markup.inlineKeyboard([
            Markup.button.callback(
              '▶️ Continue Interview Questions',
              `iq:q:${FREE_PREVIEW_COUNT}`,
            ),
          ]),
        );
      } catch (error) {
        this.logger.warn(
          `Could not notify referrer about unlock: ${errorMessage(error)}`,
        );
      }
    }
  }
}
