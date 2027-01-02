import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Context, Markup } from 'telegraf';
import { DatabaseService } from '../database/database.service.js';
import { CreateInterviewQuestionDto } from './dto/interview-questions.dto.js';
import { ExpectationsService } from './expectations.service.js';
import { QuestionsService } from './questions.service.js';
import { ReferralsService } from './referrals.service.js';
import { SubmissionsService } from './submissions.service.js';
import { StatsService } from './stats.service.js';
import {
  FREE_PREVIEW_COUNT,
  parseQuestionInput,
  REQUIRED_INVITES,
  validateQuestion,
} from './utils/interview-question.js';
import { CHANNEL_URL } from './utils/menu-buttons.js';
import { findSecret } from './utils/post-rules.js';
import { escapeHtml } from './utils/post-text.js';

const HTML = {
  parse_mode: 'HTML' as const,
  link_preview_options: { is_disabled: true },
};

const ADD_PROMPT =
  'Send a native Telegram Quiz Poll right here (make sure Quiz mode is on and pick the right answer), or paste a question in this format:\n\nQuestion text\n- Option A\n- Option B *\n> Optional explanation';

const REVIEW_NOTE =
  '\n\nSubmissions go to Eyob for verification before appearing in Interview Questions.';

const { callback, url } = Markup.button;

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

interface PollLike {
  type?: string;
  question?: string;
  options?: { text: string }[];
  correct_option_id?: number;
  explanation?: string;
}

@Injectable()
export class InterviewQuestionsService {
  private readonly logger = new Logger(InterviewQuestionsService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly expectations: ExpectationsService,
    private readonly questions: QuestionsService,
    private readonly referrals: ReferralsService,
    private readonly submissions: SubmissionsService,
    private readonly stats: StatsService,
  ) {}

  async sendHome(ctx: Context) {
    this.expectations.clear(ctx);
    const screen = await this.buildHome(ctx);
    await ctx.reply(screen.text, {
      ...HTML,
      reply_markup: { inline_keyboard: screen.buttons },
    });
  }

  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    if (!data.startsWith('iq:')) return false;

    if (data === 'iq:home') {
      await ctx.answerCbQuery();
      const screen = await this.buildHome(ctx);
      await ctx.editMessageText(screen.text, {
        ...HTML,
        reply_markup: { inline_keyboard: screen.buttons },
      });
      return true;
    }

    if (data === 'iq:lock') {
      await ctx.answerCbQuery();
      await this.sendLockScreen(ctx);
      return true;
    }

    if (data === 'iq:check') {
      await this.handleCheck(ctx);
      return true;
    }

    if (data === 'iq:add') {
      await ctx.answerCbQuery();
      await this.handleAddCommand(ctx, '');
      return true;
    }

