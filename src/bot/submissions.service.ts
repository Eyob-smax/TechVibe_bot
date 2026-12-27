import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Markup, Telegraf } from 'telegraf';
import { DatabaseService } from '../database/database.service.js';
import { ExpectationsService } from './expectations.service.js';
import { AlertsService } from './alerts.service.js';
import type { InterviewQuestionInput } from './utils/interview-question.js';
import { communityBotButton, mainKeyboard } from './utils/menu-buttons.js';
import { escapeHtml } from './utils/post-text.js';
import type { ResourceInput } from './utils/resources-format.js';
import { formatChannelJobPost, JobInput } from './utils/jobs-format.js';
import { contributorFrom } from './utils/stats-format.js';
import {
  findJobSecret,
  findQuestionSecret,
  findResourceSecret,
  formatJobReview,
  formatQuestionReview,
  formatResourceReview,
  parseStoredJob,
  parseStoredQuestion,
  parseStoredResource,
  SubmissionKind,
} from './utils/submissions-format.js';

const MAX_SUBMISSIONS_PER_HOUR = 5;
const HOUR = 60 * 60 * 1000;
const MAX_PENDING_LIST = 5;
const HTML = {
  parse_mode: 'HTML' as const,
  link_preview_options: { is_disabled: true },
};

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

