import { Injectable, Logger } from '@nestjs/common';
import { Context } from 'telegraf';
import { Recording } from '../ai/ai.service.js';

/** Gemini takes 20 MB per request, and base64 makes a file a third larger. */
const MAX_FILE_SIZE = 14 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 60_000;

interface VoiceFile {
  file_id: string;
  file_size?: number;
  mime_type?: string;
}

export interface VoiceMessage {
  voice?: VoiceFile;
  audio?: VoiceFile;
}

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** Gets a voice note out of Telegram and has something written from it. */
@Injectable()
export class VoiceService {
  private readonly logger = new Logger(VoiceService.name);

  isVoice(message: VoiceMessage): boolean {
    return Boolean(message.voice ?? message.audio);
  }

  /** Returns nothing if it failed, after telling the sender why. */
  async write(
    ctx: Context,
    message: VoiceMessage,
    writer: (recording: Recording) => Promise<string>,
  ): Promise<string | undefined> {
    return this.whileTyping(ctx, async () =>
      writer(await this.download(ctx, message.voice ?? message.audio!)),
    );
  }

  /** The same for work without a recording. */
  async whileTyping(
    ctx: Context,
    work: () => Promise<string>,
  ): Promise<string | undefined> {
    try {
      let text = '';
      await ctx.persistentChatAction('typing', async () => {
        text = await work();
      });
      return text;
    } catch (error) {
      this.logger.error(`Writing failed: ${errorMessage(error)}`);
      await ctx.reply(`🚨 ${errorMessage(error).slice(0, 500)}`);
      return undefined;
    }
  }

  private async download(ctx: Context, file: VoiceFile): Promise<Recording> {
    if ((file.file_size ?? 0) > MAX_FILE_SIZE) {
      throw new Error('That recording is too long for me. Send a shorter one.');
    }
    const url = await ctx.telegram.getFileLink(file.file_id);
    // The address holds the bot token, so it must not reach a message or log.
    const response = await fetch(url, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    }).catch(() => undefined);
    if (!response?.ok) {
      throw new Error(
        'I could not get the recording from Telegram. Try again.',
      );
    }
    return {
      data: Buffer.from(await response.arrayBuffer()).toString('base64'),
      mimeType: file.mime_type ?? 'audio/ogg',
    };
  }
}
