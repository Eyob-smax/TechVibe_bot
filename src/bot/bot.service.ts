import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Markup, Telegraf } from 'telegraf';
import {
  CHANNEL_MENTION,
  FormattedText,
  ParsedPost,
  parsePost,
  reattachEntities,
  shouldSavePost,
  TextEntity,
  withFooter,
} from './utils/post-text.js';
import { PostsService } from '../posts/posts.service.js';
import { AiService } from '../ai/ai.service.js';

const MAX_TEXT_LENGTH = 4096;
const MAX_CAPTION_LENGTH = 1024;
const MAX_SUGGESTIONS = 50;
const CAPTIONED_MEDIA = [
  'photo',
  'video',
  'document',
  'audio',
  'animation',
  'voice',
];

/** The parts of a Telegram channel post this bot reads. */
export interface ChannelPost {
  message_id: number;
  /** Unix time in seconds. */
  date: number;
  chat: { id: number; username?: string };
  text?: string;
  caption?: string;
  entities?: TextEntity[];
  caption_entities?: TextEntity[];
  media_group_id?: string;
  forward_origin?: unknown;
  forward_date?: number;
  link_preview_options?: object;
  reply_markup?: object;
}

interface GrammarSuggestion {
  chatId: number;
  isCaption: boolean;
  content: FormattedText;
  linkPreviewOptions?: object;
  replyMarkup?: object;
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

@Injectable()
export class BotService implements OnModuleInit {
  private readonly logger = new Logger(BotService.name);
  private readonly suggestions = new Map<number, GrammarSuggestion>();
  private readonly adminId: number;
  private readonly channelId: string;

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly posts: PostsService,
    private readonly ai: AiService,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
    this.channelId = config.getOrThrow<string>('CHANNEL_ID').trim();
  }

  onModuleInit() {
    // Tell the admin as well; the library's own handler only writes to the log.
    this.bot.catch((error) => this.reportFailure('handling an update', error));
  }

  async onChannelPost(ctx: Context) {
    const post = ctx.channelPost as unknown as ChannelPost | undefined;
    if (!post) return;

    // The bot can be added to any channel; it must only ever edit this one.
    if (!this.isOwnChannel(post)) {
      this.logger.warn(`Ignored a post from another channel (${post.chat.id})`);
      return;
    }

    const isText = post.text !== undefined;
    // Polls, stickers and service messages have no text that could be edited.
    if (!isText && !CAPTIONED_MEDIA.some((kind) => kind in post)) return;
    // An album shows its caption only while exactly one item has one.
    if (post.media_group_id && !post.caption) return;

    const original = post.text ?? post.caption ?? '';
    const parsed = parsePost(
      original,
      post.entities ?? post.caption_entities ?? [],
    );

    // Independent steps: a database outage must not stop the tagging, and a
    // Telegram refusal must not lose the journal entry.
    await this.attempt('saving the post', () => this.savePost(post, parsed));
    await this.attempt('tagging the post', () =>
      this.tagPost(post, original, parsed),
    );
    if (parsed.wantsGrammar && parsed.body.text && !this.isForwarded(post)) {
      await this.attempt('suggesting a grammar fix', () =>
        this.suggestGrammar(post, parsed),
      );
    }
  }

  async handleCallbackQuery(ctx: Context) {
    const query = ctx.callbackQuery;
    if (!query || !('data' in query)) return;

    const match = /^post_grammar:(\d+)$/.exec(query.data);
    if (!match || query.from.id !== this.adminId) {
      await ctx.answerCbQuery();
      return;
    }

    const messageId = Number(match[1]);
    const suggestion = this.suggestions.get(messageId);
    if (!suggestion) {
      await ctx.answerCbQuery(
        'This suggestion expired when the bot restarted.',
      );
      return;
    }

    try {
      await this.editPost(
        suggestion.chatId,
        messageId,
        suggestion.isCaption,
        suggestion.content,
        {
          link_preview_options: suggestion.linkPreviewOptions,
          reply_markup: suggestion.replyMarkup,
        },
      );
    } catch (error) {
      // Kept in the map, so the button can be pressed again.
      await ctx.answerCbQuery('Failed to post.');
      await this.reportFailure('posting the grammar fix', error);
      return;
    }
    this.suggestions.delete(messageId);
    await ctx.answerCbQuery('Posted successfully!');
  }

  private isForwarded(post: ChannelPost): boolean {
    return Boolean(post.forward_origin || post.forward_date);
  }

  private isOwnChannel(post: ChannelPost): boolean {
    return (
      this.channelId === String(post.chat.id) ||
      (post.chat.username !== undefined &&
        this.channelId.toLowerCase() === `@${post.chat.username.toLowerCase()}`)
    );
  }

