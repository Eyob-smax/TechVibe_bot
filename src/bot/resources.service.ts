import { Injectable, Logger } from '@nestjs/common';
import { Context } from 'telegraf';
import { DatabaseService } from '../database/database.service.js';
import { ExpectationsService } from './expectations.service.js';
import { QuestionsService } from './questions.service.js';
import { SubmissionsService } from './submissions.service.js';
import { StatsService } from './stats.service.js';
import { BookmarksService } from './bookmarks.service.js';
import { AlertsService } from './alerts.service.js';
import {
  normalizeCategory,
  parseResourceInput,
  RESOURCE_CATEGORIES,
  ResourceCategory,
  resourceCategoryScreen,
  resourcesHomeScreen,
} from './utils/resources-format.js';

const HTML = {
  parse_mode: 'HTML' as const,
  link_preview_options: { is_disabled: true },
};

const ADD_PROMPT =
  'Send the resource in this format:\n\ncategory | title | url (optional) | note (optional)\n\nCategories: books, videos, links, interview\n\nExample:\nbooks | Designing Data-Intensive Applications | https://dataintensive.net | Best backend book';

const REVIEW_NOTE =
  '\n\nSubmissions go to Eyob for verification before appearing in Resources.';

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

@Injectable()
export class ResourcesService {
  private readonly logger = new Logger(ResourcesService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly expectations: ExpectationsService,
    private readonly questions: QuestionsService,
    private readonly submissions: SubmissionsService,
    private readonly stats: StatsService,
    private readonly bookmarks: BookmarksService,
    private readonly alerts: AlertsService,
  ) {}

  async sendHome(ctx: Context) {
    this.expectations.clear(ctx);
    const screen = await this.buildHomeScreen(this.questions.isAdmin(ctx));
    await ctx.reply(screen.text, {
      ...HTML,
      reply_markup: { inline_keyboard: screen.buttons },
    });
  }

  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    if (!data.startsWith('res:')) return false;
    await ctx.answerCbQuery();

    if (data === 'res:here') return true;
    if (data === 'res:add') {
      await this.handleAddCommand(ctx, '');
      return true;
    }

    const isAdmin = this.questions.isAdmin(ctx);
    if (data === 'res:home') {
      const screen = await this.buildHomeScreen(isAdmin);
      try {
        await ctx.editMessageText(screen.text, {
          ...HTML,
          reply_markup: { inline_keyboard: screen.buttons },
        });
      } catch (error) {
        if (!/message is not modified/i.test(errorMessage(error))) throw error;
      }
      return true;
    }

    const match = /^res:cat:([a-z]+):(\d+)$/.exec(data);
    if (!match) return true;
    const category = normalizeCategory(match[1]);
    if (!category) return true;
    this.stats.trackFrom(ctx, 'resource_cat', category);

    const page = Number(match[2]) || 0;
    const items = await this.database.resource.findMany({
      where: { category },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const savedIds = await this.bookmarks.savedIds(
      ctx.from?.id ?? 0,
      'resource',
      items.map((item) => item.id),
    );
    const screen = resourceCategoryScreen(
      category,
      items,
      page,
      isAdmin,
      savedIds,
    );
    try {
      await ctx.editMessageText(screen.text, {
        ...HTML,
        reply_markup: { inline_keyboard: screen.buttons },
      });
    } catch (error) {
      if (!/message is not modified/i.test(errorMessage(error))) throw error;
    }
    return true;
  }

  async handleAddCommand(ctx: Context, args: string) {
    if (!args) {
      this.expectations.set(ctx, { kind: 'resource' });
      const prompt = this.questions.isAdmin(ctx)
        ? ADD_PROMPT
        : `${ADD_PROMPT}${REVIEW_NOTE}`;
      await ctx.reply(prompt, {
        link_preview_options: { is_disabled: true },
        reply_markup: {
          force_reply: true,
          input_field_placeholder: 'category | title | url | note',
        },
      });
      return;
    }
    await this.save(ctx, args);
  }

  async handleExpected(ctx: Context): Promise<boolean> {
    const expected = this.expectations.get(ctx);
    if (expected?.kind !== 'resource') return false;
    const text = (ctx.message as { text?: string } | undefined)?.text ?? '';
    await this.save(ctx, text);
    return true;
  }

  async handleDeleteCommand(ctx: Context, args: string) {
    const id = Number(args.trim());
    if (!Number.isInteger(id) || id <= 0) {
      await ctx.reply('Use: /delresource <id>');
      return;
    }
    try {
      const { count } = await this.database.resource.deleteMany({
        where: { id },
      });
      if (count > 0) {
        this.logger.log(`[Audit] action=resource.delete target=${id}`);
      }
      await ctx.reply(
        count > 0
          ? `🗑️ Deleted resource #${id}.`
          : `I found no resource #${id}.`,
      );
    } catch (error) {
      this.logger.error(`Delete resource failed: ${errorMessage(error)}`);
      await ctx.reply(`🚨 Could not delete resource: ${errorMessage(error)}`);
    }
  }

  private async save(ctx: Context, raw: string) {
    const parsed = parseResourceInput(raw);
    if (!parsed.ok) {
      await ctx.reply(parsed.error);
      return;
    }
    if (!this.questions.isAdmin(ctx)) {
      await this.submissions.submitResource(ctx, parsed.data);
      return;
    }
    try {
      const created = await this.database.resource.create({
        data: {
          category: parsed.data.category,
          title: parsed.data.title,
          url: parsed.data.url ?? null,
          note: parsed.data.note ?? null,
        },
      });
      this.expectations.clear(ctx);
      await ctx.reply(
        `✅ Saved resource #${created.id} under ${RESOURCE_CATEGORIES[parsed.data.category]}:\n${created.title}`,
      );
      await this.alerts.notifyNewResource(created);
    } catch (error) {
      this.logger.error(`Save resource failed: ${errorMessage(error)}`);
      await ctx.reply(`🚨 Could not save resource: ${errorMessage(error)}`);
    }
  }

  private async buildHomeScreen(isAdmin: boolean) {
    const counts: Record<ResourceCategory, number> = {
      books: 0,
      videos: 0,
      links: 0,
      interview: 0,
    };
    const grouped = await this.database.resource.groupBy({
      by: ['category'],
      _count: true,
    });
    for (const row of grouped) {
      const key = normalizeCategory(row.category);
      if (key) counts[key] = row._count;
    }
    return resourcesHomeScreen(counts, isAdmin);
  }
}
