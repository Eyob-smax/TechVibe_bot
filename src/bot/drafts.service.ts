import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Markup, Telegraf } from 'telegraf';
import { BotService, ChannelPost } from './bot.service.js';
import { FormattedText, TextEntity } from './utils/post-text.js';
import { findSecret } from './utils/post-rules.js';
import {
  COMMUNITY_BOT_CTA,
  communityBotButton,
  communityBotTag,
} from './utils/menu-buttons.js';

const MAX_TEXT_LENGTH = 4096;
const POST_BUTTON = 'answer:post';
const DISCARD_BUTTON = 'answer:discard';

interface Draft {
  message_id: number;
  text?: string;
  entities?: TextEntity[];
  link_preview_options?: { is_disabled?: boolean };
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Posts the admin sees first, and that go live only when they say so. */
@Injectable()
export class DraftsService {
  private readonly logger = new Logger(DraftsService.name);
  private readonly adminId: number;
  private readonly channelId: string;
  /** Drafts being handled or already posted: a double tap must not post twice. */
  private readonly closed = new Set<number>();

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly botService: BotService,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
    this.channelId = config.getOrThrow<string>('CHANNEL_ID').trim();
  }

  /** The button for something that is already a finished post. */
  postButton() {
    return Markup.inlineKeyboard([
      Markup.button.callback('📣 Post it on the channel', POST_BUTTON),
    ]);
  }

  /** Shows a finished post with its buttons. Returns whether it could be one. */
  async preview(
    ctx: Context,
    post: FormattedText,
    changeButton: string,
  ): Promise<boolean> {
    if (post.text.length > MAX_TEXT_LENGTH) {
      await ctx.reply(
        `That is ${post.text.length - MAX_TEXT_LENGTH} characters too long for one post. Send a shorter one.`,
      );
      return false;
    }
    const secret = findSecret(post.text);
    if (secret) {
      await ctx.reply(
        `🔑 This seems to contain ${secret}, so I did not make a post from it.`,
      );
      return false;
    }
    await ctx.reply(post.text, {
      entities: post.entities as never,
      ...Markup.inlineKeyboard([
        Markup.button.callback('Post it', POST_BUTTON),
        Markup.button.callback('Change', changeButton),
        Markup.button.callback('Discard', DISCARD_BUTTON),
      ]),
    });
    return true;
  }

  /** Handles Post it and Discard. Returns whether it was one of them. */
  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    if (!query || !('data' in query)) return false;
    if (![POST_BUTTON, DISCARD_BUTTON].includes(query.data)) return false;

    if (query.from.id !== this.adminId) {
      await ctx.answerCbQuery();
      return true;
    }
    const draft = query.message as unknown as Draft | undefined;
    if (!draft?.text) {
      // Telegram stops including the content of old messages.
      await ctx.answerCbQuery('This draft is too old. Make it again.');
      return true;
    }
    if (this.closed.has(draft.message_id)) {
      await ctx.answerCbQuery();
      return true;
    }

    if (this.closed.size >= 500) {
      const oldest = this.closed.values().next();
      if (!oldest.done) this.closed.delete(oldest.value);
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

  private async publish(ctx: Context, draft: Draft) {
    const username = ctx.botInfo?.username;
    const tagLine = `\n\n${communityBotTag(username)}`;
    const baseText = draft.text!;
    const text =
      !baseText.includes(COMMUNITY_BOT_CTA) &&
      baseText.length + tagLine.length <= MAX_TEXT_LENGTH
        ? `${baseText}${tagLine}`
        : baseText;
    const botBtn = communityBotButton(username);

    let sent: ChannelPost;
    try {
      // The draft is the post: what you saw is what goes out, plus the bot CTA footer.
      sent = (await this.bot.telegram.sendMessage(this.channelId, text, {
        entities: draft.entities as never,
        link_preview_options: draft.link_preview_options,
        ...(botBtn ? Markup.inlineKeyboard([[botBtn]]) : {}),
      })) as unknown as ChannelPost;
    } catch (error) {
      this.logger.error(`Could not post a draft: ${errorMessage(error)}`);
      this.closed.delete(draft.message_id);
      await ctx.answerCbQuery('Failed to post. Try again.');
      return;
    }

    // It is live now. Nothing below may suggest otherwise, or invite a repeat.
    try {
      await ctx.editMessageReplyMarkup(undefined);
      await ctx.answerCbQuery('Posted.');
      await ctx.reply(`📣 Posted: ${this.botService.linkTo(sent)}`);
    } catch (error) {
      this.logger.error(`Posted, but: ${errorMessage(error)}`);
    }
    // Telegram does not tell a bot about its own posts.
    await this.botService.saveOwnPost(sent);
  }
}
