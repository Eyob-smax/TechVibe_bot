import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Markup, Telegraf } from 'telegraf';
import { DatabaseService } from '../database/database.service.js';
import { ExpectationsService } from './expectations.service.js';
import { QuestionsService } from './questions.service.js';
import { StatsService } from './stats.service.js';
import { BookmarksService } from './bookmarks.service.js';
import { SubmissionsService } from './submissions.service.js';
import { AlertsService } from './alerts.service.js';
import { CreateJobDto } from './dto/jobs.dto.js';
import { bookmarkButtonLabel } from './utils/bookmarks-format.js';
import {
  ApplicationRecord,
  applicationRecipientIds,
  formatApplicantDecision,
  formatApplicationCaption,
  formatChannelJobClosed,
  formatChannelJobPost,
  formatChannelJobPostWithLink,
  formatChannelJobTeaser,
  formatChannelOpenJobsTeaser,
  formatJobCard,
  formatNotChosen,
  formatPositionFilled,
  isExternalJob,
  JobInput,
  JobKind,
  JobRecord,
  jobKindOf,
  jobShareUrl,
  jobsHomeScreen,
  jobsListScreen,
  MAX_COMMENT_LENGTH,
  MAX_MY_APPLICATIONS,
  MAX_NOTE_LENGTH,
  myApplicationsScreen,
  parseJobInput,
  statusBadge,
  validateApplyUrl,
  validateCvDocument,
} from './utils/jobs-format.js';
import { takePostedLine } from './utils/dates.js';
import { CHANNEL_URL, mainKeyboard } from './utils/menu-buttons.js';
import { findSecret } from './utils/post-rules.js';
import { CHANNEL_MENTION, escapeHtml } from './utils/post-text.js';

const HTML = {
  parse_mode: 'HTML' as const,
  link_preview_options: { is_disabled: true },
};

const UNKNOWN_COMMAND = 'I do not know that command. Try /help.';

const { callback, url } = Markup.button;

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

interface DocumentLike {
  file_id?: string;
  file_name?: string;
  mime_type?: string;
  file_size?: number;
}

