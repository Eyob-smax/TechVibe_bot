import { resolve } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { Context, Input, Markup } from 'telegraf';
import { StatsService } from '../stats.service.js';
import {
  contactScreen,
  educationScreen,
  experienceHome,
  isGroup,
  jobCard,
  projectCard,
  projectList,
  projectsHome,
  RESUME_URL,
  Screen,
  skillsScreen,
} from './screens.js';
import type { Group } from './content.js';

const HTML = {
  parse_mode: 'HTML' as const,
  link_preview_options: { is_disabled: true },
};

/** Projects, experience and the resume, one message that changes in place. */
@Injectable()
export class PortfolioService {
  private readonly logger = new Logger(PortfolioService.name);
  /** Pictures Telegram already has, so each is uploaded once. */
  private readonly uploaded = new Map<string, string>();

  constructor(private readonly stats: StatsService) {}

  async sendProjects(ctx: Context) {
    await this.send(ctx, projectsHome());
  }

  async sendExperience(ctx: Context) {
    await this.send(ctx, experienceHome());
  }

  /** Telegram fetches the file, so it is always the one on the website. */
  async sendResume(ctx: Context) {
    this.stats.trackFrom(ctx, 'feature', 'resume');
    try {
      await ctx.replyWithDocument(Input.fromURL(RESUME_URL), {
        caption: '📄 Eyob Simachew, full-stack engineer, backend focused',
      });
    } catch (error) {
      this.logger.warn(`Resume not sent: ${(error as Error).message}`);
      await ctx.reply(
        'I could not send the file right now. You can open it here:',
        Markup.inlineKeyboard([Markup.button.url('📄 Resume', RESUME_URL)]),
      );
    }
  }

  /** Returns whether the pressed button belongs to the portfolio. */
  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    if (!data.startsWith('pf:')) return false;
    await ctx.answerCbQuery();

    const [, name, first = '', second = ''] = data.split(':');
    if (name === 'resume') await this.sendResume(ctx);
    else if (name === 'card' && isGroup(first)) {
      await this.showCard(ctx, first, Number(second) || 0);
    } else {
      const screen = this.screen(name, first);
      if (screen) await this.show(ctx, screen);
    }
    return true;
  }

  private screen(name: string, value: string): Screen | undefined {
    switch (name) {
      case 'projects':
        return projectsHome();
      case 'group':
        return isGroup(value) ? projectList(value) : undefined;
      case 'experience':
        return experienceHome();
      case 'job':
        return jobCard(Number(value) || 0);
      case 'skills':
        return skillsScreen();
      case 'education':
        return educationScreen();
      case 'contact':
        return contactScreen();
    }
  }

  private async send(ctx: Context, { text, buttons }: Screen) {
    await ctx.reply(text, { ...HTML, ...Markup.inlineKeyboard(buttons) });
  }

  private async show(ctx: Context, screen: Screen) {
    const message = ctx.callbackQuery?.message;
    if (message && 'photo' in message) {
      // A message with a picture cannot go back to being only text.
      await this.send(ctx, screen);
      await ctx.deleteMessage().catch(() => undefined);
      return;
    }
    await ctx.editMessageText(screen.text, {
      ...HTML,
      ...Markup.inlineKeyboard(screen.buttons),
    });
  }

  private async showCard(ctx: Context, group: Group, index: number) {
    const { slug, text, buttons } = projectCard(group, index);
    const known = this.uploaded.get(slug);
    const result = await ctx.editMessageMedia(
      {
        type: 'photo',
        media:
          known ??
          Input.fromLocalFile(resolve('assets/projects', `${slug}.jpg`)),
        caption: text,
        parse_mode: 'HTML',
      },
      Markup.inlineKeyboard(buttons),
    );
    if (typeof result === 'object' && 'photo' in result) {
      const fileId = result.photo.at(-1)?.file_id;
      if (fileId) this.uploaded.set(slug, fileId);
    }
  }
}