  private async savePost(post: ChannelPost, parsed: ParsedPost) {
    if (!shouldSavePost(parsed) || !parsed.body.text) return;

    // Telegram sends seconds, Date expects milliseconds.
    const date = new Date(post.date * 1000);
    const link = this.linkTo(post);
    const saved = await this.posts.saveNewPost({
      post: parsed.body.text,
      tags: parsed.topics,
      date,
      date_string: date.toDateString(),
      post_link: link,
    });
    if (saved) await this.notifyAdmin(`✅ Saved to your journal: ${link}`);
  }

  private async tagPost(
    post: ChannelPost,
    original: string,
    parsed: ParsedPost,
  ) {
    const tagged = parsed.noTag
      ? parsed.body
      : withFooter(parsed.body, parsed.footerTags);
    if (tagged.text === original || !tagged.text) return;

    // Telegram never allows a forwarded message to be edited.
    if (this.isForwarded(post)) return;

    const isCaption = post.text === undefined;
    const limit = isCaption ? MAX_CAPTION_LENGTH : MAX_TEXT_LENGTH;
    if (tagged.text.length > limit) {
      await this.notifyAdmin(
        `⚠️ Not tagged, it would go over Telegram's ${limit}-character limit: ${this.linkTo(post)}`,
      );
      return;
    }

    await this.editPost(post.chat.id, post.message_id, isCaption, tagged, post);
    await this.notifyAdmin(`🏷️ Tagged your post: ${this.linkTo(post)}`);
  }

  private async suggestGrammar(post: ChannelPost, parsed: ParsedPost) {
    const corrected = await this.ai.correctGrammar(parsed.body.text);
    if (corrected === parsed.body.text) {
      await this.notifyAdmin(`👌 No grammar changes for ${this.linkTo(post)}`);
      return;
    }

    // Only the body goes through the model, so it cannot touch the tags.
    const body = reattachEntities(parsed.body, corrected);
    const content = parsed.noTag ? body : withFooter(body, parsed.footerTags);
    const isCaption = post.text === undefined;
    if (
      content.text.length > (isCaption ? MAX_CAPTION_LENGTH : MAX_TEXT_LENGTH)
    ) {
      await this.notifyAdmin('⚠️ The corrected text is too long to post.');
      return;
    }

    if (
      this.suggestions.size >= MAX_SUGGESTIONS &&
      !this.suggestions.has(post.message_id)
    ) {
      const oldest = this.suggestions.keys().next();
      if (!oldest.done) this.suggestions.delete(oldest.value);
    }

    this.suggestions.set(post.message_id, {
      chatId: post.chat.id,
      isCaption,
      content,
      linkPreviewOptions: post.link_preview_options,
      replyMarkup: post.reply_markup,
    });
    await this.notifyAdmin(
      `✍️ Suggested grammar fix for ${this.linkTo(post)}:`,
    );
    await this.bot.telegram.sendMessage(this.adminId, content.text, {
      entities: content.entities as never,
      ...Markup.inlineKeyboard([
        Markup.button.callback('Post it', `post_grammar:${post.message_id}`),
      ]),
    });
  }

  private async editPost(
    chatId: number,
    messageId: number,
    isCaption: boolean,
    { text, entities }: FormattedText,
    post?: Pick<ChannelPost, 'link_preview_options' | 'reply_markup'>,
  ) {
    // Telegram drops buttons and preview settings that an edit leaves out.
    const markup = post?.reply_markup
      ? { reply_markup: post.reply_markup }
      : {};
    if (isCaption) {
      await this.bot.telegram.editMessageCaption(
        chatId,
        messageId,
        undefined,
        text,
        { caption_entities: entities, ...markup } as never,
      );
      return;
    }
    await this.bot.telegram.editMessageText(
      chatId,
      messageId,
      undefined,
      text,
      {
        entities,
        ...(post?.link_preview_options
          ? { link_preview_options: post.link_preview_options }
          : {}),
        ...markup,
      } as never,
    );
  }

  private linkTo(post: ChannelPost): string {
    // Lower case, like every link already stored: they are compared as text.
    const channel = (
      post.chat.username ?? CHANNEL_MENTION.slice(1)
    ).toLowerCase();
    return `https://t.me/${channel}/${post.message_id}`;
  }

  private async attempt(what: string, step: () => Promise<void>) {
    try {
      await step();
    } catch (error) {
      await this.reportFailure(what, error);
    }
  }

  private async reportFailure(what: string, error: unknown) {
    this.logger.error(`Failed while ${what}: ${errorMessage(error)}`);
    await this.notifyAdmin(
      `🚨 Failed while ${what}:\n${errorMessage(error).slice(0, 1000)}`,
    );
  }

  /** Plain text, and never throws: it is called from error handlers. */
  private async notifyAdmin(text: string) {
    try {
      await this.bot.telegram.sendMessage(this.adminId, text);
    } catch (error) {
      this.logger.error(`Could not message the admin: ${errorMessage(error)}`);
    }
  }
}