@Injectable()
export class SubmissionsService {
  private readonly logger = new Logger(SubmissionsService.name);
  private readonly adminId: number;
  private readonly channelId: string;
  /** When each user last submitted. Only in memory, and only against flooding. */
  private readonly submitted = new Map<number, number[]>();
  /** Submissions currently being approved/rejected, guarding against double taps. */
  private readonly reviewing = new Set<number>();

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly database: DatabaseService,
    private readonly expectations: ExpectationsService,
    private readonly alerts: AlertsService,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
    this.channelId = config.getOrThrow<string>('CHANNEL_ID').trim();
  }

  async submitResource(ctx: Context, data: ResourceInput) {
    const secret = findResourceSecret(data);
    if (secret) {
      await ctx.reply(
        `🔑 This seems to contain ${secret}, so I did not submit it.`,
      );
      return;
    }
    await this.enqueue(
      ctx,
      'resource',
      data,
      (id, contributor) => formatResourceReview(id, data, contributor),
      '✅ Sent to Eyob for review. Once verified, it will appear in Resources!',
    );
  }

  async submitQuestion(ctx: Context, data: InterviewQuestionInput) {
    const secret = findQuestionSecret(data);
    if (secret) {
      await ctx.reply(
        `🔑 This seems to contain ${secret}, so I did not submit it.`,
      );
      return;
    }
    await this.enqueue(
      ctx,
      'interview_question',
      data,
      (id, contributor) => formatQuestionReview(id, data, contributor),
      '✅ Sent to Eyob for review. Once verified, it will appear in Interview Questions!',
    );
  }

  async submitJob(ctx: Context, data: JobInput) {
    const secret = findJobSecret(data);
    if (secret) {
      await ctx.reply(
        `🔑 This seems to contain ${secret}, so I did not submit it.`,
      );
      return;
    }
    await this.enqueue(
      ctx,
      'job',
      data,
      (id, contributor) => formatJobReview(id, data, contributor),
      '✅ Sent to Eyob for review. Once approved, it will go live in Jobs and on the channel, and applications will be sent to both you and Eyob!',
    );
  }

  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    const match = /^sub:(approve|reject):(\d+)$/.exec(data);
    if (!match) return false;

    if (query?.from.id !== this.adminId) {
      await ctx.answerCbQuery();
      return true;
    }

    const action = match[1];
    const id = Number(match[2]);
    if (this.reviewing.has(id)) {
      await ctx.answerCbQuery('Already being processed.');
      return true;
    }

    this.reviewing.add(id);
    try {
      if (action === 'approve') await this.approve(ctx, id);
      else await this.reject(ctx, id);
    } finally {
      this.reviewing.delete(id);
    }
    return true;
  }

  async handlePendingCommand(ctx: Context) {
    const [total, pending] = await Promise.all([
      this.database.pendingSubmission.count({ where: { status: 'pending' } }),
      this.database.pendingSubmission.findMany({
        where: { status: 'pending' },
        orderBy: { createdAt: 'asc' },
        take: MAX_PENDING_LIST,
      }),
    ]);

    if (total === 0) {
      await ctx.reply('No pending submissions right now.');
      return;
    }

    await ctx.reply(
      `📋 ${total} pending ${total === 1 ? 'submission' : 'submissions'} waiting for review${total > pending.length ? ` (showing oldest ${pending.length})` : ''}:`,
    );
    for (const item of pending) {
      const card = this.formatStoredCard(
        item.id,
        item.kind,
        item.payload,
        item.contributor ?? undefined,
      );
      if (!card) continue;
      await this.sendReviewCard(item.id, card);
    }
  }

  private async enqueue(
    ctx: Context,
    kind: SubmissionKind,
    payload: ResourceInput | InterviewQuestionInput | JobInput,
    formatCard: (id: number, contributor?: string) => string,
    confirmation: string,
  ) {
    const sender = ctx.from?.id ?? 0;
    if (!this.maySubmit(sender)) {
      await ctx.reply(
        `You can send up to ${MAX_SUBMISSIONS_PER_HOUR} submissions an hour. Try again later.`,
      );
      return;
    }

    const contributor = contributorFrom(ctx.from) ?? null;
    const submitterId =
      kind === 'job' && ctx.from?.id ? BigInt(ctx.from.id) : null;
    let createdId: number;
    try {
      const created = await this.database.pendingSubmission.create({
        data: {
          kind,
          payload: payload as object,
          contributor,
          submitterId,
          status: 'pending',
        },
      });
      createdId = created.id;
    } catch (error) {
      this.submitted.get(sender)?.pop();
      this.logger.error(`Could not queue submission: ${errorMessage(error)}`);
      await ctx.reply(
        'I could not save your submission right now. Try again later.',
      );
      return;
    }

    try {
      await this.sendReviewCard(
        createdId,
        formatCard(createdId, contributor ?? undefined),
      );
    } catch (error) {
      this.submitted.get(sender)?.pop();
      await this.database.pendingSubmission
        .deleteMany({ where: { id: createdId } })
        .catch(() => undefined);
      this.logger.error(`Could not deliver submission: ${errorMessage(error)}`);
      await ctx.reply(
        'I could not deliver your submission right now. Try again later.',
      );
      return;
    }

    this.expectations.clear(ctx);
    await ctx.reply(confirmation, mainKeyboard());
  }

  private async approve(ctx: Context, id: number) {
    try {
      const result = await this.database.$transaction(async (tx) => {
        const pending = await tx.pendingSubmission.findUnique({
          where: { id },
        });
        if (!pending || pending.status !== 'pending') {
          return { status: 'already' as const };
        }
        const claimed = await tx.pendingSubmission.updateMany({
          where: { id, status: 'pending' },
          data: { status: 'approved' },
        });
        if (claimed.count === 0) {
          return { status: 'already' as const };
        }

        if (pending.kind === 'resource') {
          const resource = parseStoredResource(pending.payload);
          if (!resource) {
            throw new Error(`Invalid stored resource submission #${id}`);
          }
          const created = await tx.resource.create({
            data: {
              category: resource.category,
              title: resource.title,
              url: resource.url ?? null,
              note: resource.note ?? null,
            },
          });
          return {
            status: 'approved' as const,
            createdId: created.id,
            label: 'Resource',
            summary: resource.title,
            createdResource: created,
            createdJob: undefined,
          };
        }

        if (pending.kind === 'interview_question') {
          const question = parseStoredQuestion(pending.payload);
          if (!question) {
            throw new Error(`Invalid stored question submission #${id}`);
          }
          const created = await tx.interviewQuestion.create({
            data: question,
          });
          return {
            status: 'approved' as const,
            createdId: created.id,
            label: 'Interview question',
            summary: question.question,
            createdResource: undefined,
            createdJob: undefined,
          };
        }

        if (pending.kind === 'job') {
          const job = parseStoredJob(pending.payload);
          if (!job) {
            throw new Error(`Invalid stored job submission #${id}`);
          }
          const created = await tx.job.create({
            data: {
              title: job.title,
              location: job.location,
              details: job.details,
              compensation: job.compensation ?? null,
              deadline: job.deadline ?? null,
              status: 'open',
              postedById: pending.submitterId ?? null,
            },
          });
          return {
            status: 'approved' as const,
            createdId: created.id,
            label: 'Job',
            summary: job.title,
            createdResource: undefined,
            createdJob: created,
          };
        }

        throw new Error(`Unknown submission kind: ${pending.kind}`);
      });

      if (result.status === 'already') {
        await ctx.answerCbQuery('Already reviewed.');
        return;
      }

      let channelMessageId: number | null = null;
      if (result.createdJob) {
        try {
          const username = ctx.botInfo?.username;
          const applyUrl = `https://t.me/${username}?start=apply-${result.createdJob.id}`;
          const botBtn = communityBotButton(username);
          const posted = await this.bot.telegram.sendMessage(
            this.channelId,
            formatChannelJobPost(result.createdJob, username),
            {
              ...HTML,
              ...Markup.inlineKeyboard([
                [Markup.button.url('📄 Apply Now', applyUrl)],
                ...(botBtn ? [[botBtn]] : []),
              ]),
            },
          );
          channelMessageId = posted.message_id;
          await this.database.job.update({
            where: { id: result.createdJob.id },
            data: { channelMessageId: posted.message_id },
          });
        } catch (error) {
          this.logger.warn(
            `Approved job #${result.createdJob.id} but failed to post to channel: ${errorMessage(error)}`,
          );
        }
      }

      this.logger.log(
        `[Audit] action=sub.approve target=${id} label=${result.label} createdId=${result.createdId}`,
      );
      await ctx.answerCbQuery('Approved and published!');
      await ctx.editMessageText(
        `✅ <b>Approved</b> (${result.label} #${result.createdId})\n\n${escapeHtml(result.summary)}`,
        { ...HTML, reply_markup: undefined },
      );

      if (result.createdResource) {
        await this.alerts.notifyNewResource(result.createdResource);
      } else if (result.createdJob) {
        const posterId = result.createdJob.postedById
          ? Number(result.createdJob.postedById)
          : null;
        if (posterId && posterId !== this.adminId) {
          await this.bot.telegram
            .sendMessage(
              posterId,
              `✅ Your job post <b>${escapeHtml(result.createdJob.title)}</b> (Job #${result.createdJob.id}) has been approved and is now live!\n\nNew CV applications will be sent directly to you and Eyob here. Use /applicants ${result.createdJob.id} or /closejob ${result.createdJob.id} anytime.`,
              HTML,
            )
            .catch((error) => {
              this.logger.warn(
                `Could not notify job poster for job #${result.createdJob.id}: ${errorMessage(error)}`,
              );
            });
        }
        await this.alerts.notifyNewJob({
          ...result.createdJob,
          channelMessageId,
        });
      }
    } catch (error) {
      this.logger.error(`Approve failed for #${id}: ${errorMessage(error)}`);
      await ctx.answerCbQuery('Failed to approve. Try again.');
    }
  }

  private async reject(ctx: Context, id: number) {
    try {
      const updated = await this.database.pendingSubmission.updateMany({
        where: { id, status: 'pending' },
        data: { status: 'rejected' },
      });
      if (updated.count === 0) {
        await ctx.answerCbQuery('Already reviewed.');
        return;
      }
      this.logger.log(`[Audit] action=sub.reject target=${id}`);
      await ctx.answerCbQuery('Rejected.');
      await ctx.editMessageText(`❌ <b>Rejected</b> (submission #${id})`, {
        ...HTML,
        reply_markup: undefined,
      });
    } catch (error) {
      this.logger.error(`Reject failed for #${id}: ${errorMessage(error)}`);
      await ctx.answerCbQuery('Failed to reject. Try again.');
    }
  }

  private async sendReviewCard(id: number, html: string) {
    await this.bot.telegram.sendMessage(this.adminId, html, {
      ...HTML,
      ...Markup.inlineKeyboard([
        [
          Markup.button.callback('✅ Approve', `sub:approve:${id}`),
          Markup.button.callback('❌ Reject', `sub:reject:${id}`),
        ],
      ]),
    });
  }

  private formatStoredCard(
    id: number,
    kind: string,
    payload: unknown,
    contributor?: string,
  ): string | undefined {
    if (kind === 'resource') {
      const parsed = parseStoredResource(payload);
      return parsed ? formatResourceReview(id, parsed, contributor) : undefined;
    }
    if (kind === 'interview_question') {
      const parsed = parseStoredQuestion(payload);
      return parsed ? formatQuestionReview(id, parsed, contributor) : undefined;
    }
    if (kind === 'job') {
      const parsed = parseStoredJob(payload);
      return parsed ? formatJobReview(id, parsed, contributor) : undefined;
    }
    return undefined;
  }

  private maySubmit(sender: number): boolean {
    const since = Date.now() - HOUR;
    for (const [id, times] of this.submitted) {
      const recent = times.filter((time) => time > since);
      if (recent.length > 0) this.submitted.set(id, recent);
      else this.submitted.delete(id);
    }
    const times = this.submitted.get(sender) ?? [];
    if (times.length >= MAX_SUBMISSIONS_PER_HOUR) return false;
    this.submitted.set(sender, [...times, Date.now()]);
    return true;
  }
}
