import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Telegraf } from 'telegraf';
import type { InlineKeyboardButton } from 'telegraf/types';
import { DatabaseService } from '../database/database.service.js';
import type { Screen } from './portfolio/screens.js';
import { formatJobAlert, formatResourceAlert } from './utils/alerts-format.js';
import type { JobRecord } from './utils/jobs-format.js';
import type { ResourceItem } from './utils/resources-format.js';

const MAX_KNOWN = 10_000;
const HTML = {
  parse_mode: 'HTML' as const,
  link_preview_options: { is_disabled: true },
};

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

const isUnreachable = (error: unknown) =>
  /403|forbidden|blocked|chat not found|deactivated/i.test(errorMessage(error));

@Injectable()
export class AlertsService {
  private readonly logger = new Logger(AlertsService.name);
  private readonly adminId: number;
  private readonly known = new Set<number>();

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly database: DatabaseService,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
  }

  /** Remembers a private bot user so they can receive new job/resource alerts. */
  remember(ctx: Context): void {
    if (ctx.chat?.type !== 'private') return;
    const user = ctx.from;
    if (!user || user.is_bot || user.id === this.adminId) return;
    if (this.known.has(user.id)) return;

    if (this.known.size >= MAX_KNOWN) {
      const oldest = this.known.values().next();
      if (!oldest.done) this.known.delete(oldest.value);
    }
    this.known.add(user.id);

    void this.database.botSubscriber
      .upsert({
        where: { userId: BigInt(user.id) },
        create: { userId: BigInt(user.id), alertsEnabled: true },
        update: {},
      })
      .catch((error: unknown) => {
        this.known.delete(user.id);
        this.logger.warn(`Could not save subscriber: ${errorMessage(error)}`);
      });
  }

  async notifyNewResource(item: ResourceItem): Promise<void> {
    await this.broadcast(formatResourceAlert(item));
  }

  async notifyNewJob(
    job: JobRecord & { channelMessageId?: number | null },
  ): Promise<void> {
    await this.broadcast(formatJobAlert(job));
  }

  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    if (data !== 'alert:mute' && data !== 'alert:unmute') return false;

    const userId = ctx.from?.id;
    if (!userId) {
      await ctx.answerCbQuery();
      return true;
    }

    const alertsEnabled = data === 'alert:unmute';
    await this.database.botSubscriber.upsert({
      where: { userId: BigInt(userId) },
      create: { userId: BigInt(userId), alertsEnabled },
      update: { alertsEnabled },
    });
    this.known.add(userId);

    await ctx.answerCbQuery(
      alertsEnabled
        ? '🔔 Alerts re-enabled!'
        : '🔕 New job & resource alerts muted.',
    );

    const msg = query?.message as
      | { reply_markup?: { inline_keyboard?: InlineKeyboardButton[][] } }
      | undefined;
    const keyboard = msg?.reply_markup?.inline_keyboard;
    if (keyboard) {
      const nextKeyboard = keyboard.map((row) =>
        row.map((btn) => {
          if (
            'callback_data' in btn &&
            (btn.callback_data === 'alert:mute' ||
              btn.callback_data === 'alert:unmute')
          ) {
            return {
              ...btn,
              text: alertsEnabled ? '🔕 Mute alerts' : '🔔 Enable alerts',
              callback_data: alertsEnabled ? 'alert:mute' : 'alert:unmute',
            };
          }
          return { ...btn };
        }),
      );
      await ctx
        .editMessageReplyMarkup({ inline_keyboard: nextKeyboard })
        .catch(() => undefined);
    }
    return true;
  }

  private async broadcast(screen: Screen): Promise<void> {
    const recipients = await this.database.botSubscriber.findMany({
      where: { alertsEnabled: true },
      select: { userId: true },
    });
    const targets = recipients
      .map((row) => Number(row.userId))
      .filter((id) => id !== this.adminId);
    if (targets.length === 0) return;

    const pace = targets.length > 10;
    for (const userId of targets) {
      try {
        await this.bot.telegram.sendMessage(userId, screen.text, {
          ...HTML,
          reply_markup: { inline_keyboard: screen.buttons },
        });
      } catch (error) {
        if (isUnreachable(error)) {
          await this.database.botSubscriber
            .updateMany({
              where: { userId: BigInt(userId) },
              data: { alertsEnabled: false },
            })
            .catch(() => undefined);
        } else {
          this.logger.warn(
            `Alert send failed for a subscriber: ${errorMessage(error)}`,
          );
        }
      }
      if (pace) {
        await new Promise((resolve) => setTimeout(resolve, 35));
      }
    }
  }
}
