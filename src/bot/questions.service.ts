import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Markup, Telegraf } from 'telegraf';
import { mainKeyboard } from './utils/menu-buttons.js';
import { CHANNEL_MENTION, TextEntity } from './utils/post-text.js';
import { DraftsService } from './drafts.service.js';
import { ExpectationsService } from './expectations.service.js';
import { VoiceMessage, VoiceService } from './voice.service.js';
import { StatsService } from './stats.service.js';
import { AiService } from '../ai/ai.service.js';
import {
  answerPost,
  answerPrompt,
  ASK_PROMPT,
  inboxMessage,
  MAX_QUESTION_LENGTH,
  questionIn,
} from './utils/question-text.js';

const MAX_QUESTIONS_PER_HOUR = 5;
const HOUR = 60 * 60 * 1000;
const ANSWER_BUTTON = 'question:answer';

interface TextMessage extends VoiceMessage {
  message_id: number;
  text?: string;
  entities?: TextEntity[];
  from?: { id: number };
  reply_to_message?: TextMessage;
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * Anonymous questions: a follower asks, the admin answers, the channel gets
 * both. Who asked is never stored, logged or shown.
 */
@Injectable()
export class QuestionsService {
  private readonly logger = new Logger(QuestionsService.name);
  private readonly adminId: number;
  /** When each person last asked. Only in memory, and only against flooding. */
  private readonly asked = new Map<number, number[]>();

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly drafts: DraftsService,
    private readonly expectations: ExpectationsService,
    private readonly voice: VoiceService,
    private readonly ai: AiService,
    private readonly stats: StatsService,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
  }

  isAdmin(ctx: Context): boolean {
    return ctx.from?.id === this.adminId;
  }

  async prompt(ctx: Context) {
    this.expectations.set(ctx, { kind: 'question' });
    await ctx.reply(ASK_PROMPT, {
      reply_markup: {
        force_reply: true,
        input_field_placeholder: 'Your question',
      },
    });
  }

  /** Handles replies to the bot's own messages. Returns whether it was one. */
  async handleReply(ctx: Context): Promise<boolean> {
    const message = ctx.message as unknown as TextMessage | undefined;
    const target = message?.reply_to_message;
    if (!message || !target || target.from?.id !== ctx.botInfo.id) return false;

    if (target.text === ASK_PROMPT) {
      await this.receive(ctx, message.text);
      return true;
    }
    const question = this.isAdmin(ctx) ? questionIn(target) : undefined;
    if (!question) return false;
    await this.draft(ctx, question, message);
    return true;
  }

  /**
   * Handles text typed after the bot asked for some, without using Reply.
   * Returns whether it was asked for.
   */
  async handleExpected(ctx: Context): Promise<boolean> {
    const message = ctx.message as unknown as TextMessage;
    const expected = this.expectations.get(ctx);
    if (expected?.kind === 'question') await this.receive(ctx, message.text);
    else if (expected?.kind === 'answer') {
      await this.draft(ctx, expected.question, message);
    } else return false;
    return true;
  }

  /** Passes a follower's question on to the admin. */
  async receive(ctx: Context, text: string | undefined) {
    this.expectations.clear(ctx);
    const question = text?.trim();
    if (!question) {
      await ctx.reply('I can only pass on text. Send /ask to try again.');
      return;
    }
    if (question.length > MAX_QUESTION_LENGTH) {
      await ctx.reply(
        `That is too long: ${question.length} characters, and the limit is ${MAX_QUESTION_LENGTH}. Send /ask to try again.`,
      );
      return;
    }
    const sender = ctx.from?.id ?? 0;
    if (!this.mayAsk(sender)) {
      await ctx.reply(
        `You can ask ${MAX_QUESTIONS_PER_HOUR} questions an hour. Try again later.`,
      );
      return;
    }

    const inbox = inboxMessage(question);
    try {
      await this.bot.telegram.sendMessage(this.adminId, inbox.text, {
        entities: inbox.entities as never,
        link_preview_options: { is_disabled: true },
        ...Markup.inlineKeyboard([
          Markup.button.callback('Answer', ANSWER_BUTTON),
        ]),
      });
    } catch (error) {
      // Only the reason: the question itself does not belong in the log.
      this.logger.error(`Could not deliver a question: ${errorMessage(error)}`);
      this.asked.get(sender)?.pop();
      await ctx.reply('I could not deliver your question. Try again later.');
      return;
    }
    this.stats.trackFrom(ctx, 'ask_sent');
    await ctx.reply(
      `Sent, without your name. If Eyob answers, it will be on ${CHANNEL_MENTION}.`,
      // The question box hid the buttons.
      mainKeyboard(),
    );
  }

  /** Handles Answer and Change. Returns whether it was one of them. */
  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    if (!query || !('data' in query) || query.data !== ANSWER_BUTTON) {
      return false;
    }
    const message = query.message as unknown as TextMessage | undefined;
    if (query.from.id !== this.adminId) {
      await ctx.answerCbQuery();
    } else if (!message?.text) {
      // Telegram stops including the content of old messages.
      await ctx.answerCbQuery(
        'This message is too old. Use Reply on the question instead.',
      );
    } else {
      await this.askForAnswer(ctx, questionIn(message));
    }
    return true;
  }

  private async askForAnswer(ctx: Context, question: string | undefined) {
    await ctx.answerCbQuery();
    if (!question) return;
    this.expectations.set(ctx, { kind: 'answer', question });
    const { text, entities } = answerPrompt(question);
    await ctx.reply(text, {
      entities: entities as never,
      link_preview_options: { is_disabled: true },
      reply_markup: {
        force_reply: true,
        input_field_placeholder: 'Your answer',
      },
    });
  }

  private async draft(ctx: Context, question: string, message: TextMessage) {
    let answer = message.text;
    if (this.voice.isVoice(message)) {
      answer = await this.voice.write(ctx, message, (recording) =>
        this.ai.writeAnswer(question, recording),
      );
      // The reason is already in the chat, and the bot still waits.
      if (!answer) return;
    }
    const post = answer
      ? answerPost(question, answer, message.entities)
      : undefined;
    if (!post) {
      await ctx.reply('Send your answer as text or a voice note.');
      return;
    }
    // Kept otherwise, so an answer that was refused can simply be sent again.
    if (await this.drafts.preview(ctx, post, ANSWER_BUTTON)) {
      this.expectations.clear(ctx);
    }
  }

  private mayAsk(sender: number): boolean {
    const since = Date.now() - HOUR;
    for (const [id, times] of this.asked) {
      const recent = times.filter((time) => time > since);
      if (recent.length > 0) this.asked.set(id, recent);
      else this.asked.delete(id);
    }
    const times = this.asked.get(sender) ?? [];
    if (sender !== this.adminId && times.length >= MAX_QUESTIONS_PER_HOUR) {
      return false;
    }
    this.asked.set(sender, [...times, Date.now()]);
    return true;
  }
}
