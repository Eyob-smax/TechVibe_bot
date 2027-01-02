import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Context } from 'telegraf';
import { DatabaseService } from '../database/database.service.js';
import { CreateInterviewQuestionDto } from './dto/interview-questions.dto.js';
import { dayOf } from './daily/rules.js';
import { ExpectationsService } from './expectations.service.js';
import { QuestionsService } from './questions.service.js';
import { SubmissionsService } from './submissions.service.js';
import {
  parseQuestionInput,
  validateQuestion,
} from './utils/interview-question.js';
import { findSecret } from './utils/post-rules.js';

const ADD_PROMPT =
  'Send a native Telegram Quiz Poll right here (make sure Quiz mode is on and pick the right answer), or paste a question in this format:\n\nQuestion text\n- Option A\n- Option B *\n> Optional explanation';

const REVIEW_NOTE =
  '\n\nSubmissions go to Eyob for verification before they become a daily question.';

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
    private readonly submissions: SubmissionsService,
  ) {}

  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    if (!data.startsWith('iq:')) return false;
    await ctx.answerCbQuery();
    if (data === 'iq:add') await this.handleAddCommand(ctx, '');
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

  async listQuestionsApi(limit = 20) {
    const take = Math.max(1, Math.min(50, Math.trunc(limit) || 20));
    return this.database.interviewQuestion.findMany({
      // Anyone can read this, so it must not give away today's answers.
      where: { askedOn: { lt: dayOf(new Date()) } },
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
