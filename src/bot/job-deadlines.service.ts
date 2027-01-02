import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Markup, Telegraf } from 'telegraf';
import { DatabaseService } from '../database/database.service.js';
import { JobsService } from './jobs.service.js';
import {
  DAY_MS,
  EAT_OFFSET_MS,
  formatDate,
  parseDeadline,
} from './utils/dates.js';
import { escapeHtml } from './utils/post-text.js';

const CHECK_INTERVAL_MS = 15 * 60 * 1000;
const REMIND_BEFORE_MS = 2 * DAY_MS;
/** A job without a deadline is asked about this often. */
const ASK_EVERY_MS = 30 * DAY_MS;
const HTML = {
  parse_mode: 'HTML' as const,
  link_preview_options: { is_disabled: true },
};

const { callback } = Markup.button;

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Nobody wants to hear about a job in the middle of the night. */
export const isDaytime = (now: Date) => {
  const hour = new Date(now.getTime() + EAT_OFFSET_MS).getUTCHours();
  return hour >= 9 && hour < 21;
};

/** Closes jobs after their deadline, and reminds people before it. */
@Injectable()
export class JobDeadlinesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobDeadlinesService.name);
  private readonly adminId: number;
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly database: DatabaseService,
    private readonly jobs: JobsService,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
  }

  onModuleInit() {
    this.timer = setInterval(
      () => void this.check(new Date()),
      CHECK_INTERVAL_MS,
    );
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async check(now: Date) {
    if (this.running || !isDaytime(now)) return;
    this.running = true;
    try {
      const open = await this.database.job.findMany({
        where: { status: 'open' },
      });
      for (const job of open) {
        try {
          const until = parseDeadline(job.deadline, job.createdAt);
          if (!until) await this.askIfStillOpen(job, now);
          else if (until < now) await this.jobs.closeExpired(job);
          else if (
            !job.remindedAt &&
            until.getTime() - now.getTime() <= REMIND_BEFORE_MS
          ) {
            await this.remind(job, until, now);
          }
        } catch (error) {
          this.logger.warn(
            `Deadline of job #${job.id} not handled: ${errorMessage(error)}`,
          );
        }
      }
    } catch (error) {
      this.logger.warn(`Deadlines not checked: ${errorMessage(error)}`);
    } finally {
      this.running = false;
    }
  }

  /** Tells people who saved the job, except those who already applied. */
  private async remind(
    job: { id: number; title: string },
    until: Date,
    now: Date,
  ) {
    // Marked first: after a crash, no reminder is better than two.
    const { count } = await this.database.job.updateMany({
      where: { id: job.id, remindedAt: null },
      data: { remindedAt: now },
    });
    if (count === 0) return;
    const [saved, applied] = await Promise.all([
      this.database.bookmark.findMany({
        where: { kind: 'job', itemId: job.id },
        select: { userId: true },
      }),
      this.database.jobApplication.findMany({
        where: { jobId: job.id },
        select: { applicantId: true },
      }),
    ]);
    const done = new Set(applied.map(({ applicantId }) => applicantId));
    for (const { userId } of saved) {
      if (done.has(userId)) continue;
      await this.bot.telegram
        .sendMessage(
          Number(userId),
          `⏰ <b>${escapeHtml(job.title)}</b>, a job you saved, closes soon. The last day to apply is ${formatDate(until)}.`,
          {
            ...HTML,
            ...Markup.inlineKeyboard([
              [callback('Open the job', `job:view:${job.id}`)],
            ]),
          },
        )
        .catch((error) => {
          this.logger.warn(`Reminder not sent: ${errorMessage(error)}`);
        });
    }
  }

  private async askIfStillOpen(
    job: {
      id: number;
      title: string;
      createdAt: Date;
      askedAt: Date | null;
      postedById: bigint | null;
    },
    now: Date,
  ) {
    const last = job.askedAt ?? job.createdAt;
    if (now.getTime() - last.getTime() < ASK_EVERY_MS) return;
    await this.database.job.update({
      where: { id: job.id },
      data: { askedAt: now },
    });
    const ask = (id: number) =>
      this.bot.telegram.sendMessage(
        id,
        `🤔 Is <b>${escapeHtml(job.title)}</b> (Job #${job.id}) still open? It has no clear deadline, so I ask once a month.`,
        {
          ...HTML,
          ...Markup.inlineKeyboard([
            [
              callback('✅ Still open', `job:still:${job.id}`),
              callback('🔒 Close it', `job:close:${job.id}`),
            ],
          ]),
        },
      );
    const posterId = Number(job.postedById ?? this.adminId);
    try {
      await ask(posterId);
    } catch (error) {
      if (posterId === this.adminId) throw error;
      // Whoever posted it is gone, so the admin decides.
      await ask(this.adminId);
    }
  }
}
