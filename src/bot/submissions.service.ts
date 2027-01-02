import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Markup, Telegraf } from 'telegraf';
import { DatabaseService } from '../database/database.service.js';
import { ExpectationsService } from './expectations.service.js';
import { AlertsService } from './alerts.service.js';
import { CommunityService } from './community.service.js';
import type { InterviewQuestionInput } from './utils/interview-question.js';
import { mainKeyboard } from './utils/menu-buttons.js';
import { CHANNEL_MENTION, escapeHtml } from './utils/post-text.js';
import type { ResourceInput } from './utils/resources-format.js';
import { JobInput } from './utils/jobs-format.js';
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
  formatFailedAttempt,
  thanksForPublished,
  thanksForSubmitting,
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
  /** When each user last submitted. Only in memory, and only against flooding. */
  private readonly submitted = new Map<number, number[]>();
  /** When a failed attempt of each user was last reported to the admin. */
  private readonly reported = new Map<number, number>();
  /** Submissions currently being approved/rejected, guarding against double taps. */
  private readonly reviewing = new Set<number>();

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly database: DatabaseService,
    private readonly expectations: ExpectationsService,
    private readonly alerts: AlertsService,
    private readonly community: CommunityService,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
  }

  async submitResource(ctx: Context, data: ResourceInput) {
    const secret = findResourceSecret(data);
    if (secret) {
      await ctx.reply(
        `🔑 This seems to contain ${secret}, so I did not submit it.`,
      );
      await this.reportFailedAttempt(
        ctx,
        'resource',
        `it seemed to contain ${secret}`,
      );
      return;
    }
    await this.enqueue(ctx, 'resource', data, (id, name, userId) =>
      formatResourceReview(id, data, name, userId),
    );
  }

  async submitQuestion(ctx: Context, data: InterviewQuestionInput) {
    const secret = findQuestionSecret(data);
    if (secret) {
      await ctx.reply(
        `🔑 This seems to contain ${secret}, so I did not submit it.`,
      );
      await this.reportFailedAttempt(
        ctx,
        'interview_question',
        `it seemed to contain ${secret}`,
      );
      return;
    }
    await this.enqueue(ctx, 'interview_question', data, (id, name, userId) =>
      formatQuestionReview(id, data, name, userId),
    );
  }

  async submitJob(ctx: Context, data: JobInput) {
    const secret = findJobSecret(data);
    if (secret) {
      await ctx.reply(
        `🔑 This seems to contain ${secret}, so I did not submit it.`,
      );
      await this.reportFailedAttempt(
        ctx,
        'job',
        `it seemed to contain ${secret}`,
      );
      return;
    }
    await this.enqueue(ctx, 'job', data, (id, name, userId) =>
      formatJobReview(id, data, name, userId),
    );
  }

  /**
   * Tells the admin who could not get their contribution through, at most once
   * an hour for each person, so that somebody can help them.
   */
  async reportFailedAttempt(
    ctx: Context,
    kind: SubmissionKind,
    problem = 'the format was not right',
  ) {
    const contributor = contributorFrom(ctx.from);
    if (!ctx.from || !contributor || ctx.from.id === this.adminId) return;
    const now = Date.now();
    for (const [id, at] of this.reported) {
      if (now - at > HOUR) this.reported.delete(id);
    }
    if (this.reported.has(ctx.from.id)) return;
    this.reported.set(ctx.from.id, now);
    try {
      await this.bot.telegram.sendMessage(
        this.adminId,
        formatFailedAttempt(kind, contributor, ctx.from.id, problem),
        HTML,
      );
    } catch (error) {
      this.logger.warn(`Attempt not reported: ${errorMessage(error)}`);
    }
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
        item.submitterId ? Number(item.submitterId) : undefined,
      );
      if (!card) continue;
      await this.sendReviewCard(item.id, card);
    }
  }

  private async enqueue(
    ctx: Context,
    kind: SubmissionKind,
    payload: ResourceInput | InterviewQuestionInput | JobInput,
    formatCard: (id: number, contributor?: string, userId?: number) => string,
  ) {
    const sender = ctx.from?.id ?? 0;
    if (!this.maySubmit(sender)) {
      await ctx.reply(
        `You can send up to ${MAX_SUBMISSIONS_PER_HOUR} submissions an hour. Try again later.`,
      );
      return;
    }

    const contributor = contributorFrom(ctx.from) ?? null;
    // Kept to tell them when it goes live.
    const submitterId = ctx.from?.id ? BigInt(ctx.from.id) : null;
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
        formatCard(createdId, contributor ?? undefined, ctx.from?.id),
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
    await ctx.reply(
      thanksForSubmitting(kind, ctx.from?.first_name),
      mainKeyboard(),
    );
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

        const submitterId = pending.submitterId;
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
            kind: 'resource' as const,
            submitterId,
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
            kind: 'interview_question' as const,
            submitterId,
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
              applyUrl: job.applyUrl ?? null,
              postedAt: job.postedAt ? new Date(job.postedAt) : null,
              status: 'open',
              postedById: pending.submitterId ?? null,
            },
          });
          return {
            status: 'approved' as const,
            createdId: created.id,
            label: 'Job',
            kind: 'job' as const,
            submitterId,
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

      this.logger.log(
        `[Audit] action=sub.approve target=${id} label=${result.label} createdId=${result.createdId}`,
      );
      await ctx.answerCbQuery(
        result.createdJob
          ? 'Approved! Choose whether to post to the channel.'
          : 'Approved and published!',
      );
      if (result.createdJob) {
        const createdJob = result.createdJob;
        await ctx.editMessageText(
          `✅ <b>Approved</b> (Job #${createdJob.id})\n\n${escapeHtml(result.summary)}${createdJob.applyUrl ? `\n🔗 ${escapeHtml(createdJob.applyUrl)}` : ''}\n\nWould you like to post this job to ${CHANNEL_MENTION}?`,
          {
            ...HTML,
            ...Markup.inlineKeyboard([
              [
                Markup.button.callback(
                  '📣 Post full job to channel',
                  `job:publish:${createdJob.id}`,
                ),
              ],
              ...(createdJob.applyUrl
                ? [
                    [
                      Markup.button.callback(
                        '🔗 Post full job + link to channel',
                        `job:publish_link:${createdJob.id}`,
                      ),
                    ],
                  ]
                : []),
              [
                Markup.button.callback(
                  '📢 Tease on channel (Check bot)',
                  `job:tease:${createdJob.id}`,
                ),
              ],
              [
                Markup.button.callback(
                  '⏭️ Keep in bot only',
                  `job:ch_keep:${createdJob.id}`,
                ),
              ],
            ]),
          },
        );
      } else if (result.createdResource) {
        await ctx.editMessageText(
          `✅ <b>Approved</b> (${result.label} #${result.createdId})\n\n${escapeHtml(result.summary)}`,
          {
            ...HTML,
            ...Markup.inlineKeyboard([
              [
                Markup.button.callback(
                  '📢 Tease on channel (Check bot)',
                  `res:tease:${result.createdResource.id}`,
                ),
                Markup.button.callback(
                  '🗑️ Delete',
                  `res:del_ask:${result.createdResource.id}`,
                ),
              ],
            ]),
          },
        );
      } else {
        await ctx.editMessageText(
          `✅ <b>Approved</b> (${result.label} #${result.createdId})\n\n${escapeHtml(result.summary)}`,
          { ...HTML, reply_markup: undefined },
        );
      }

      const submitter = Number(result.submitterId ?? 0);
      // Whoever sent a job gets the longer message below.
      if (submitter && submitter !== this.adminId && !result.createdJob) {
        await this.bot.telegram
          .sendMessage(
            submitter,
            thanksForPublished(result.kind, result.summary),
            HTML,
          )
          .catch((error) => {
            this.logger.warn(
              `Could not thank the sender of #${id}: ${errorMessage(error)}`,
            );
          });
      }

      if (submitter) await this.community.askToShowName(submitter);

      if (result.createdResource) {
        await this.alerts.notifyNewResource(result.createdResource);
      } else if (result.createdJob) {
        const createdJob = result.createdJob;
        const posterId = createdJob.postedById
          ? Number(createdJob.postedById)
          : null;
        if (posterId && posterId !== this.adminId) {
          const posterMsg = createdJob.applyUrl
            ? `✅ Your job post <b>${escapeHtml(createdJob.title)}</b> (Job #${createdJob.id}) has been approved and is now live in the bot!\n\nApplicants will be directed to your external application link:\n${escapeHtml(createdJob.applyUrl)}\n\nUse /closejob ${createdJob.id} when the position is filled.\n\nThank you! You are helping someone on the other side, and this is for the whole tech community 💚`
            : `✅ Your job post <b>${escapeHtml(createdJob.title)}</b> (Job #${createdJob.id}) has been approved and is now live in the bot!\n\nNew CV applications will be sent directly to you and Eyob here. Use /applicants ${createdJob.id} or /closejob ${createdJob.id} anytime.\n\nThank you! You are helping someone on the other side, and this is for the whole tech community 💚`;
          await this.bot.telegram
            .sendMessage(posterId, posterMsg, HTML)
            .catch((error) => {
              this.logger.warn(
                `Could not notify job poster for job #${createdJob.id}: ${errorMessage(error)}`,
              );
            });
        }
        await this.alerts.notifyNewJob({
          ...createdJob,
          channelMessageId: null,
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
    userId?: number,
  ): string | undefined {
    if (kind === 'resource') {
      const parsed = parseStoredResource(payload);
      return parsed
        ? formatResourceReview(id, parsed, contributor, userId)
        : undefined;
    }
    if (kind === 'interview_question') {
      const parsed = parseStoredQuestion(payload);
      return parsed
        ? formatQuestionReview(id, parsed, contributor, userId)
        : undefined;
    }
    if (kind === 'job') {
      const parsed = parseStoredJob(payload);
      return parsed
        ? formatJobReview(id, parsed, contributor, userId)
        : undefined;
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