@Injectable()
export class JobsService {
  private readonly logger = new Logger(JobsService.name);
  private readonly adminId: number;
  private readonly channelId: string;
  private readonly publishing = new Set<number>();
  private readonly deciding = new Set<number>();
  /** Jobs whose waiting applicants are being told right now. */
  private readonly answering = new Set<number>();
  private teasingHub = false;

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly database: DatabaseService,
    private readonly expectations: ExpectationsService,
    private readonly questions: QuestionsService,
    private readonly stats: StatsService,
    private readonly bookmarks: BookmarksService,
    private readonly submissions: SubmissionsService,
    private readonly alerts: AlertsService,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
    this.channelId = config.getOrThrow<string>('CHANNEL_ID').trim();
  }

  async sendHome(ctx: Context) {
    this.expectations.clear(ctx);
    const screen = await this.buildHomeScreen(this.questions.isAdmin(ctx));
    await ctx.reply(screen.text, {
      ...HTML,
      ...Markup.inlineKeyboard(screen.buttons),
    });
  }

  async openApplyFromLink(ctx: Context, jobId: number) {
    this.expectations.clear(ctx);
    await this.showJob(ctx, jobId, false);
  }

  async handlePostJobCommand(ctx: Context, args: string) {
    if (!args) {
      const isAdmin = this.questions.isAdmin(ctx);
      await ctx.reply(
        [
          '💼 <b>What kind of job would you like to post?</b>',
          '',
          '• <b>Hiring Here (CVs in Bot)</b> — candidates send their CV inside the bot for review.',
          '• <b>Share a Job Link (External)</b> — applicants are sent to an external application URL.',
        ].join('\n'),
        {
          ...HTML,
          ...Markup.inlineKeyboard([
            [
              callback(
                isAdmin
                  ? '💼 Post Hiring Job (CVs)'
                  : '💼 Submit Hiring Job (CVs)',
                'job:submit:hiring',
              ),
            ],
            [callback('🔗 Share a Job Link (External)', 'job:submit:external')],
            [callback('⬅️ Jobs Home', 'job:home')],
          ]),
        },
      );
      return;
    }
    await this.receiveText(ctx, args);
  }

  /** A job written on one line. */
  async receiveText(ctx: Context, text: string, mode?: JobKind) {
    const parsed = parseJobInput(text);
    const problem = !parsed.ok
      ? parsed.error
      : mode === 'external' && !parsed.data.applyUrl
        ? 'Please include a valid http:// or https:// application link for a shared job link.'
        : mode === 'hiring' && parsed.data.applyUrl
          ? 'That includes an external apply link. Use "🔗 Share a Job Link (External)" for off-bot applications, or remove the link to receive CVs in the bot.'
          : undefined;
    if (!parsed.ok || problem) {
      await ctx.reply(problem!);
      await this.submissions.reportFailedAttempt(ctx, 'job');
      return;
    }
    await this.receive(ctx, parsed.data);
  }

  async receive(ctx: Context, data: JobInput) {
    if (this.questions.isAdmin(ctx)) await this.createDraftPreview(ctx, data);
    else await this.submissions.submitJob(ctx, data);
  }

  private canManageJob(
    ctx: Context,
    job: { postedById?: bigint | null },
  ): boolean {
    if (this.questions.isAdmin(ctx)) return true;
    const userId = ctx.from?.id;
    return (
      userId !== undefined &&
      job.postedById !== null &&
      job.postedById !== undefined &&
      BigInt(userId) === job.postedById
    );
  }

  private channelCloseButtons(jobId: number) {
    return [
      [callback('📝 Edit post & mark CLOSED', `job:ch_closed:${jobId}`)],
      [callback('🗑️ Delete channel post', `job:ch_delete:${jobId}`)],
      [callback('⏭️ Leave channel post as is', `job:ch_keep:${jobId}`)],
    ];
  }

  async handleCloseJobCommand(ctx: Context, args: string) {
    const isAdmin = this.questions.isAdmin(ctx);
    const [idToken, modeToken] = args.trim().split(/\s+/);
    const id = Number(idToken);
    const mode = isAdmin ? modeToken?.toLowerCase() : undefined;
    if (!Number.isInteger(id) || id <= 0) {
      await ctx.reply(
        isAdmin ? 'Use: /closejob <id> [edit|delete]' : UNKNOWN_COMMAND,
      );
      return;
    }
    if (isAdmin && (mode === 'edit' || mode === 'closed')) {
      await this.markChannelPostClosed(ctx, id, false);
      return;
    }
    if (isAdmin && mode === 'delete') {
      await this.deleteChannelJobPost(ctx, id, false);
      return;
    }
    const job = await this.database.job.findUnique({ where: { id } });
    if (!job) {
      await ctx.reply(isAdmin ? `I found no job #${id}.` : UNKNOWN_COMMAND);
      return;
    }
    if (!this.canManageJob(ctx, job)) {
      await ctx.reply(UNKNOWN_COMMAND);
      return;
    }
    if (job.status === 'closed') {
      if (isAdmin && job.channelMessageId) {
        await ctx.reply(
          `Job #${id} (${job.title}) is already closed. Choose what to do with the channel post:`,
          Markup.inlineKeyboard(this.channelCloseButtons(id)),
        );
      } else {
        await ctx.reply(`Job #${id} (${job.title}) is already closed.`);
      }
      return;
    }
    await this.database.job.update({
      where: { id },
      data: { status: 'closed' },
    });
    this.logger.log(
      `[Audit] action=job.close target=${id} by=${isAdmin ? 'admin' : 'poster'}`,
    );
    if (job.channelMessageId) {
      await this.bot.telegram
        .editMessageReplyMarkup(
          this.channelId,
          job.channelMessageId,
          undefined,
          undefined,
        )
        .catch(() => undefined);
    }
    if (!isAdmin) {
      await this.bot.telegram
        .sendMessage(
          this.adminId,
          `🔒 Job poster closed Job #${id} (${escapeHtml(job.title)}).`,
          {
            ...HTML,
            ...(job.channelMessageId
              ? Markup.inlineKeyboard(this.channelCloseButtons(id))
              : {}),
          },
        )
        .catch((error) => {
          this.logger.warn(
            `Could not notify admin of job #${id} close: ${errorMessage(error)}`,
          );
        });
    }
    if (isAdmin && job.channelMessageId) {
      await ctx.reply(
        `🔒 Closed job #${id} (${job.title}). No new applications will be accepted.\n\nChoose what to do with the channel post:`,
        Markup.inlineKeyboard(this.channelCloseButtons(id)),
      );
    } else {
      await ctx.reply(
        `🔒 Closed job #${id} (${job.title}). No new applications will be accepted.`,
      );
    }
    await this.offerToAnswerWaiting(job, ctx.from?.id);
  }

  /**
   * After a job closes, some applicants may still be waiting. Shows whoever
   * closed it what they would be told. Nothing is sent without the button.
   */
  private async offerToAnswerWaiting(
    job: { id: number; title: string },
    managerId = this.adminId,
  ) {
    try {
      const waiting = await this.database.jobApplication.count({
        where: { jobId: job.id, status: 'pending' },
      });
      if (waiting === 0) return;
      const people = waiting === 1 ? '1 person' : `${waiting} people`;
      await this.bot.telegram.sendMessage(
        managerId,
        `⏳ <b>${people} still waiting for an answer</b> about ${escapeHtml(job.title)} (Job #${job.id}).\n\nI can send them this:\n\n<blockquote>${formatNotChosen(job.title)}</blockquote>\n\nIf you want to choose someone first, use /applicants ${job.id}.`,
        {
          ...HTML,
          ...Markup.inlineKeyboard([
            [callback(`📨 Send it to ${people}`, `job:answer:${job.id}`)],
            [callback('Not now', `job:later:${job.id}`)],
          ]),
        },
      );
    } catch (error) {
      this.logger.warn(
        `Could not ask about applicants of job #${job.id}: ${errorMessage(error)}`,
      );
    }
  }

  private async answerWaiting(ctx: Context, jobId: number) {
    const job = await this.database.job.findUnique({ where: { id: jobId } });
    if (!job || !this.canManageJob(ctx, job)) {
      await ctx.answerCbQuery();
      return;
    }
    if (job.status !== 'closed') {
      await ctx.answerCbQuery('Close the job first.', { show_alert: true });
      return;
    }
    if (this.answering.has(jobId)) {
      await ctx.answerCbQuery('Already sending...');
      return;
    }
    this.answering.add(jobId);
    try {
      await ctx.answerCbQuery('Sending...');
      await ctx.editMessageReplyMarkup(undefined).catch(() => undefined);
      const waiting = await this.database.jobApplication.findMany({
        where: { jobId, status: 'pending' },
        select: { id: true, applicantId: true },
      });
      const message = formatNotChosen(job.title);
      let told = 0;
      let unreachable = 0;
      for (const { id, applicantId } of waiting) {
        // Someone may have decided about this one in the meantime.
        const { count } = await this.database.jobApplication.updateMany({
          where: { id, status: 'pending' },
          data: { status: 'rejected', reviewedAt: new Date() },
        });
        if (count === 0) continue;
        try {
          await this.bot.telegram.sendMessage(
            Number(applicantId),
            message,
            HTML,
          );
          told++;
        } catch (error) {
          unreachable++;
          this.logger.warn(
            `Could not answer applicant #${id}: ${errorMessage(error)}`,
          );
        }
        if (waiting.length > 15) {
          await new Promise((resolve) => setTimeout(resolve, 35));
        }
      }
      this.logger.log(
        `[Audit] action=job.answer_waiting target=${jobId} told=${told} unreachable=${unreachable}`,
      );
      await ctx.reply(
        `📨 Told ${told} ${told === 1 ? 'applicant' : 'applicants'} of ${job.title}.${unreachable ? ` ${unreachable} could not be reached, because they blocked the bot or left Telegram.` : ''}`,
      );
    } finally {
      this.answering.delete(jobId);
    }
  }

  /** Everything this person applied for through the bot. */
  async sendMyApplications(ctx: Context) {
    this.expectations.clear(ctx);
    const apps = await this.database.jobApplication.findMany({
      where: { applicantId: BigInt(ctx.from?.id ?? 0) },
      include: { job: true },
      orderBy: { createdAt: 'desc' },
      take: MAX_MY_APPLICATIONS,
    });
    const screen = myApplicationsScreen(apps);
    await ctx.reply(screen.text, {
      ...HTML,
      ...Markup.inlineKeyboard(screen.buttons),
    });
  }

  /** Closes a job whose deadline has passed, and tells whoever posted it. */
  async closeExpired(
    job: JobRecord & { postedById?: bigint | null },
  ): Promise<boolean> {
    const { count } = await this.database.job.updateMany({
      where: { id: job.id, status: 'open' },
      data: { status: 'closed' },
    });
    if (count === 0) return false;
    this.logger.log(`[Audit] action=job.close target=${job.id} by=deadline`);
    if (job.channelMessageId) {
      await this.bot.telegram
        .editMessageText(
          this.channelId,
          job.channelMessageId,
          undefined,
          formatChannelJobClosed(job, true),
          { ...HTML, reply_markup: undefined },
        )
        .catch((error) => {
          this.logger.warn(
            `Could not mark the post of job #${job.id} closed: ${errorMessage(error)}`,
          );
        });
    }
    for (const id of applicationRecipientIds(this.adminId, job.postedById)) {
      await this.bot.telegram
        .sendMessage(
          id,
          `🔒 The deadline of <b>${escapeHtml(job.title)}</b> (Job #${job.id}) has passed, so I closed it.`,
          HTML,
        )
        .catch((error) => {
          this.logger.warn(
            `Could not report that job #${job.id} closed: ${errorMessage(error)}`,
          );
        });
    }
    await this.offerToAnswerWaiting(
      job,
      job.postedById ? Number(job.postedById) : undefined,
    );
    return true;
  }

  async handleApplicantsCommand(ctx: Context, args: string) {
    const isAdmin = this.questions.isAdmin(ctx);
    const trimmed = args.trim();
    const userId = ctx.from?.id ?? 0;
    const job = trimmed
      ? Number.isInteger(Number(trimmed)) && Number(trimmed) > 0
        ? await this.database.job.findUnique({
            where: { id: Number(trimmed) },
          })
        : null
      : await this.database.job.findFirst({
          where: {
            status: { in: ['open', 'closed'] },
            ...(!isAdmin ? { postedById: BigInt(userId) } : {}),
          },
          orderBy: { createdAt: 'desc' },
        });

    if (!job || !this.canManageJob(ctx, job)) {
      if (!isAdmin) {
        await ctx.reply(UNKNOWN_COMMAND);
        return;
      }
      await ctx.reply(
        trimmed
          ? `I found no job #${trimmed}. Use /applicants <jobId>.`
          : 'No jobs posted yet. Use /postjob to add one.',
      );
      return;
    }

    if (job.applyUrl) {
      await ctx.reply(
        `🔗 Job #${job.id} (${escapeHtml(job.title)}) uses an external application link (${escapeHtml(job.applyUrl)}), so applications are handled outside the bot. Use /closejob ${job.id} when filled.`,
        HTML,
      );
      return;
    }

    const apps = await this.database.jobApplication.findMany({
      where: { jobId: job.id },
      orderBy: { createdAt: 'asc' },
    });
    if (apps.length === 0) {
      await ctx.reply(`No applications yet for Job #${job.id} (${job.title}).`);
      return;
    }

    const lines = [
      `👥 <b>Applicants for Job #${job.id}: ${escapeHtml(job.title)}</b> (${apps.length})`,
      '',
      ...apps.map((app) => {
        const who = app.applicantUsername
          ? `${app.applicantName} (@${app.applicantUsername.replace(/^@/, '')})`
          : app.applicantName;
        const comment = app.adminComment
          ? ` — <i>${escapeHtml(app.adminComment.slice(0, 60))}</i>`
          : '';
        return `${statusBadge(app.status)} · <b>#${app.id}</b> ${escapeHtml(who)}${comment}`;
      }),
    ];
    const buttons = apps
      .slice(0, 8)
      .map((app) => [
        callback(
          `📄 Review #${app.id} (${app.applicantName.slice(0, 20)})`,
          `app:show:${app.id}`,
        ),
      ]);

    const waiting = apps.filter((app) => app.status === 'pending').length;
    await ctx.reply(lines.join('\n'), {
      ...HTML,
      ...Markup.inlineKeyboard([
        ...buttons,
        ...(job.status === 'closed' && waiting > 0
          ? [
              [
                callback(
                  `📨 Answer the ${waiting} still waiting`,
                  `job:waiting:${job.id}`,
                ),
              ],
            ]
          : []),
      ]),
    });
  }

  async handleDocument(ctx: Context): Promise<boolean> {
    const expected = this.expectations.get(ctx);
    if (expected?.kind !== 'apply_cv') return false;

    const doc = (ctx.message as { document?: DocumentLike } | undefined)
      ?.document;
    const checked = validateCvDocument(doc);
    if (!checked.ok) {
      await ctx.reply(checked.error);
      return true;
    }

    this.expectations.set(ctx, {
      kind: 'apply_note',
      jobId: expected.jobId,
      cvFileId: checked.fileId,
      cvFileName: checked.fileName,
    });
    await ctx.reply(
      `✅ CV received (<b>${escapeHtml(checked.fileName)}</b>).\n\nAdd a short intro, portfolio/GitHub link, or note — or tap Skip:`,
      {
        ...HTML,
        ...Markup.inlineKeyboard([
          [callback('⏭️ Skip note', `job:skipnote:${expected.jobId}`)],
        ]),
      },
    );
    return true;
  }

  async handleExpected(ctx: Context): Promise<boolean> {
    const expected = this.expectations.get(ctx);
    if (!expected) return false;

    if (expected.kind === 'apply_cv') {
      await ctx.reply(
        'Please send your CV as a PDF or Word (.doc/.docx) document (up to 10 MB).',
      );
      return true;
    }

    if (expected.kind === 'apply_note') {
      const text = (
        (ctx.message as { text?: string } | undefined)?.text ?? ''
      ).trim();
      if (!text) {
        await ctx.reply('Type a short note as text, or press Skip note above.');
        return true;
      }
      if (text.length > MAX_NOTE_LENGTH) {
        await ctx.reply(
          `That note is too long (${text.length}/${MAX_NOTE_LENGTH} chars). Please shorten it.`,
        );
        return true;
      }
      const secret = findSecret(text);
      if (secret) {
        await ctx.reply(
          `🔑 Your note seems to contain ${secret}, so I did not send it. Please remove it and try again.`,
        );
        return true;
      }
      await this.finalizeApplication(
        ctx,
        expected.jobId,
        expected.cvFileId,
        expected.cvFileName,
        text,
      );
      return true;
    }

    if (expected.kind === 'review_comment') {
      const text = (
        (ctx.message as { text?: string } | undefined)?.text ?? ''
      ).trim();
      if (!text) {
        await ctx.reply('Type your comment as text.');
        return true;
      }
      if (text.length > MAX_COMMENT_LENGTH) {
        await ctx.reply(
          `Comment is too long (${text.length}/${MAX_COMMENT_LENGTH} chars).`,
        );
        return true;
      }
      await this.applyDecision(
        ctx,
        expected.applicationId,
        expected.decision,
        text,
        false,
      );
      this.expectations.clear(ctx);
      return true;
    }

    return false;
  }

  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    if (!data.startsWith('job:') && !data.startsWith('app:')) return false;

    if (data.startsWith('app:')) {
      await this.handleAppButton(ctx, data);
      return true;
    }

    await this.handleJobButton(ctx, data);
    return true;
  }

  private async handleJobButton(ctx: Context, data: string) {
    if (data === 'job:here') {
      await ctx.answerCbQuery();
      return;
    }

    if (data === 'job:tease_hub') {
      if (!this.questions.isAdmin(ctx)) {
        await ctx.answerCbQuery();
        return;
      }
      await this.teaseOpenJobsHubOnChannel(ctx);
      return;
    }

    if (data === 'job:submit') {
      await ctx.answerCbQuery();
      await this.handlePostJobCommand(ctx, '');
      return;
    }

    const listMatch = /^job:list:(hiring|external):(\d+)$/.exec(data);
    if (listMatch) {
      await ctx.answerCbQuery();
      const kind = listMatch[1] as JobKind;
      const page = Number(listMatch[2]) || 0;
      const jobs = await this.database.job.findMany({
        where: {
          status: 'open',
          applyUrl: kind === 'external' ? { not: null } : null,
        },
        orderBy: { createdAt: 'desc' },
      });
      const screen = jobsListScreen(
        kind,
        jobs,
        page,
        this.questions.isAdmin(ctx),
      );
      try {
        await ctx.editMessageText(screen.text, {
          ...HTML,
          ...Markup.inlineKeyboard(screen.buttons),
        });
      } catch (error) {
        if (!/message is not modified/i.test(errorMessage(error))) throw error;
      }
      return;
    }

    if (data === 'job:home') {
      await ctx.answerCbQuery();
      const screen = await this.buildHomeScreen(this.questions.isAdmin(ctx));
      try {
        await ctx.editMessageText(screen.text, {
          ...HTML,
          ...Markup.inlineKeyboard(screen.buttons),
        });
      } catch (error) {
        if (!/message is not modified/i.test(errorMessage(error))) throw error;
      }
      return;
    }

    const match =
      /^job:(view|apply|skipnote|publish|publish_link|tease|keep|discard|close|ch_closed|ch_delete|ch_keep|waiting|answer|later|still):(\d+)$/.exec(
        data,
      );
    if (!match) {
      await ctx.answerCbQuery();
      return;
    }

    const action = match[1];
    const jobId = Number(match[2]);
    const adminOnly = [
      'publish',
      'publish_link',
      'tease',
      'keep',
      'discard',
      'ch_closed',
      'ch_delete',
      'ch_keep',
    ].includes(action);
    if (adminOnly && !this.questions.isAdmin(ctx)) {
      await ctx.answerCbQuery();
      return;
    }

    if (action === 'view') {
      await ctx.answerCbQuery();
      await this.showJob(ctx, jobId, true);
      return;
    }

    if (action === 'answer') {
      await this.answerWaiting(ctx, jobId);
      return;
    }

    if (action === 'later' || action === 'still') {
      await ctx.answerCbQuery(
        action === 'still' ? 'Good, it stays open.' : undefined,
      );
      await ctx.editMessageReplyMarkup(undefined).catch(() => undefined);
      return;
    }

    if (action === 'waiting') {
      await ctx.answerCbQuery();
      const job = await this.database.job.findUnique({ where: { id: jobId } });
      if (job && this.canManageJob(ctx, job)) {
        await this.offerToAnswerWaiting(job, ctx.from?.id);
      }
      return;
    }

    if (action === 'apply') {
      await this.startApplication(ctx, jobId);
      return;
    }

    if (action === 'skipnote') {
      const expected = this.expectations.get(ctx);
      if (expected?.kind !== 'apply_note' || expected.jobId !== jobId) {
        await ctx.answerCbQuery('Start your application again.');
        return;
      }
      await ctx.answerCbQuery('Submitting...');
      await this.finalizeApplication(
        ctx,
        jobId,
        expected.cvFileId,
        expected.cvFileName,
        null,
      );
      return;
    }

    if (action === 'publish') {
      await this.publishJob(ctx, jobId);
      return;
    }

    if (action === 'publish_link') {
      await this.publishJobWithLink(ctx, jobId);
      return;
    }

    if (action === 'tease') {
      await this.teaseJobOnChannel(ctx, jobId);
      return;
    }

    if (action === 'keep') {
      await this.keepJobInBot(ctx, jobId);
      return;
    }

    if (action === 'discard') {
      await ctx.answerCbQuery('Discarded.');
      await this.database.job.deleteMany({
        where: { id: jobId, status: 'draft' },
      });
      await ctx.editMessageText('🗑️ Draft job discarded.', {
        reply_markup: undefined,
      });
      return;
    }

    if (action === 'ch_closed') {
      await this.markChannelPostClosed(ctx, jobId, true);
      return;
    }

    if (action === 'ch_delete') {
      await this.deleteChannelJobPost(ctx, jobId, true);
      return;
    }

    if (action === 'ch_keep') {
      await ctx.answerCbQuery('Kept as is.');
      await ctx.editMessageReplyMarkup(undefined).catch(() => undefined);
      return;
    }

    if (action === 'close') {
      const job = await this.database.job.findUnique({ where: { id: jobId } });
      if (!job || !this.canManageJob(ctx, job)) {
        await ctx.answerCbQuery();
        return;
      }
      await ctx.answerCbQuery('Closed.');
      await this.handleCloseJobCommand(ctx, String(jobId));
    }
  }

  private async markChannelPostClosed(
    ctx: Context,
    jobId: number,
    fromCallback: boolean,
  ) {
    if (this.publishing.has(jobId)) {
      if (fromCallback) await ctx.answerCbQuery('Already updating...');
      return;
    }
    this.publishing.add(jobId);
    try {
      const job = await this.database.job.findUnique({ where: { id: jobId } });
      if (!job) {
        if (fromCallback) await ctx.answerCbQuery(`I found no job #${jobId}.`);
        else await ctx.reply(`I found no job #${jobId}.`);
        return;
      }
      if (!job.channelMessageId) {
        if (job.status !== 'closed') {
          await this.database.job.update({
            where: { id: job.id },
            data: { status: 'closed' },
          });
        }
        const msg = `No channel post found for Job #${job.id} (already deleted or bot-only).`;
        if (fromCallback) await ctx.answerCbQuery(msg);
        else await ctx.reply(msg);
        return;
      }
      try {
        await this.bot.telegram.editMessageText(
          this.channelId,
          job.channelMessageId,
          undefined,
          formatChannelJobClosed(job),
          { ...HTML, reply_markup: undefined },
        );
      } catch (error) {
        if (!/message is not modified/i.test(errorMessage(error))) {
          this.logger.warn(
            `Could not edit channel post for job #${job.id}: ${errorMessage(error)}`,
          );
          if (job.status !== 'closed') {
            await this.database.job.update({
              where: { id: job.id },
              data: { status: 'closed' },
            });
          }
          const msg = `⚠️ Could not edit the channel post for Job #${job.id} (it may have already been deleted). Job is marked closed in the bot.`;
          if (fromCallback) {
            await ctx.answerCbQuery('Could not edit channel post.');
          }
          await ctx.reply(msg);
          return;
        }
      }
      if (job.status !== 'closed') {
        await this.database.job.update({
          where: { id: job.id },
          data: { status: 'closed' },
        });
      }
      this.logger.log(
        `[Audit] action=job.channel_closed target=${job.id} messageId=${job.channelMessageId}`,
      );
      const msg = `🔒 Marked channel post for <b>${escapeHtml(job.title)}</b> as <b>CLOSED</b>: ${CHANNEL_URL}/${job.channelMessageId}`;
      if (fromCallback) {
        await ctx.answerCbQuery('Channel post marked CLOSED!');
        await ctx
          .editMessageText(msg, { ...HTML, reply_markup: undefined })
          .catch(() => ctx.reply(msg, HTML));
      } else {
        await ctx.reply(msg, HTML);
      }
      if (job.status !== 'closed') {
        await this.offerToAnswerWaiting(job, ctx.from?.id);
      }
    } finally {
      this.publishing.delete(jobId);
    }
  }

  private async deleteChannelJobPost(
    ctx: Context,
    jobId: number,
    fromCallback: boolean,
  ) {
    if (this.publishing.has(jobId)) {
      if (fromCallback) await ctx.answerCbQuery('Already updating...');
      return;
    }
    this.publishing.add(jobId);
    try {
      const job = await this.database.job.findUnique({ where: { id: jobId } });
      if (!job) {
        if (fromCallback) await ctx.answerCbQuery(`I found no job #${jobId}.`);
        else await ctx.reply(`I found no job #${jobId}.`);
        return;
      }
      if (!job.channelMessageId) {
        if (job.status !== 'closed') {
          await this.database.job.update({
            where: { id: job.id },
            data: { status: 'closed' },
          });
        }
        const msg = `No channel post to delete for Job #${job.id} (already deleted or bot-only).`;
        if (fromCallback) await ctx.answerCbQuery(msg);
        else await ctx.reply(msg);
        return;
      }
      try {
        await this.bot.telegram.deleteMessage(
          this.channelId,
          job.channelMessageId,
        );
      } catch (error) {
        this.logger.warn(
          `Could not delete channel post for job #${job.id}: ${errorMessage(error)}`,
        );
        if (job.status !== 'closed') {
          await this.database.job.update({
            where: { id: job.id },
            data: { status: 'closed' },
          });
        }
        const msg = `⚠️ Could not delete the channel post for Job #${job.id}. Job is marked closed in the bot — you can try marking the post CLOSED instead.`;
        if (fromCallback) {
          await ctx.answerCbQuery('Could not delete channel post.');
        }
        await ctx.reply(
          msg,
          Markup.inlineKeyboard([
            [callback('📝 Edit post & mark CLOSED', `job:ch_closed:${job.id}`)],
          ]),
        );
        return;
      }
      await this.database.job.update({
        where: { id: job.id },
        data: { status: 'closed', channelMessageId: null },
      });
      this.logger.log(
        `[Audit] action=job.channel_deleted target=${job.id} messageId=${job.channelMessageId}`,
      );
      const msg = `🗑️ Deleted the channel post for <b>${escapeHtml(job.title)}</b> and closed Job #${job.id}.`;
      if (fromCallback) {
        await ctx.answerCbQuery('Channel post deleted!');
        await ctx
          .editMessageText(msg, { ...HTML, reply_markup: undefined })
          .catch(() => ctx.reply(msg, HTML));
      } else {
        await ctx.reply(msg, HTML);
      }
      if (job.status !== 'closed') {
        await this.offerToAnswerWaiting(job, ctx.from?.id);
      }
    } finally {
      this.publishing.delete(jobId);
    }
  }

  private async handleAppButton(ctx: Context, data: string) {
    if (data === 'app:mine') {
      await ctx.answerCbQuery();
      await this.sendMyApplications(ctx);
      return;
    }
    const match =
      /^app:(approve|reject|approve_msg|reject_msg|comment|show):(\d+)$/.exec(
        data,
      );
    if (!match) {
      await ctx.answerCbQuery();
      return;
    }

    const action = match[1];
    const appId = Number(match[2]);
    const isAdmin = this.questions.isAdmin(ctx);

    const app = await this.database.jobApplication.findUnique({
      where: { id: appId },
      include: { job: true },
    });
    if (!app) {
      if (isAdmin) {
        if (action === 'show') {
          await ctx.answerCbQuery();
          await ctx.reply(`I found no application #${appId}.`);
        } else {
          await ctx.answerCbQuery('Application not found.');
        }
      } else {
        await ctx.answerCbQuery();
      }
      return;
    }
    if (!this.canManageJob(ctx, app.job)) {
      await ctx.answerCbQuery();
      return;
    }

    if (action === 'show') {
      await ctx.answerCbQuery();
      await this.sendApplicationReviewCard(
        app,
        app.job.title,
        ctx.from?.id ?? this.adminId,
      );
      return;
    }

    if (action === 'approve' || action === 'reject') {
      const decision = action === 'approve' ? 'approved' : 'rejected';
      await this.applyDecision(ctx, appId, decision, undefined, true);
      return;
    }

    if (
      (action === 'approve_msg' || action === 'reject_msg') &&
      app.status !== 'pending'
    ) {
      await ctx.answerCbQuery(`Already ${app.status}.`);
      const caption = formatApplicationCaption(app, app.job.title);
      const markup = Markup.inlineKeyboard([
        [callback('📝 Send Comment', `app:comment:${app.id}`)],
      ]);
      try {
        await ctx.editMessageCaption(caption, { ...HTML, ...markup });
      } catch {
        await ctx
          .editMessageText(caption, { ...HTML, ...markup })
          .catch(() => undefined);
      }
      return;
    }

    const decision =
      action === 'approve_msg'
        ? 'approved'
        : action === 'reject_msg'
          ? 'rejected'
          : 'comment';
    await ctx.answerCbQuery();
    this.expectations.set(ctx, {
      kind: 'review_comment',
      applicationId: appId,
      decision,
    });
    const promptLabel =
      decision === 'approved'
        ? 'approval message / next steps'
        : decision === 'rejected'
          ? 'rejection feedback'
          : 'comment';
    await ctx.reply(
      `✍️ Type your ${promptLabel} for Application #${appId}. I will send it directly to the applicant.`,
      {
        reply_markup: {
          force_reply: true,
          input_field_placeholder: 'Your message to the applicant',
        },
      },
    );
  }

  private async createDraftPreview(ctx: Context, data: JobInput) {
    const secret = findSecret(
      [
        data.title,
        data.location,
        data.details,
        data.compensation ?? '',
        data.deadline ?? '',
        data.applyUrl ?? '',
      ].join('\n'),
    );
    if (secret) {
      await ctx.reply(
        `🔑 This job post seems to contain ${secret}, so I did not create a draft.`,
      );
      return;
    }
    const created = await this.database.job.create({
      data: {
        title: data.title,
        location: data.location,
        details: data.details,
        compensation: data.compensation ?? null,
        deadline: data.deadline ?? null,
        applyUrl: data.applyUrl ?? null,
        postedAt: data.postedAt ? new Date(data.postedAt) : null,
        status: 'draft',
        postedById: BigInt(ctx.from?.id ?? this.adminId),
      },
    });
    this.expectations.clear(ctx);
    const applyLinkNote = created.applyUrl
      ? `\n\n🔗 <b>External apply link (shown inside bot):</b> ${escapeHtml(created.applyUrl)}`
      : '';
    await ctx.reply(
      `<b>Preview (Job #${created.id}):</b>\n\n${formatChannelJobPost(created)}${applyLinkNote}`,
      {
        ...HTML,
        ...Markup.inlineKeyboard([
          [callback('📣 Post to channel', `job:publish:${created.id}`)],
          ...(created.applyUrl
            ? [
                [
                  callback(
                    '🔗 Post full job + link to channel',
                    `job:publish_link:${created.id}`,
                  ),
                ],
              ]
            : []),
          [
            callback('💾 Save in bot only', `job:keep:${created.id}`),
            callback('🗑️ Discard', `job:discard:${created.id}`),
          ],
          [
            callback(
              '📢 Tease on channel (Check bot)',
              `job:tease:${created.id}`,
            ),
          ],
        ]),
      },
    );
  }

  private async publishJob(ctx: Context, jobId: number) {
    if (this.publishing.has(jobId)) {
      await ctx.answerCbQuery('Already posting...');
      return;
    }
    this.publishing.add(jobId);
    try {
      const job = await this.database.job.findUnique({ where: { id: jobId } });
      if (!job || job.status === 'closed') {
        await ctx.answerCbQuery('This job is closed or unavailable.');
        return;
      }
      if (job.channelMessageId) {
        await ctx.answerCbQuery('This job is already posted on the channel.');
        return;
      }
      const wasDraft = job.status === 'draft';
      const username = ctx.botInfo.username;
      const applyUrl = `https://t.me/${username}?start=apply-${job.id}`;

      const posted = await this.bot.telegram.sendMessage(
        this.channelId,
        formatChannelJobPost(job),
        {
          ...HTML,
          ...Markup.inlineKeyboard([[url('📄 Apply Now', applyUrl)]]),
        },
      );
      await this.database.job.update({
        where: { id: job.id },
        data: { status: 'open', channelMessageId: posted.message_id },
      });
      this.logger.log(
        `[Audit] action=job.publish target=${job.id} messageId=${posted.message_id}`,
      );
      await ctx.answerCbQuery('Posted to channel!');
      const manageHint = isExternalJob(job)
        ? `Manage: /closejob ${job.id}`
        : `Manage: /applicants ${job.id} · /closejob ${job.id}`;
      await ctx.editMessageText(
        `✅ <b>Job #${job.id} posted!</b>\n\nDirect apply link:\n${escapeHtml(applyUrl)}\n\n${manageHint}`,
        { ...HTML, reply_markup: undefined },
      );
      if (wasDraft) {
        await this.alerts.notifyNewJob({
          ...job,
          status: 'open',
          channelMessageId: posted.message_id,
        });
      }
    } catch (error) {
      this.logger.error(`Could not post job #${jobId}: ${errorMessage(error)}`);
      await ctx.answerCbQuery('Failed to post to channel.');
    } finally {
      this.publishing.delete(jobId);
    }
  }

  private async publishJobWithLink(ctx: Context, jobId: number) {
    if (this.publishing.has(jobId)) {
      await ctx.answerCbQuery('Already posting...');
      return;
    }
    this.publishing.add(jobId);
    try {
      const job = await this.database.job.findUnique({ where: { id: jobId } });
      if (!job || job.status === 'closed') {
        await ctx.answerCbQuery('This job is closed or unavailable.');
        return;
      }
      if (job.channelMessageId) {
        await ctx.answerCbQuery('This job is already posted on the channel.');
        return;
      }
      if (!job.applyUrl) {
        await ctx.answerCbQuery('This job has no external apply link.');
        return;
      }
      const wasDraft = job.status === 'draft';
      const username = ctx.botInfo.username;
      const posted = await this.bot.telegram.sendMessage(
        this.channelId,
        formatChannelJobPostWithLink(job, username),
        {
          ...HTML,
          ...Markup.inlineKeyboard([[url('🔗 Apply Now', job.applyUrl)]]),
        },
      );
      await this.database.job.update({
        where: { id: job.id },
        data: { status: 'open', channelMessageId: posted.message_id },
      });
      this.logger.log(
        `[Audit] action=job.publish_link target=${job.id} messageId=${posted.message_id}`,
      );
      await ctx.answerCbQuery('Posted to channel with apply link!');
      await ctx.editMessageText(
        `✅ <b>Job #${job.id} posted with full apply link!</b>\n\nChannel post: ${CHANNEL_URL}/${posted.message_id}\nManage: /closejob ${job.id}`,
        { ...HTML, reply_markup: undefined },
      );
      if (wasDraft) {
        await this.alerts.notifyNewJob({
          ...job,
          status: 'open',
          channelMessageId: posted.message_id,
        });
      }
    } catch (error) {
      this.logger.error(
        `Could not post job #${jobId} with link: ${errorMessage(error)}`,
      );
      await ctx.answerCbQuery('Failed to post to channel.');
    } finally {
      this.publishing.delete(jobId);
    }
  }

  private async teaseOpenJobsHubOnChannel(ctx: Context) {
    if (this.teasingHub) {
      await ctx.answerCbQuery('Already posting...');
      return;
    }
    this.teasingHub = true;
    try {
      const jobs = await this.database.job.findMany({
        where: { status: 'open' },
        orderBy: { createdAt: 'desc' },
        take: 20,
      });
      if (jobs.length === 0) {
        await ctx.answerCbQuery('No open jobs to tease right now.');
        return;
      }
      const username = ctx.botInfo.username;
      const posted = await this.bot.telegram.sendMessage(
        this.channelId,
        formatChannelOpenJobsTeaser(jobs, username),
        {
          ...HTML,
          ...Markup.inlineKeyboard([
            [
              url(
                '💼 Browse Open Jobs on Bot',
                `https://t.me/${username}?start=jobs`,
              ),
            ],
          ]),
        },
      );
      this.logger.log(
        `[Audit] action=job.tease_hub count=${jobs.length} messageId=${posted.message_id}`,
      );
      await ctx.answerCbQuery('Open jobs teaser posted to channel!');
      await ctx.reply(
        `📢 Posted open jobs teaser (${jobs.length} open): ${CHANNEL_URL}/${posted.message_id}`,
        HTML,
      );
    } catch (error) {
      this.logger.error(`Could not tease open jobs: ${errorMessage(error)}`);
      await ctx.answerCbQuery('Failed to post teaser to channel.');
    } finally {
      this.teasingHub = false;
    }
  }

  private async teaseJobOnChannel(ctx: Context, jobId: number) {
    if (this.publishing.has(jobId)) {
      await ctx.answerCbQuery('Already posting...');
      return;
    }
    this.publishing.add(jobId);
    try {
      const job = await this.database.job.findUnique({ where: { id: jobId } });
      if (!job || job.status === 'closed') {
        await ctx.answerCbQuery('This job is closed or unavailable.');
        return;
      }
      const wasDraft = job.status === 'draft';
      const username = ctx.botInfo.username;
      const applyUrl = `https://t.me/${username}?start=apply-${job.id}`;

      const buttonLabel = isExternalJob(job)
        ? '🔗 Get Application Link'
        : '📄 Check Job & Apply on Bot';

      const posted = await this.bot.telegram.sendMessage(
        this.channelId,
        formatChannelJobTeaser(job),
        {
          ...HTML,
          ...Markup.inlineKeyboard([[url(buttonLabel, applyUrl)]]),
        },
      );
      const channelMessageId = job.channelMessageId ?? posted.message_id;
      await this.database.job.update({
        where: { id: job.id },
        data: { status: 'open', channelMessageId },
      });
      this.logger.log(
        `[Audit] action=job.tease target=${job.id} messageId=${posted.message_id}`,
      );
      await ctx.answerCbQuery('Teaser posted to channel!');
      await ctx.reply(
        `📢 Posted job teaser for <b>${escapeHtml(job.title)}</b>: ${CHANNEL_URL}/${posted.message_id}`,
        HTML,
      );
      if (wasDraft) {
        await this.alerts.notifyNewJob({
          ...job,
          status: 'open',
          channelMessageId,
        });
      }
    } catch (error) {
      this.logger.error(
        `Could not tease job #${jobId}: ${errorMessage(error)}`,
      );
      await ctx.answerCbQuery('Failed to post teaser to channel.');
    } finally {
      this.publishing.delete(jobId);
    }
  }

  private async keepJobInBot(ctx: Context, jobId: number) {
    const job = await this.database.job.findUnique({ where: { id: jobId } });
    if (!job || job.status !== 'draft') {
      await ctx.answerCbQuery('This draft is no longer available.');
      return;
    }
    await this.database.job.update({
      where: { id: job.id },
      data: { status: 'open' },
    });
    const applyUrl = `https://t.me/${ctx.botInfo.username}?start=apply-${job.id}`;
    await ctx.answerCbQuery('Saved!');
    const manageHint = isExternalJob(job)
      ? `Manage: /closejob ${job.id}`
      : `Manage: /applicants ${job.id} · /closejob ${job.id}`;
    await ctx.editMessageText(
      `✅ <b>Job #${job.id} saved (open in bot).</b>\n\nShare this apply link:\n${escapeHtml(applyUrl)}\n\n${manageHint}`,
      { ...HTML, reply_markup: undefined },
    );
    await this.alerts.notifyNewJob({
      ...job,
      status: 'open',
      channelMessageId: null,
    });
  }

  private async showJob(ctx: Context, jobId: number, edit: boolean) {
    const job = await this.database.job.findUnique({ where: { id: jobId } });
    if (!job || job.status === 'draft') {
      const msg = 'I found no open job with that ID.';
      if (edit) await ctx.editMessageText(msg);
      else await ctx.reply(msg);
      return;
    }

    const isAdmin = this.questions.isAdmin(ctx);
    const userId = ctx.from?.id ?? 0;
    const isPoster =
      !isAdmin &&
      job.postedById !== null &&
      job.postedById !== undefined &&
      BigInt(userId) === job.postedById;
    const canManage = isAdmin || isPoster;
    const [applicantCount, userApplication, isSaved] = await Promise.all([
      canManage
        ? this.database.jobApplication.count({ where: { jobId: job.id } })
        : Promise.resolve(0),
      !canManage
        ? this.database.jobApplication.findUnique({
            where: {
              jobId_applicantId: {
                jobId: job.id,
                applicantId: BigInt(userId),
              },
            },
            select: { status: true, adminComment: true },
          })
        : Promise.resolve(null),
      this.bookmarks.isSaved(userId, 'job', job.id),
    ]);

    const kind = jobKindOf(job);
    const username = ctx.botInfo?.username;
    const text = formatJobCard(job, {
      isAdmin,
      isPoster,
      applicantCount,
      userApplication,
    });
    const shareBtn =
      job.status === 'open'
        ? [url('📤 Share this job', jobShareUrl(job, username))]
        : [];
    const buttons = [
      ...(job.status === 'open' && job.applyUrl
        ? [[url('🔗 Apply Now', job.applyUrl)]]
        : job.status === 'open' && !userApplication && !isPoster
          ? [[callback('📄 Apply Now (Send CV)', `job:apply:${job.id}`)]]
          : []),
      ...(isAdmin && job.status === 'open' && !job.channelMessageId
        ? [
            [callback('📣 Post full job to channel', `job:publish:${job.id}`)],
            ...(job.applyUrl
              ? [
                  [
                    callback(
                      '🔗 Post full job + link to channel',
                      `job:publish_link:${job.id}`,
                    ),
                  ],
                ]
              : []),
          ]
        : []),
      ...(isAdmin && job.status === 'open'
        ? [[callback('📢 Tease on channel (Check bot)', `job:tease:${job.id}`)]]
        : []),
      ...(canManage && job.status === 'open'
        ? [[callback('🔒 Close job', `job:close:${job.id}`)]]
        : []),
      ...(isAdmin && job.channelMessageId
        ? [
            [callback('📝 Edit post & mark CLOSED', `job:ch_closed:${job.id}`)],
            [callback('🗑️ Delete channel post', `job:ch_delete:${job.id}`)],
          ]
        : []),
      [
        callback(
          bookmarkButtonLabel('job', job.title, isSaved),
          `bm:toggle:job:${job.id}`,
        ),
        ...shareBtn,
      ],
      [
        callback(
          kind === 'external' ? '⬅️ Shared Job Links' : '⬅️ Hiring Jobs',
          `job:list:${kind}:0`,
        ),
        callback('🏠 Jobs Home', 'job:home'),
      ],
    ];

    if (edit) {
      try {
        await ctx.editMessageText(text, {
          ...HTML,
          ...Markup.inlineKeyboard(buttons),
        });
      } catch (error) {
        if (!/message is not modified/i.test(errorMessage(error))) throw error;
      }
    } else {
      await ctx.reply(text, { ...HTML, ...Markup.inlineKeyboard(buttons) });
    }
  }

  private async startApplication(ctx: Context, jobId: number) {
    const job = await this.database.job.findUnique({ where: { id: jobId } });
    if (!job || job.status !== 'open') {
      await ctx.answerCbQuery('This job is no longer accepting applications.', {
        show_alert: true,
      });
      return;
    }

    if (job.applyUrl) {
      await ctx.answerCbQuery();
      await ctx.reply(
        `🔗 Apply for <b>${escapeHtml(job.title)}</b> using the link below:`,
        {
          ...HTML,
          ...Markup.inlineKeyboard([[url('🔗 Apply Now', job.applyUrl)]]),
        },
      );
      return;
    }

    const userId = ctx.from?.id ?? 0;
    const existing = await this.database.jobApplication.findUnique({
      where: {
        jobId_applicantId: { jobId: job.id, applicantId: BigInt(userId) },
      },
    });
    if (existing) {
      await ctx.answerCbQuery('You already applied for this job.', {
        show_alert: true,
      });
      await ctx.reply(
        `You already applied for <b>${escapeHtml(job.title)}</b>.\nStatus: <b>${statusBadge(existing.status)}</b>${existing.adminComment ? `\nFeedback: ${escapeHtml(existing.adminComment)}` : ''}`,
        HTML,
      );
      return;
    }

    await ctx.answerCbQuery();
    this.expectations.set(ctx, { kind: 'apply_cv', jobId: job.id });
    await ctx.reply(
      `📄 Applying for <b>${escapeHtml(job.title)}</b>\n\nSend your CV as a PDF or Word (.doc/.docx) file (max 10 MB).`,
      {
        ...HTML,
        reply_markup: {
          force_reply: true,
          input_field_placeholder: 'Attach your CV (PDF/DOCX)',
        },
      },
    );
  }

  private async finalizeApplication(
    ctx: Context,
    jobId: number,
    cvFileId: string,
    cvFileName: string,
    note: string | null,
  ) {
    const job = await this.database.job.findUnique({ where: { id: jobId } });
    if (!job || job.status !== 'open') {
      this.expectations.clear(ctx);
      await ctx.reply('Sorry, this job is no longer accepting applications.');
      return;
    }

    if (job.applyUrl) {
      this.expectations.clear(ctx);
      await ctx.reply(
        `🔗 Apply for <b>${escapeHtml(job.title)}</b> using the link below:`,
        {
          ...HTML,
          ...Markup.inlineKeyboard([[url('🔗 Apply Now', job.applyUrl)]]),
        },
      );
      return;
    }

    const userId = ctx.from?.id ?? 0;
    const existing = await this.database.jobApplication.findUnique({
      where: {
        jobId_applicantId: { jobId: job.id, applicantId: BigInt(userId) },
      },
    });
    if (existing) {
      this.expectations.clear(ctx);
      await ctx.reply(
        `You already applied for <b>${escapeHtml(job.title)}</b> (Status: ${statusBadge(existing.status)}).`,
        HTML,
      );
      return;
    }

    const applicantName =
      [ctx.from?.first_name, ctx.from?.last_name]
        .filter(Boolean)
        .join(' ')
        .trim() || 'Subscriber';
    let created: ApplicationRecord & { cvFileId: string };
    try {
      created = await this.database.jobApplication.create({
        data: {
          jobId: job.id,
          applicantId: BigInt(userId),
          applicantName,
          applicantUsername: ctx.from?.username ?? null,
          cvFileId,
          cvFileName,
          note,
          status: 'pending',
        },
      });
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        this.expectations.clear(ctx);
        await ctx.reply(
          `You already applied for <b>${escapeHtml(job.title)}</b>.`,
          HTML,
        );
        return;
      }
      throw error;
    }

    this.expectations.clear(ctx);
    this.stats.trackFrom(ctx, 'job_applied');

    const recipients = applicationRecipientIds(this.adminId, job.postedById);
    for (const chatId of recipients) {
      const role = chatId === this.adminId ? 'admin' : 'job poster';
      try {
        await this.sendApplicationReviewCard(created, job.title, chatId);
      } catch (error) {
        this.logger.error(
          `Could not forward application #${created.id} to ${role}: ${errorMessage(error)}`,
        );
      }
    }

    await ctx.reply(
      recipients.length > 1
        ? `✅ Application submitted for "${job.title}"! Both the job poster and Eyob have received your CV and will send you an update here.`
        : `✅ Application submitted for "${job.title}"! Eyob will review your CV and send you an update here.`,
      mainKeyboard(this.questions.isAdmin(ctx)),
    );
  }

  private async applyDecision(
    ctx: Context,
    appId: number,
    decision: 'approved' | 'rejected' | 'comment',
    comment: string | undefined,
    fromCallback: boolean,
  ) {
    if (decision !== 'comment') {
      if (this.deciding.has(appId)) {
        if (fromCallback) await ctx.answerCbQuery('Already processing...');
        return;
      }
      this.deciding.add(appId);
    }
    try {
      const existing = await this.database.jobApplication.findUnique({
        where: { id: appId },
        include: { job: true },
      });
      if (!existing) {
        if (fromCallback) await ctx.answerCbQuery('Application not found.');
        else await ctx.reply(`I found no application #${appId}.`);
        return;
      }
      if (!this.canManageJob(ctx, existing.job)) {
        if (fromCallback) await ctx.answerCbQuery();
        return;
      }
      if (decision !== 'comment' && existing.status !== 'pending') {
        if (fromCallback) {
          await ctx.answerCbQuery(`Already ${existing.status}.`);
          const caption = formatApplicationCaption(
            existing,
            existing.job.title,
          );
          const markup = Markup.inlineKeyboard([
            [callback('📝 Send Comment', `app:comment:${existing.id}`)],
          ]);
          try {
            await ctx.editMessageCaption(caption, { ...HTML, ...markup });
          } catch {
            await ctx
              .editMessageText(caption, { ...HTML, ...markup })
              .catch(() => undefined);
          }
        } else {
          await ctx.reply(
            `Application #${appId} is already ${existing.status}.`,
          );
        }
        return;
      }

      const isAdmin = this.questions.isAdmin(ctx);
      const reviewerLabel = isAdmin ? 'Eyob' : 'the job poster';

      const updated = await this.database.jobApplication.update({
        where: { id: appId },
        data: {
          ...(decision !== 'comment'
            ? { status: decision, reviewedAt: new Date() }
            : {}),
          ...(comment !== undefined ? { adminComment: comment } : {}),
        },
      });

      const dm = formatApplicantDecision(
        existing.job.title,
        decision,
        comment,
        reviewerLabel,
      );
      let dmDelivered = true;
      try {
        await this.bot.telegram.sendMessage(
          Number(existing.applicantId),
          dm,
          HTML,
        );
      } catch (error) {
        dmDelivered = false;
        this.logger.warn(
          `Could not DM applicant #${appId}: ${errorMessage(error)}`,
        );
      }

      let autoRejected = 0;
      if (decision === 'approved') {
        const others = await this.database.jobApplication.findMany({
          where: {
            jobId: existing.jobId,
            id: { not: appId },
            status: 'pending',
          },
          select: { id: true, applicantId: true },
        });
        if (others.length > 0) {
          await this.database.jobApplication.updateMany({
            where: {
              id: { in: others.map((other) => other.id) },
              status: 'pending',
            },
            data: { status: 'rejected', reviewedAt: new Date() },
          });
          autoRejected = others.length;
          const filledMsg = formatPositionFilled(existing.job.title);
          const pace = others.length > 15;
          for (const other of others) {
            try {
              await this.bot.telegram.sendMessage(
                Number(other.applicantId),
                filledMsg,
                HTML,
              );
            } catch (error) {
              this.logger.warn(
                `Could not DM auto-rejected applicant #${other.id}: ${errorMessage(error)}`,
              );
            }
            if (pace) {
              await new Promise((resolve) => setTimeout(resolve, 35));
            }
          }
        }
      }

      const actorId = ctx.from?.id;
      const otherReviewers = applicationRecipientIds(
        this.adminId,
        existing.job.postedById,
      ).filter((id) => id !== actorId);
      const actorLabel = isAdmin ? 'Eyob' : 'Job poster';
      const actionLabel = decision === 'comment' ? 'commented on' : decision;
      const syncMsg = `ℹ️ <b>${actorLabel}</b> ${actionLabel} Application #${appId} (<b>${escapeHtml(existing.job.title)}</b>, ${escapeHtml(existing.applicantName)})${comment ? `:\n<i>${escapeHtml(comment)}</i>` : '.'}`;
      const attachChannelButtons =
        !isAdmin &&
        decision === 'approved' &&
        Boolean(existing.job.channelMessageId);
      for (const otherId of otherReviewers) {
        await this.bot.telegram
          .sendMessage(otherId, syncMsg, {
            ...HTML,
            ...(attachChannelButtons && otherId === this.adminId
              ? Markup.inlineKeyboard(this.channelCloseButtons(existing.job.id))
              : {}),
          })
          .catch((error) => {
            this.logger.warn(
              `Could not sync decision on application #${appId}: ${errorMessage(error)}`,
            );
          });
      }

      this.logger.log(
        `[Audit] action=app.${decision} target=${appId} job=${existing.jobId} by=${isAdmin ? 'admin' : 'poster'} autoRejected=${autoRejected}`,
      );

      const extraNote =
        autoRejected > 0
          ? ` · auto-rejected ${autoRejected} other pending`
          : '';

      if (fromCallback) {
        await ctx.answerCbQuery(
          (decision === 'approved'
            ? dmDelivered
              ? 'Approved & notified!'
              : 'Approved (applicant blocked DM).'
            : dmDelivered
              ? 'Rejected & notified!'
              : 'Rejected (applicant blocked DM).') + extraNote,
        );
        const caption = formatApplicationCaption(updated, existing.job.title);
        const markup = Markup.inlineKeyboard([
          [callback('📝 Send Comment', `app:comment:${updated.id}`)],
        ]);
        try {
          await ctx.editMessageCaption(caption, { ...HTML, ...markup });
        } catch {
          await ctx
            .editMessageText(caption, { ...HTML, ...markup })
            .catch(() => undefined);
        }
        if (
          isAdmin &&
          decision === 'approved' &&
          existing.job.channelMessageId
        ) {
          await this.bot.telegram
            .sendMessage(
              this.adminId,
              `💼 <b>${escapeHtml(existing.job.title)}</b> (Job #${existing.job.id}) now has an approved applicant.\n\nUpdate or remove the channel post? ${CHANNEL_URL}/${existing.job.channelMessageId}`,
              {
                ...HTML,
                ...Markup.inlineKeyboard(
                  this.channelCloseButtons(existing.job.id),
                ),
              },
            )
            .catch((error) => {
              this.logger.warn(
                `Could not send channel close prompt for job #${existing.job.id}: ${errorMessage(error)}`,
              );
            });
        }
        return;
      }

      await ctx.reply(
        `✅ Updated Application #${appId} (${statusBadge(updated.status)})${dmDelivered ? ' and sent your note to the applicant.' : ' — note saved (applicant has blocked DMs).'}${extraNote}`,
      );
      if (isAdmin && decision === 'approved' && existing.job.channelMessageId) {
        await this.bot.telegram
          .sendMessage(
            this.adminId,
            `💼 <b>${escapeHtml(existing.job.title)}</b> (Job #${existing.job.id}) now has an approved applicant.\n\nUpdate or remove the channel post? ${CHANNEL_URL}/${existing.job.channelMessageId}`,
            {
              ...HTML,
              ...Markup.inlineKeyboard(
                this.channelCloseButtons(existing.job.id),
              ),
            },
          )
          .catch((error) => {
            this.logger.warn(
              `Could not send channel close prompt for job #${existing.job.id}: ${errorMessage(error)}`,
            );
          });
      }
    } finally {
      if (decision !== 'comment') this.deciding.delete(appId);
    }
  }

  private async sendApplicationReviewCard(
    app: ApplicationRecord & { cvFileId: string },
    jobTitle: string,
    chatId: number,
  ) {
    const buttons =
      app.status === 'pending'
        ? [
            [
              callback('✅ Approve', `app:approve:${app.id}`),
              callback('❌ Reject', `app:reject:${app.id}`),
            ],
            [
              callback('💬 Approve + Note', `app:approve_msg:${app.id}`),
              callback('💬 Reject + Note', `app:reject_msg:${app.id}`),
            ],
            [callback('📝 Send Comment', `app:comment:${app.id}`)],
          ]
        : [[callback('📝 Send Comment', `app:comment:${app.id}`)]];
    await this.bot.telegram.sendDocument(chatId, app.cvFileId, {
      caption: formatApplicationCaption(app, jobTitle),
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard(buttons),
    });
  }

  private async buildHomeScreen(isAdmin: boolean) {
    const [hiring, external] = await Promise.all([
      this.database.job.count({ where: { status: 'open', applyUrl: null } }),
      this.database.job.count({
        where: { status: 'open', applyUrl: { not: null } },
      }),
    ]);
    return jobsHomeScreen({ hiring, external }, isAdmin);
  }

  private serializeJob(job: {
    id: number;
    title: string;
    location: string;
    compensation: string | null;
    details: string;
    deadline: string | null;
    applyUrl: string | null;
    status: string;
    channelMessageId: number | null;
    postedAt: Date | null;
    createdAt: Date;
  }) {
    const username = this.bot.botInfo?.username;
    return {
      id: job.id,
      kind: jobKindOf(job),
      title: job.title,
      location: job.location,
      compensation: job.compensation,
      details: job.details,
      deadline: job.deadline,
      applyUrl: job.applyUrl,
      status: job.status,
      channelMessageId: job.channelMessageId,
      botApplyLink: username
        ? `https://t.me/${username}?start=apply-${job.id}`
        : null,
      channelPostLink: job.channelMessageId
        ? `${CHANNEL_URL}/${job.channelMessageId}`
        : null,
      postedAt: job.postedAt ?? job.createdAt,
      createdAt: job.createdAt,
    };
  }

  async listJobsApi(
    status: 'open' | 'closed' = 'open',
    limit = 20,
    kind?: JobKind,
  ) {
    const take = Math.max(1, Math.min(50, Math.trunc(limit) || 20));
    const jobs = await this.database.job.findMany({
      where: {
        status,
        ...(kind === 'external'
          ? { applyUrl: { not: null } }
          : kind === 'hiring'
            ? { applyUrl: null }
            : {}),
      },
      orderBy: { createdAt: 'desc' },
      take,
    });
    return jobs.map((job) => this.serializeJob(job));
  }

  async getJobApi(id: number) {
    const job = await this.database.job.findFirst({
      where: { id, status: { not: 'draft' } },
    });
    if (!job) throw new NotFoundException(`Job #${id} not found`);
    return this.serializeJob(job);
  }

  async createJobApi(dto: CreateJobDto) {
    const title = dto.title.trim();
    const location = dto.location.trim();
    const { details, postedAt } = takePostedLine(dto.details.trim());
    if (!title || !location || !details) {
      throw new BadRequestException(
        'title, location, and details cannot be empty.',
      );
    }
    const checkedUrl = validateApplyUrl(dto.applyUrl);
    if (!checkedUrl.ok) {
      throw new BadRequestException(checkedUrl.error);
    }
    const secret = findSecret(
      [
        title,
        location,
        details,
        dto.compensation ?? '',
        dto.deadline ?? '',
        checkedUrl.url ?? '',
      ].join('\n'),
    );
    if (secret) {
      throw new BadRequestException(
        `This job post seems to contain ${secret}.`,
      );
    }
    const created = await this.database.job.create({
      data: {
        title,
        location,
        details,
        compensation: dto.compensation?.trim() || null,
        deadline: dto.deadline?.trim() || null,
        applyUrl: checkedUrl.url ?? null,
        postedAt: postedAt ?? null,
        status: 'open',
        channelMessageId: null,
        postedById: BigInt(this.adminId),
      },
    });
    this.logger.log(`[Audit] action=api.job.create target=${created.id}`);

    if (dto.notifyAdmin !== false) {
      const preview = [
        `🆕 <b>New job added via API (Job #${created.id})</b>`,
        '',
        formatChannelJobPost(created),
        ...(created.applyUrl
          ? [`\n🔗 <b>Apply link:</b> ${escapeHtml(created.applyUrl)}`]
          : []),
        '',
        `Would you like to post this job to ${CHANNEL_MENTION}?`,
      ].join('\n');
      await this.bot.telegram
        .sendMessage(this.adminId, preview, {
          ...HTML,
          ...Markup.inlineKeyboard([
            [
              callback(
                '📣 Post full job to channel',
                `job:publish:${created.id}`,
              ),
            ],
            ...(created.applyUrl
              ? [
                  [
                    callback(
                      '🔗 Post full job + link to channel',
                      `job:publish_link:${created.id}`,
                    ),
                  ],
                ]
              : []),
            [
              callback(
                '📢 Tease on channel (Check bot)',
                `job:tease:${created.id}`,
              ),
            ],
            [callback('⏭️ Keep in bot only', `job:ch_keep:${created.id}`)],
          ]),
        })
        .catch((error) => {
          this.logger.warn(
            `Could not notify admin of API job #${created.id}: ${errorMessage(error)}`,
          );
        });
    }

    await this.alerts
      .notifyNewJob({ ...created, channelMessageId: null })
      .catch((error) => {
        this.logger.warn(
          `Could not send alerts for API job #${created.id}: ${errorMessage(error)}`,
        );
      });

    return this.serializeJob(created);
  }

  async closeJobApi(
    id: number,
    channelAction: 'keep' | 'edit' | 'delete' = 'keep',
  ) {
    const job = await this.database.job.findUnique({ where: { id } });
    if (!job) throw new NotFoundException(`Job #${id} not found`);

    let nextChannelMessageId = job.channelMessageId;
    if (job.channelMessageId) {
      if (channelAction === 'edit') {
        await this.bot.telegram
          .editMessageText(
            this.channelId,
            job.channelMessageId,
            undefined,
            formatChannelJobClosed(job),
            { ...HTML, reply_markup: undefined },
          )
          .catch((error) => {
            this.logger.warn(
              `API close could not edit channel post for job #${id}: ${errorMessage(error)}`,
            );
          });
      } else if (channelAction === 'delete') {
        await this.bot.telegram
          .deleteMessage(this.channelId, job.channelMessageId)
          .then(() => {
            nextChannelMessageId = null;
          })
          .catch((error) => {
            this.logger.warn(
              `API close could not delete channel post for job #${id}: ${errorMessage(error)}`,
            );
          });
      } else {
        await this.bot.telegram
          .editMessageReplyMarkup(
            this.channelId,
            job.channelMessageId,
            undefined,
            undefined,
          )
          .catch(() => undefined);
      }
    }

    const updated = await this.database.job.update({
      where: { id },
      data: {
        status: 'closed',
        channelMessageId: nextChannelMessageId,
      },
    });
    this.logger.log(
      `[Audit] action=api.job.close target=${id} channelAction=${channelAction}`,
    );
    if (job.status !== 'closed') await this.offerToAnswerWaiting(job);
    return this.serializeJob(updated);
  }

  async deleteJobApi(id: number) {
    const job = await this.database.job.findUnique({ where: { id } });
    if (!job) throw new NotFoundException(`Job #${id} not found`);

    if (job.channelMessageId) {
      await this.bot.telegram
        .deleteMessage(this.channelId, job.channelMessageId)
        .catch((error) => {
          this.logger.warn(
            `API delete could not remove channel post for job #${id}: ${errorMessage(error)}`,
          );
        });
    }
    await this.database.job.delete({ where: { id } });
    this.logger.log(`[Audit] action=api.job.delete target=${id}`);
    return { deleted: true, id };
  }
}
