import { Injectable, Logger } from '@nestjs/common';
import { Context } from 'telegraf';
import type { InlineKeyboardButton } from 'telegraf/types';
import { DatabaseService } from '../database/database.service.js';
import { articleTitle } from '../posts/article-search.js';
import { StatsService } from './stats.service.js';
import {
  BookmarkKind,
  bookmarksScreen,
  isBookmarkKind,
  ResolvedBookmark,
  toggleKeyboardLabel,
} from './utils/bookmarks-format.js';

const HTML = {
  parse_mode: 'HTML' as const,
  link_preview_options: { is_disabled: true },
};

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

@Injectable()
export class BookmarksService {
  private readonly logger = new Logger(BookmarksService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly stats: StatsService,
  ) {}

  async isSaved(
    userId: number,
    kind: BookmarkKind,
    itemId: number,
  ): Promise<boolean> {
    if (!userId) return false;
    const found = await this.database.bookmark.findUnique({
      where: {
        userId_kind_itemId: { userId: BigInt(userId), kind, itemId },
      },
      select: { id: true },
    });
    return found !== null;
  }

  async savedIds(
    userId: number,
    kind: BookmarkKind,
    itemIds: number[],
  ): Promise<Set<number>> {
    if (!userId || itemIds.length === 0) return new Set();
    const rows = await this.database.bookmark.findMany({
      where: {
        userId: BigInt(userId),
        kind,
        itemId: { in: itemIds },
      },
      select: { itemId: true },
    });
    return new Set(rows.map((row) => row.itemId));
  }

  async sendSaved(ctx: Context, page = 0, edit = false) {
    const userId = ctx.from?.id;
    if (!userId) return;

    const bookmarks = await this.database.bookmark.findMany({
      where: { userId: BigInt(userId) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });

    const postIds: number[] = [];
    const resourceIds: number[] = [];
    const jobIds: number[] = [];
    for (const bm of bookmarks) {
      if (bm.kind === 'post') postIds.push(bm.itemId);
      else if (bm.kind === 'resource') resourceIds.push(bm.itemId);
      else if (bm.kind === 'job') jobIds.push(bm.itemId);
    }

    const [posts, resources, jobs] = await Promise.all([
      postIds.length
        ? this.database.post.findMany({
            where: { id: { in: postIds } },
            select: { id: true, post: true, post_link: true, date: true },
          })
        : Promise.resolve(
            [] as {
              id: number;
              post: string;
              post_link: string | null;
              date: Date;
            }[],
          ),
      resourceIds.length
        ? this.database.resource.findMany({
            where: { id: { in: resourceIds } },
            select: { id: true, title: true, url: true, note: true },
          })
        : Promise.resolve(
            [] as {
              id: number;
              title: string;
              url: string | null;
              note: string | null;
            }[],
          ),
      jobIds.length
        ? this.database.job.findMany({
            where: { id: { in: jobIds }, status: { not: 'draft' } },
            select: { id: true, title: true, location: true, status: true },
          })
        : Promise.resolve(
            [] as {
              id: number;
              title: string;
              location: string;
              status: string;
            }[],
          ),
    ]);

    const postMap = new Map(posts.map((p) => [p.id, p] as const));
    const resourceMap = new Map(resources.map((r) => [r.id, r] as const));
    const jobMap = new Map(jobs.map((j) => [j.id, j] as const));

    const resolved: ResolvedBookmark[] = [];
    for (const bm of bookmarks) {
      if (bm.kind === 'post') {
        const post = postMap.get(bm.itemId);
        if (!post) continue;
        resolved.push({
          id: bm.id,
          kind: 'post',
          itemId: post.id,
          title: articleTitle(post.post),
          url: post.post_link,
          meta: post.date.toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
            year: 'numeric',
          }),
        });
      } else if (bm.kind === 'resource') {
        const res = resourceMap.get(bm.itemId);
        if (!res) continue;
        resolved.push({
          id: bm.id,
          kind: 'resource',
          itemId: res.id,
          title: res.title,
          url: res.url,
          meta: res.note ?? undefined,
        });
      } else if (bm.kind === 'job') {
        const job = jobMap.get(bm.itemId);
        if (!job) continue;
        resolved.push({
          id: bm.id,
          kind: 'job',
          itemId: job.id,
          title: job.title,
          url: null,
          meta:
            job.status === 'closed' ? `${job.location} · Closed` : job.location,
        });
      }
    }

