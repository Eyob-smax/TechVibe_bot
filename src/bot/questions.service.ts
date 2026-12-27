import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Markup, Telegraf } from 'telegraf';
import { CHANNEL_MENTION, TextEntity } from './utils/post-text.js';
import { findSecret } from './utils/post-rules.js';
import {
  answerPost,
  answerPrompt,
  ASK_PROMPT,
  inboxMessage,
  MAX_QUESTION_LENGTH,
  questionIn,
} from './utils/question-text.js';

const MAX_TEXT_LENGTH = 4096;
const MAX_QUESTIONS_PER_HOUR = 5;
const HOUR = 60 * 60 * 1000;
const ANSWER_BUTTON = 'question:answer';
const POST_BUTTON = 'answer:post';
const DISCARD_BUTTON = 'answer:discard';

interface TextMessage {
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
  private readonly channelId: string;
  /** When each person last asked. Only in memory, and only against flooding. */
  private readonly asked = new Map<number, number[]>();
  /**
   * Whose next message is a question, or an answer to one. Telegram offers to
   * reply when the bot asks for something, but people often just type instead.
   */
  private readonly expecting = new Map<
    number,
    { answerTo?: string; until: number }
  >();
  /** Drafts being handled or already posted: a double tap must not post twice. */
  private readonly closed = new Set<number>();

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
    this.channelId = config.getOrThrow<string>('CHANNEL_ID').trim();
  }

  isAdmin(ctx: Context): boolean {
    return ctx.from?.id === this.adminId;
  }

  async prompt(ctx: Context) {
    this.expect(ctx, undefined);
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
    const expected = this.expecting.get(ctx.from?.id ?? 0);
    if (!expected || expected.until < Date.now()) return false;
    if (expected.answerTo === undefined) await this.receive(ctx, message.text);
    else await this.draft(ctx, expected.answerTo, message);
    return true;
  }

  private expect(ctx: Context, answerTo: string | undefined) {
    const now = Date.now();
    for (const [id, { until }] of this.expecting) {
      if (until < now) this.expecting.delete(id);
    }
    if (ctx.from)
      this.expecting.set(ctx.from.id, { answerTo, until: now + HOUR });
  }

  /** Passes a follower's question on to the admin. */
  async receive(ctx: Context, text: string | undefined) {
    this.expecting.delete(ctx.from?.id ?? 0);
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
    await ctx.reply(
      `Sent, without your name. If Eyob answers, it will be on ${CHANNEL_MENTION}.`,
    );
  }

  /** Handles the buttons under a question or draft. Returns whether it was one of them. */
  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    if (!query || !('data' in query)) return false;
    if (![ANSWER_BUTTON, POST_BUTTON, DISCARD_BUTTON].includes(query.data))
      return false;

    if (query.from.id !== this.adminId) {
      await ctx.answerCbQuery();
      return true;
    }
    const draft = query.message as unknown as TextMessage | undefined;
    if (!draft?.text) {
      // Telegram stops including the content of old messages.
      await ctx.answerCbQuery(
        'This message is too old. Use Reply on the question instead.',
      );
      return true;
    }
    if (query.data === ANSWER_BUTTON) {
      await this.askForAnswer(ctx, questionIn(draft));
      return true;
    }
    if (this.closed.has(draft.message_id)) {
      await ctx.answerCbQuery();
      return true;
    }

    this.closed.add(draft.message_id);
    if (query.data === DISCARD_BUTTON) {
      await ctx.deleteMessage();
      await ctx.answerCbQuery('Discarded.');
    } else {
      await this.publish(ctx, draft);
    }
    return true;
  }

  private async askForAnswer(ctx: Context, question: string | undefined) {
    await ctx.answerCbQuery();
    if (!question) return;
    this.expect(ctx, question);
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
    const post = message.text
      ? answerPost(question, message.text, message.entities)
      : undefined;
    if (!post) {
      await ctx.reply('Write your answer as text, so I can post it.');
      return;
    }
    if (post.text.length > MAX_TEXT_LENGTH) {
      await ctx.reply(
        `That is ${post.text.length - MAX_TEXT_LENGTH} characters too long for one post. Reply with a shorter answer.`,
      );
      return;
    }
    const secret = findSecret(post.text);
    if (secret) {
      await ctx.reply(
        `🔑 This seems to contain ${secret}, so I did not make a post from it.`,
      );
      return;
    }
    // Kept until now, so an answer that was refused can simply be typed again.
    this.expecting.delete(this.adminId);
    await ctx.reply(post.text, {
      entities: post.entities as never,
      ...Markup.inlineKeyboard([
        Markup.button.callback('Post it', POST_BUTTON),
        Markup.button.callback('Change', ANSWER_BUTTON),
        Markup.button.callback('Discard', DISCARD_BUTTON),
      ]),
    });
  }

  private async publish(ctx: Context, draft: TextMessage) {
    let messageId: number;
    try {
      // The draft is the post: what you saw is exactly what goes out.
      ({ message_id: messageId } = await this.bot.telegram.sendMessage(
        this.channelId,
        draft.text!,
        { entities: draft.entities as never },
      ));
    } catch (error) {
      this.logger.error(`Could not post an answer: ${errorMessage(error)}`);
      this.closed.delete(draft.message_id);
      await ctx.answerCbQuery('Failed to post. Try again.');
      return;
    }

    // It is live now. Nothing below may suggest otherwise, or invite a repeat.
    try {
      await ctx.editMessageReplyMarkup(undefined);
      await ctx.answerCbQuery('Posted.');
      await ctx.reply(
        `📣 Posted: https://t.me/${CHANNEL_MENTION.slice(1)}/${messageId}`,
      );
    } catch (error) {
      this.logger.error(`Posted, but: ${errorMessage(error)}`);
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
