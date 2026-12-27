import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Context } from 'telegraf';
import { AiService } from '../ai/ai.service.js';
import { DraftsService } from './drafts.service.js';
import { ExpectationsService } from './expectations.service.js';
import { VoiceMessage, VoiceService } from './voice.service.js';
import { parsePost, withFooter } from './utils/post-text.js';

const CHANGE_BUTTON = 'voice:change';

/** Turns the admin's voice notes into channel posts. */
@Injectable()
export class VoicePostsService {
  private readonly adminId: number;

  constructor(
    config: ConfigService,
    private readonly ai: AiService,
    private readonly voice: VoiceService,
    private readonly drafts: DraftsService,
    private readonly expectations: ExpectationsService,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
  }

  async handleVoice(ctx: Context) {
    const message = ctx.message as unknown as VoiceMessage;
    if (ctx.from?.id !== this.adminId || !this.voice.isVoice(message)) return;

    const text = await this.voice.write(ctx, message, (recording) =>
      this.ai.writePost(recording),
    );
    if (text) await this.preview(ctx, text);
  }

  /** Handles the Change button. Returns whether it was that one. */
  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    if (!query || !('data' in query) || query.data !== CHANGE_BUTTON) {
      return false;
    }
    const draft = (query.message as { text?: string } | undefined)?.text;
    if (query.from.id !== this.adminId) {
      await ctx.answerCbQuery();
    } else if (!draft) {
      await ctx.answerCbQuery('This draft is too old. Send the voice again.');
    } else {
      await ctx.answerCbQuery();
      this.expectations.set(ctx, { kind: 'change', draft });
      await ctx.reply(
        'What should I change? Type it or send a voice note, like "make it shorter" or "in English".',
        { reply_markup: { force_reply: true } },
      );
    }
    return true;
  }

  /** Makes the change the bot asked about. Returns whether it had asked. */
  async handleExpected(ctx: Context): Promise<boolean> {
    const expected = this.expectations.get(ctx);
    if (expected?.kind !== 'change') return false;

    const message = ctx.message as unknown as VoiceMessage & { text?: string };
    // The footer is the bot's own work, and not up for rewriting.
    const { body, topics } = parsePost(expected.draft);
    const { text: change } = message;
    let text: string | undefined;
    if (change) {
      text = await this.voice.whileTyping(ctx, () =>
        this.ai.changePost(body.text, change),
      );
    } else if (this.voice.isVoice(message)) {
      text = await this.voice.write(ctx, message, (recording) =>
        this.ai.changePost(body.text, recording),
      );
    } else {
      await ctx.reply('Tell me what to change as text or a voice note.');
      return true;
    }
    if (text && (await this.preview(ctx, text, topics))) {
      this.expectations.clear(ctx);
    }
    return true;
  }

  private preview(ctx: Context, text: string, tags: string[] = []) {
    const { body, footerTags, suggestedTags } = parsePost(text);
    // A changed post keeps its tags; new ones are picked only for a new post.
    const added = tags.length
      ? footerTags.filter((tag) => !suggestedTags.includes(tag))
      : footerTags;
    return this.drafts.preview(
      ctx,
      withFooter(body, [...tags, ...added]),
      CHANGE_BUTTON,
    );
  }
}