    const screen = bookmarksScreen(resolved, page);
    const extra = {
      ...HTML,
      reply_markup: { inline_keyboard: screen.buttons },
    };
    if (edit) {
      try {
        await ctx.editMessageText(screen.text, extra);
      } catch (error) {
        if (!/message is not modified/i.test(errorMessage(error))) throw error;
      }
    } else {
      await ctx.reply(screen.text, extra);
    }
  }

  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    if (!data.startsWith('bm:')) return false;

    if (data === 'bm:here') {
      await ctx.answerCbQuery();
      return true;
    }

    if (data === 'bm:list') {
      await ctx.answerCbQuery();
      this.stats.trackFrom(ctx, 'feature', 'saved');
      await this.sendSaved(ctx, 0, false);
      return true;
    }

    const pageMatch = /^bm:page:(\d+)$/.exec(data);
    if (pageMatch) {
      await ctx.answerCbQuery();
      await this.sendSaved(ctx, Number(pageMatch[1]) || 0, true);
      return true;
    }

    const delMatch = /^bm:del:(\d+):(\d+)$/.exec(data);
    if (delMatch) {
      const userId = ctx.from?.id;
      if (!userId) {
        await ctx.answerCbQuery();
        return true;
      }
      const bookmarkId = Number(delMatch[1]);
      const page = Number(delMatch[2]) || 0;
      await this.database.bookmark.deleteMany({
        where: { id: bookmarkId, userId: BigInt(userId) },
      });
      await ctx.answerCbQuery('Removed from /saved.');
      await this.sendSaved(ctx, page, true);
      return true;
    }

    const toggleMatch = /^bm:toggle:(post|resource|job):(\d+)$/.exec(data);
    if (toggleMatch && isBookmarkKind(toggleMatch[1])) {
      await this.handleToggle(
        ctx,
        data,
        toggleMatch[1],
        Number(toggleMatch[2]),
      );
      return true;
    }

    await ctx.answerCbQuery();
    return true;
  }

  private async handleToggle(
    ctx: Context,
    callbackData: string,
    kind: BookmarkKind,
    itemId: number,
  ) {
    const userId = ctx.from?.id;
    if (!userId) {
      await ctx.answerCbQuery();
      return;
    }

    try {
      const exists = await this.itemExists(kind, itemId);
      if (!exists) {
        await ctx.answerCbQuery('That item is no longer available.', {
          show_alert: true,
        });
        return;
      }

      const key = {
        userId_kind_itemId: { userId: BigInt(userId), kind, itemId },
      };
      const existing = await this.database.bookmark.findUnique({
        where: key,
        select: { id: true },
      });

      let nowSaved: boolean;
      if (existing) {
        await this.database.bookmark.delete({ where: key });
        nowSaved = false;
        await ctx.answerCbQuery('Removed from /saved.');
      } else {
        await this.database.bookmark.create({
          data: { userId: BigInt(userId), kind, itemId },
        });
        nowSaved = true;
        this.stats.trackFrom(ctx, 'feature', 'bookmark_save');
        await ctx.answerCbQuery('🔖 Saved! View anytime with /saved');
      }

      const msg = ctx.callbackQuery?.message as
        | { reply_markup?: { inline_keyboard?: InlineKeyboardButton[][] } }
        | undefined;
      const keyboard = msg?.reply_markup?.inline_keyboard;
      if (keyboard) {
        const updated = toggleKeyboardLabel(keyboard, callbackData, nowSaved);
        if (updated) {
          await ctx
            .editMessageReplyMarkup({ inline_keyboard: updated })
            .catch(() => undefined);
        }
      }
    } catch (error) {
      this.logger.error(`Bookmark toggle failed: ${errorMessage(error)}`);
      await ctx.answerCbQuery('Could not update saved list. Try again.');
    }
  }

  private async itemExists(
    kind: BookmarkKind,
    itemId: number,
  ): Promise<boolean> {
    if (kind === 'post') {
      const row = await this.database.post.findUnique({
        where: { id: itemId },
        select: { id: true },
      });
      return row !== null;
    }
    if (kind === 'resource') {
      const row = await this.database.resource.findUnique({
        where: { id: itemId },
        select: { id: true },
      });
      return row !== null;
    }
    const row = await this.database.job.findFirst({
      where: { id: itemId, status: { not: 'draft' } },
      select: { id: true },
    });
    return row !== null;
  }
}
