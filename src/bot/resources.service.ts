import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Context, Markup, Telegraf } from 'telegraf';
import { DatabaseService } from '../database/database.service.js';
import { ExpectationsService } from './expectations.service.js';
import { QuestionsService } from './questions.service.js';
import { SubmissionsService } from './submissions.service.js';
import { StatsService } from './stats.service.js';
import { BookmarksService } from './bookmarks.service.js';
import { AlertsService } from './alerts.service.js';
import { bookmarkButtonLabel } from './utils/bookmarks-format.js';
import { CHANNEL_URL } from './utils/menu-buttons.js';
import { escapeHtml } from './utils/post-text.js';
import {
  formatChannelResourcesHubTeaser,
  formatChannelResourceTeaser,
  formatResourceCard,
  normalizeCategory,
  parseResourceInput,
  RESOURCE_CATEGORIES,
  ResourceCategory,
  resourceCategoryScreen,
  resourcesHomeScreen,
  resourceTeasePickerScreen,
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
  private readonly channelId: string;
  private readonly teasing = new Set<number>();
  private teasingHub = false;

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly database: DatabaseService,
    private readonly expectations: ExpectationsService,
    private readonly questions: QuestionsService,
    private readonly submissions: SubmissionsService,
    private readonly stats: StatsService,
    private readonly bookmarks: BookmarksService,
    private readonly alerts: AlertsService,
  ) {
    this.channelId = config.getOrThrow<string>('CHANNEL_ID').trim();
  }

  async sendHome(ctx: Context) {
    this.expectations.clear(ctx);
    const screen = await this.buildHomeScreen(this.questions.isAdmin(ctx));
    await ctx.reply(screen.text, {
      ...HTML,
      reply_markup: { inline_keyboard: screen.buttons },
    });
  }

  async openFromLink(ctx: Context, resourceId: number) {
    this.expectations.clear(ctx);
    this.stats.trackFrom(ctx, 'feature', 'resources');
    const item = await this.database.resource.findUnique({
      where: { id: resourceId },
    });
    if (!item) {
      await ctx.reply(
        'I could not find that resource — here is the full library:',
      );
      await this.sendHome(ctx);
      return;
    }
    const isAdmin = this.questions.isAdmin(ctx);
    const isSaved = await this.bookmarks.isSaved(
      ctx.from?.id ?? 0,
      'resource',
      item.id,
    );
    const category = normalizeCategory(item.category);
    const buttons = [
      ...(item.url ? [[Markup.button.url('🔗 Open Resource', item.url)]] : []),
      [
        Markup.button.callback(
          bookmarkButtonLabel('resource', item.title, isSaved),
          `bm:toggle:resource:${item.id}`,
        ),
      ],
      ...(category
        ? [
            [
              Markup.button.callback(
                `📂 More in ${RESOURCE_CATEGORIES[category]}`,
                `res:cat:${category}:0`,
              ),
            ],
          ]
        : []),
      ...(isAdmin
        ? [
            [
              Markup.button.callback(
                '📢 Tease on channel (Check bot)',
                `res:tease:${item.id}`,
              ),
            ],
            [
              Markup.button.callback(
                '🗑️ Delete resource',
                `res:del_ask:${item.id}`,
              ),
            ],
          ]
        : []),
      [Markup.button.callback('📚 All Resources', 'res:home')],
    ];
    await ctx.reply(formatResourceCard(item), {
      ...HTML,
      ...Markup.inlineKeyboard(buttons),
    });
  }

  async handleTeaseCommand(ctx: Context, args: string) {
    const trimmed = args.trim();
    if (!trimmed) {
      await this.sendTeasePicker(ctx, 0, false);
      return;
    }
    const id = Number(trimmed);
    if (!Number.isInteger(id) || id <= 0) {
      await ctx.reply(
        'Use: /teaseresource <id> (or /teaseresource to pick from a list)',
      );
      return;
    }
    await this.teaseResourceOnChannel(ctx, id, false);
  }

  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    if (!data.startsWith('res:')) return false;

    const isAdmin = this.questions.isAdmin(ctx);

    const pickMatch = /^res:tease_pick:(\d+)$/.exec(data);
    if (pickMatch) {
      await ctx.answerCbQuery();
      if (!isAdmin) return true;
      await this.sendTeasePicker(ctx, Number(pickMatch[1]), true);
      return true;
    }

    if (data === 'res:tease_hub') {
      if (!isAdmin) {
        await ctx.answerCbQuery();
        return true;
      }
      await this.teaseHubOnChannel(ctx);
      return true;
    }

    const teaseMatch = /^res:tease:(\d+)$/.exec(data);
    if (teaseMatch) {
      if (!isAdmin) {
        await ctx.answerCbQuery();
        return true;
      }
      await this.teaseResourceOnChannel(ctx, Number(teaseMatch[1]), true);
      return true;
    }

    const delAskMatch =
      /^res:del_ask:(\d+)(?::(books|videos|links|interview|pick):(\d+))?$/.exec(
        data,
      );
    if (delAskMatch) {
      if (!isAdmin) {
        await ctx.answerCbQuery();
        return true;
      }
      const id = Number(delAskMatch[1]);
      const source = delAskMatch[2];
      const page = Number(delAskMatch[3]) || 0;
      const item = await this.database.resource.findUnique({ where: { id } });
      if (!item) {
        await ctx.answerCbQuery('Resource not found.');
        return true;
      }
      const confirmCb = source
        ? `res:del:${id}:${source}:${page}`
        : `res:del:${id}`;
      const cancelCb =
        source === 'pick'
          ? `res:tease_pick:${page}`
          : source
            ? `res:cat:${source}:${page}`
            : 'res:home';
      await ctx.answerCbQuery();
      const promptText = `🗑️ <b>Delete resource #${item.id}?</b>\n\n<b>${escapeHtml(item.title)}</b>\n\nThis removes it from Resources permanently.`;
      const markup = Markup.inlineKeyboard([
        [
          Markup.button.callback('✅ Yes, delete', confirmCb),
          Markup.button.callback('❌ Cancel', cancelCb),
        ],
      ]);
      await ctx
        .editMessageText(promptText, { ...HTML, ...markup })
        .catch(() => ctx.reply(promptText, { ...HTML, ...markup }));
      return true;
    }

    const delMatch =
      /^res:del:(\d+)(?::(books|videos|links|interview|pick):(\d+))?$/.exec(
        data,
      );
    if (delMatch) {
      if (!isAdmin) {
        await ctx.answerCbQuery();
        return true;
      }
      const id = Number(delMatch[1]);
      const source = delMatch[2];
      const page = Number(delMatch[3]) || 0;
      const { count } = await this.database.resource.deleteMany({
        where: { id },
      });
      await this.database.bookmark
        .deleteMany({ where: { kind: 'resource', itemId: id } })
        .catch(() => undefined);
      if (count > 0) {
        this.logger.log(`[Audit] action=resource.delete target=${id}`);
      }
      await ctx.answerCbQuery(
        count > 0
          ? `Deleted resource #${id}.`
          : `Resource #${id} was already deleted.`,
      );
      if (source === 'pick') {
        await this.sendTeasePicker(ctx, page, true);
      } else if (source) {
        const category = normalizeCategory(source);
        if (category) await this.sendCategory(ctx, category, page, true);
      } else {
        await ctx
          .editMessageText(`🗑️ Deleted resource #${id}.`, {
            reply_markup: undefined,
          })
          .catch(() => undefined);
      }
      return true;
    }

    await ctx.answerCbQuery();

    if (data === 'res:here') return true;
    if (data === 'res:add') {
      await this.handleAddCommand(ctx, '');
      return true;
    }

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
    await this.sendCategory(ctx, category, Number(match[2]) || 0, true);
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
      await this.submissions.reportFailedAttempt(ctx, 'resource');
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
        Markup.inlineKeyboard([
          [
            Markup.button.callback(
              '📢 Tease on channel (Check bot)',
              `res:tease:${created.id}`,
            ),
            Markup.button.callback('🗑️ Delete', `res:del_ask:${created.id}`),
          ],
        ]),
      );
      await this.alerts.notifyNewResource(created);
    } catch (error) {
      this.logger.error(`Save resource failed: ${errorMessage(error)}`);
      await ctx.reply(`🚨 Could not save resource: ${errorMessage(error)}`);
    }
  }

  private async sendCategory(
    ctx: Context,
    category: ResourceCategory,
    page: number,
    edit: boolean,
  ) {
    const isAdmin = this.questions.isAdmin(ctx);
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
    if (edit) {
      try {
        await ctx.editMessageText(screen.text, {
          ...HTML,
          reply_markup: { inline_keyboard: screen.buttons },
        });
      } catch (error) {
        if (!/message is not modified/i.test(errorMessage(error))) throw error;
      }
      return;
    }
    await ctx.reply(screen.text, {
      ...HTML,
      reply_markup: { inline_keyboard: screen.buttons },
    });
  }

  private async sendTeasePicker(ctx: Context, page: number, edit: boolean) {
    const items = await this.database.resource.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    const screen = resourceTeasePickerScreen(items, page);
    if (edit) {
      try {
        await ctx.editMessageText(screen.text, {
          ...HTML,
          reply_markup: { inline_keyboard: screen.buttons },
        });
      } catch (error) {
        if (!/message is not modified/i.test(errorMessage(error))) throw error;
      }
      return;
    }
    await ctx.reply(screen.text, {
      ...HTML,
      reply_markup: { inline_keyboard: screen.buttons },
    });
  }

  private async teaseResourceOnChannel(
    ctx: Context,
    resourceId: number,
    fromCallback: boolean,
  ) {
    if (this.teasing.has(resourceId)) {
      if (fromCallback) await ctx.answerCbQuery('Already posting...');
      return;
    }
    this.teasing.add(resourceId);
    try {
      const item = await this.database.resource.findUnique({
        where: { id: resourceId },
      });
      if (!item) {
        const msg = `I found no resource #${resourceId}.`;
        if (fromCallback) await ctx.answerCbQuery(msg);
        else await ctx.reply(msg);
        return;
      }
      const username = ctx.botInfo.username;
      const deepLink = `https://t.me/${username}?start=res-${item.id}`;
      const posted = await this.bot.telegram.sendMessage(
        this.channelId,
        formatChannelResourceTeaser(item),
        {
          ...HTML,
          ...Markup.inlineKeyboard([
            [Markup.button.url('📚 Check Resource on Bot', deepLink)],
          ]),
        },
      );
      this.logger.log(
        `[Audit] action=resource.tease target=${item.id} messageId=${posted.message_id}`,
      );
      if (fromCallback) {
        await ctx.answerCbQuery('Resource teaser posted to channel!');
      }
      await ctx.reply(
        `📢 Posted resource teaser for <b>${escapeHtml(item.title)}</b>: ${CHANNEL_URL}/${posted.message_id}`,
        HTML,
      );
    } catch (error) {
      this.logger.error(
        `Could not tease resource #${resourceId}: ${errorMessage(error)}`,
      );
      if (fromCallback) {
        await ctx.answerCbQuery('Failed to post teaser to channel.');
      } else {
        await ctx.reply('🚨 Could not post resource teaser right now.');
      }
    } finally {
      this.teasing.delete(resourceId);
    }
  }

  private async teaseHubOnChannel(ctx: Context) {
    if (this.teasingHub) {
      await ctx.answerCbQuery('Already posting...');
      return;
    }
    this.teasingHub = true;
    try {
      const total = await this.database.resource.count();
      const username = ctx.botInfo.username;
      const deepLink = `https://t.me/${username}?start=resources`;
      const posted = await this.bot.telegram.sendMessage(
        this.channelId,
        formatChannelResourcesHubTeaser(total),
        {
          ...HTML,
          ...Markup.inlineKeyboard([
            [Markup.button.url('📚 Browse Resources on Bot', deepLink)],
          ]),
        },
      );
      this.logger.log(
        `[Audit] action=resource.tease_hub total=${total} messageId=${posted.message_id}`,
      );
      await ctx.answerCbQuery('Resources library teaser posted!');
      await ctx.reply(
        `📢 Posted resources library teaser: ${CHANNEL_URL}/${posted.message_id}`,
        HTML,
      );
    } catch (error) {
      this.logger.error(
        `Could not tease resources hub: ${errorMessage(error)}`,
      );
      await ctx.answerCbQuery('Failed to post teaser to channel.');
    } finally {
      this.teasingHub = false;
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