    const match = /^iq:q:(\d+)$/.exec(data);
    if (!match) {
      await ctx.answerCbQuery();
      return true;
    }
    await ctx.answerCbQuery();
    await this.sendQuestion(ctx, Number(match[1]));
    return true;
  }

  async handleAddCommand(ctx: Context, args: string) {
    if (!args) {
      this.expectations.set(ctx, { kind: 'interview_question' });
      const prompt = this.questions.isAdmin(ctx)
        ? ADD_PROMPT
        : `${ADD_PROMPT}${REVIEW_NOTE}`;
      await ctx.reply(prompt, {
        reply_markup: {
          force_reply: true,
          input_field_placeholder: 'Paste question or send a Quiz Poll',
        },
      });
      return;
    }
    await this.saveFromText(ctx, args);
  }

  async handleExpected(ctx: Context): Promise<boolean> {
    const expected = this.expectations.get(ctx);
    if (expected?.kind !== 'interview_question') return false;
    const text = (ctx.message as { text?: string } | undefined)?.text ?? '';
    await this.saveFromText(ctx, text);
    return true;
  }

  async handlePoll(ctx: Context): Promise<boolean> {
    const poll = (ctx.message as { poll?: PollLike } | undefined)?.poll;
    if (!poll) return false;

    if (poll.type !== 'quiz' || poll.correct_option_id === undefined) {
      await ctx.reply(
        'Switch the poll to Quiz mode and pick the right answer so I can save it.',
      );
      return true;
    }

    const checked = validateQuestion({
      question: poll.question ?? '',
      options: (poll.options ?? []).map((opt) => opt.text),
      correctOptionId: poll.correct_option_id,
      explanation: poll.explanation,
    });
    if (!checked.ok) {
      await ctx.reply(checked.error);
      await this.submissions.reportFailedAttempt(ctx, 'interview_question');
      return true;
    }
    if (this.questions.isAdmin(ctx)) {
      await this.createQuestion(ctx, checked.data);
    } else {
      await this.submissions.submitQuestion(ctx, checked.data);
    }
    return true;
  }

  async handleDeleteCommand(ctx: Context, args: string) {
    const id = Number(args.trim());
    if (!Number.isInteger(id) || id <= 0) {
      await ctx.reply('Use: /delquestion <id>');
      return;
    }
    try {
      const { count } = await this.database.interviewQuestion.deleteMany({
        where: { id },
      });
      if (count > 0) {
        this.logger.log(`[Audit] action=question.delete target=${id}`);
      }
      await ctx.reply(
        count > 0
          ? `🗑️ Deleted interview question #${id}.`
          : `I found no interview question #${id}.`,
      );
    } catch (error) {
      this.logger.error(`Delete question failed: ${errorMessage(error)}`);
      await ctx.reply(`🚨 Could not delete question: ${errorMessage(error)}`);
    }
  }

  private async saveFromText(ctx: Context, raw: string) {
    const parsed = parseQuestionInput(raw);
    if (!parsed.ok) {
      await ctx.reply(parsed.error);
      await this.submissions.reportFailedAttempt(ctx, 'interview_question');
      return;
    }
    if (this.questions.isAdmin(ctx)) {
      await this.createQuestion(ctx, parsed.data);
    } else {
      await this.submissions.submitQuestion(ctx, parsed.data);
    }
  }

  private async createQuestion(
    ctx: Context,
    data: {
      question: string;
      options: string[];
      correctOptionId: number;
      explanation?: string;
    },
  ) {
    try {
      const saved = await this.database.interviewQuestion.create({ data });
      const total = await this.database.interviewQuestion.count();
      this.expectations.clear(ctx);
      await ctx.reply(
        `✅ Saved interview question #${saved.id} (${total} total).`,
      );
    } catch (error) {
      this.logger.error(`Save question failed: ${errorMessage(error)}`);
      await ctx.reply(`🚨 Could not save question: ${errorMessage(error)}`);
    }
  }

  private async buildHome(ctx: Context) {
    const userId = ctx.from?.id ?? 0;
    const isAdmin = this.questions.isAdmin(ctx);
    const [total, invites] = await Promise.all([
      this.database.interviewQuestion.count(),
      this.referrals.inviteCount(userId),
    ]);

    if (total === 0) {
      return {
        text: [
          '🎯 <b>Interview Questions</b>',
          '',
          'No interview questions added yet. Check back soon!',
          ...(isAdmin
            ? ['', '<i>Admin: /addquestion or send a Quiz Poll</i>']
            : []),
        ].join('\n'),
        buttons: [
          [url('📢 Open the channel', CHANNEL_URL)],
          [
            callback(
              isAdmin ? '➕ Add a question' : '➕ Suggest a question',
              'iq:add',
            ),
          ],
        ],
      };
    }

    const unlocked =
      isAdmin || invites >= REQUIRED_INVITES || total <= FREE_PREVIEW_COUNT;
    if (unlocked) {
      return {
        text: [
          '🎯 <b>Interview Questions</b>',
          '',
          `Real interview questions from Eyob, as interactive Telegram quizzes. All <b>${total}</b> are unlocked!`,
          ...(isAdmin
            ? [
                '',
                '<i>Admin: /addquestion, send a Quiz Poll, or /delquestion &lt;id&gt;</i>',
              ]
            : []),
        ].join('\n'),
        buttons: [
          [callback(`▶️ Start (1 of ${total})`, 'iq:q:0')],
          [
            callback(
              isAdmin ? '➕ Add a question' : '➕ Suggest a question',
              'iq:add',
            ),
          ],
        ],
      };
    }

    return {
      text: [
        '🎯 <b>Interview Questions</b>',
        '',
        `Real interview questions from Eyob, as interactive Telegram quizzes.`,
        `Try the first <b>${FREE_PREVIEW_COUNT}</b> for free. Invite <b>${REQUIRED_INVITES}</b> friends to unlock all <b>${total}</b> (${invites}/${REQUIRED_INVITES} joined).`,
      ].join('\n'),
      buttons: [
        [
          callback(
            `▶️ Try free preview (1 of ${FREE_PREVIEW_COUNT})`,
            'iq:q:0',
          ),
        ],
        [
          callback(
            `🎁 Invite ${REQUIRED_INVITES} friends to unlock all`,
            'iq:lock',
          ),
        ],
        [
          callback(
            isAdmin ? '➕ Add a question' : '➕ Suggest a question',
            'iq:add',
          ),
        ],
      ],
    };
  }

  private async sendQuestion(ctx: Context, index: number) {
    const userId = ctx.from?.id ?? 0;
    const isAdmin = this.questions.isAdmin(ctx);
    const [items, invites] = await Promise.all([
      this.database.interviewQuestion.findMany({ orderBy: { id: 'asc' } }),
      this.referrals.inviteCount(userId),
    ]);
    const total = items.length;
    if (total === 0) {
      await ctx.reply('No interview questions added yet. Check back soon!');
      return;
    }

    const unlocked = isAdmin || invites >= REQUIRED_INVITES;
    if (index >= FREE_PREVIEW_COUNT && !unlocked) {
      await this.sendLockScreen(ctx);
      return;
    }

    const at = Math.min(Math.max(index, 0), total - 1);
    const q = items[at];
    const nextIndex = at + 1;

    const buttons =
      nextIndex < total
        ? nextIndex >= FREE_PREVIEW_COUNT && !unlocked
          ? [
              [
                callback(
                  `🔒 Unlock remaining (${total - FREE_PREVIEW_COUNT} more)`,
                  'iq:lock',
                ),
              ],
            ]
          : [
              [
                callback(
                  `Next question (${nextIndex + 1} of ${unlocked ? total : Math.min(total, FREE_PREVIEW_COUNT)}) ▶️`,
                  `iq:q:${nextIndex}`,
                ),
              ],
            ]
        : [
            [
              callback('🔁 Start over', 'iq:q:0'),
              callback('📚 Resources', 'res:home'),
            ],
          ];

    await ctx.replyWithQuiz(q.question, q.options, {
      correct_option_id: q.correctOptionId,
      ...(q.explanation ? { explanation: q.explanation } : {}),
      ...Markup.inlineKeyboard(buttons),
    });
    this.stats.trackFrom(ctx, 'quiz_played');
  }

  private async sendLockScreen(ctx: Context) {
    const userId = ctx.from?.id ?? 0;
    const total = await this.database.interviewQuestion.count();
    const { inviteUrl, count } = await this.referrals.getOrCreateInvite(userId);
    const shareText = encodeURIComponent(
      'Check out DevWithEyob — tech tips, projects, jobs, and real interview questions!',
    );
    const shareLink = `https://t.me/share/url?url=${encodeURIComponent(inviteUrl)}&text=${shareText}`;
    const remaining = Math.max(0, total - FREE_PREVIEW_COUNT);

    await ctx.reply(
      [
        `🔒 <b>Unlock ${remaining > 0 ? `${remaining} more` : 'all'} interview questions</b>`,
        '',
        `Invite <b>${REQUIRED_INVITES}</b> friends to join the channel with your personal link:`,
        escapeHtml(inviteUrl),
        '',
        `Progress: <b>${count}/${REQUIRED_INVITES}</b> joined`,
      ].join('\n'),
      {
        ...HTML,
        ...Markup.inlineKeyboard([
          [url('📤 Share invite link', shareLink)],
          [callback('🔄 Check my progress', 'iq:check')],
        ]),
      },
    );
  }

  private async handleCheck(ctx: Context) {
    const userId = ctx.from?.id ?? 0;
    const isAdmin = this.questions.isAdmin(ctx);
    const [count, total] = await Promise.all([
      this.referrals.inviteCount(userId),
      this.database.interviewQuestion.count(),
    ]);

    if (isAdmin || count >= REQUIRED_INVITES) {
      await ctx.answerCbQuery('Unlocked!');
      const next = Math.min(FREE_PREVIEW_COUNT, Math.max(0, total - 1));
      await ctx.editMessageText(
        `🔓 <b>Unlocked!</b> All ${total} interview questions are ready.`,
        {
          ...HTML,
          ...Markup.inlineKeyboard([
            [callback(`▶️ Continue (Question ${next + 1})`, `iq:q:${next}`)],
          ]),
        },
      );
      return;
    }

    await ctx.answerCbQuery(
      `Still ${count}/${REQUIRED_INVITES} friends joined. Share your link and try again!`,
      { show_alert: true },
    );
  }

  async listQuestionsApi(limit = 20) {
    const take = Math.max(1, Math.min(50, Math.trunc(limit) || 20));
    return this.database.interviewQuestion.findMany({
      orderBy: { createdAt: 'desc' },
      take,
      select: {
        id: true,
        question: true,
        options: true,
        correctOptionId: true,
        explanation: true,
        createdAt: true,
      },
    });
  }

  async createQuestionApi(dto: CreateInterviewQuestionDto) {
    const checked = validateQuestion({
      question: dto.question,
      options: dto.options,
      correctOptionId: dto.correctOptionId,
      explanation: dto.explanation,
    });
    if (!checked.ok) {
      throw new BadRequestException(checked.error);
    }
    const secret = findSecret(
      [
        checked.data.question,
        ...checked.data.options,
        checked.data.explanation ?? '',
      ].join('\n'),
    );
    if (secret) {
      throw new BadRequestException(
        `This question seems to contain ${secret}.`,
      );
    }
    const saved = await this.database.interviewQuestion.create({
      data: checked.data,
    });
    const total = await this.database.interviewQuestion.count();
    this.logger.log(`[Audit] action=api.question.create target=${saved.id}`);
    return {
      id: saved.id,
      question: saved.question,
      options: saved.options,
      correctOptionId: saved.correctOptionId,
      explanation: saved.explanation,
      total,
    };
  }

  async deleteQuestionApi(id: number) {
    const { count } = await this.database.interviewQuestion.deleteMany({
      where: { id },
    });
    if (count === 0) {
      throw new NotFoundException(`Interview question #${id} not found`);
    }
    this.logger.log(`[Audit] action=api.question.delete target=${id}`);
    return { deleted: true, id };
  }
}
