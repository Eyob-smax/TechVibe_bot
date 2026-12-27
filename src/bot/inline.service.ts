import { Injectable, Logger } from '@nestjs/common';
import { Context } from 'telegraf';
import { DatabaseService } from '../database/database.service.js';
import { PostsService } from '../posts/posts.service.js';
import type { Article } from '../posts/article-search.js';
import { StatsService } from './stats.service.js';
import {
  articleInlineResult,
  jobInlineResult,
  matchJobs,
  matchProjects,
  matchResources,
  MAX_INLINE_RESULTS,
  projectInlineResult,
  resourceInlineResult,
} from './utils/inline-results.js';

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

@Injectable()
export class InlineService {
  private readonly logger = new Logger(InlineService.name);

  constructor(
    private readonly database: DatabaseService,
    private readonly posts: PostsService,
    private readonly stats: StatsService,
  ) {}

  async handleInlineQuery(ctx: Context) {
    const query = (ctx.inlineQuery?.query ?? '').trim();
    const botUsername = ctx.botInfo.username;
    this.stats.trackFrom(ctx, 'feature', 'inline');

    try {
      const [articles, jobs, resources] = await Promise.all([
        this.findArticles(query),
        this.database.job.findMany({
          where: { status: 'open' },
          orderBy: { createdAt: 'desc' },
          take: 20,
        }),
        this.database.resource.findMany({
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 50,
        }),
      ]);

      const isEmpty = query.length === 0;
      const results = [
        ...articles
          .slice(0, isEmpty ? 4 : 5)
          .map((article) => articleInlineResult(article, botUsername)),
        ...matchJobs(jobs, query, isEmpty ? 2 : 3).map((job) =>
          jobInlineResult(job, botUsername),
        ),
        ...matchResources(resources, query, isEmpty ? 2 : 3).map((item) =>
          resourceInlineResult(item, botUsername),
        ),
        ...matchProjects(query, isEmpty ? 2 : 3).map((project) =>
          projectInlineResult(project, botUsername),
        ),
      ].slice(0, MAX_INLINE_RESULTS);

      await ctx.answerInlineQuery(results, {
        cache_time: 60,
        is_personal: false,
        button: {
          text: 'Open @devwitheyob bot',
          start_parameter: 'start',
        },
      });
    } catch (error) {
      this.logger.error(`Inline query failed: ${errorMessage(error)}`);
      await ctx.answerInlineQuery([], { cache_time: 5 }).catch(() => undefined);
    }
  }

  private async findArticles(query: string): Promise<Article[]> {
    if (!query) {
      const latest = await this.database.post.findMany({
        take: 4,
        orderBy: { date: 'desc' },
        include: { PostTag: { include: { Tag: true } } },
      });
      return latest.map(({ id, post, post_link, date, PostTag }) => ({
        id,
        post,
        post_link,
        date,
        tags: PostTag.map(({ Tag }) => Tag.tag),
      }));
    }
    return this.posts.findArticles(query);
  }
}
