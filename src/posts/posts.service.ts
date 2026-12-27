import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { IPost } from '../bot/utils/types.js';
import { Article, searchArticles } from './article-search.js';

/** Far more than there are; only a guard against loading an endless table. */
const MAX_SEARCHED = 1000;
const ARTICLES_CACHE_TTL_MS = 60_000;

const WITH_TAGS = { PostTag: { include: { Tag: true } } };

const linkTags = (tags: string[]) =>
  tags.map((tag) => ({
    Tag: { connectOrCreate: { where: { tag }, create: { tag } } },
  }));

@Injectable()
export class PostsService {
  private articlesCache?: { expiresAt: number; items: Article[] };

  constructor(private readonly databaseService: DatabaseService) {}

  async fetchPosts(topic: string | undefined, max: number) {
    const contains = topic?.trim();
    const matches = { contains, mode: 'insensitive' as const };
    return this.databaseService.post.findMany({
      take: Math.min(Math.max(max, 1), 50),
      orderBy: { date: 'desc' },
      include: WITH_TAGS,
      where: contains
        ? {
            OR: [
              { post: matches },
              { PostTag: { some: { Tag: { tag: matches } } } },
            ],
          }
        : {},
    });
  }

  /** The journal articles that best match a topic, best first. */
  async findArticles(topic: string): Promise<Article[]> {
    const now = Date.now();
    let items: Article[];
    if (this.articlesCache && this.articlesCache.expiresAt > now) {
      items = this.articlesCache.items;
    } else {
      const posts = await this.databaseService.post.findMany({
        take: MAX_SEARCHED,
        orderBy: { date: 'desc' },
        include: WITH_TAGS,
      });
      items = posts.map(({ id, post, post_link, date, PostTag }) => ({
        id,
        post,
        post_link,
        date,
        tags: PostTag.map(({ Tag }) => Tag.tag),
      }));
      this.articlesCache = { expiresAt: now + ARTICLES_CACHE_TTL_MS, items };
    }
    return searchArticles(items, topic);
  }

  /**
   * Stores a post, unless it is already there.
   *
   * Telegram redelivers an update when the bot stops before confirming it, so
   * the same post can legitimately arrive twice ("known"). The same article
   * published again under a new link is a "repeat".
   */
  async saveNewPost(post: IPost): Promise<'saved' | 'known' | 'repeat'> {
    const existing = await this.databaseService.post.findMany({
      where: { OR: [{ post_link: post.post_link }, { post: post.post }] },
      select: { post_link: true },
    });
    if (existing.some((p) => p.post_link === post.post_link)) return 'known';
    if (existing.length > 0) return 'repeat';

    await this.databaseService.post.create({
      data: {
        post: post.post,
        post_link: post.post_link,
        date_string: post.date_string,
        date: post.date,
        updatedAt: new Date(),
        PostTag: {
          create: linkTags(post.tags),
        },
      },
    });
    this.articlesCache = undefined;
    return 'saved';
  }

  /** Returns whether anything changed; posts that were never saved do not. */
  async updateSavedPost(
    link: string,
    text: string,
    tags: string[],
  ): Promise<boolean> {
    const saved = await this.databaseService.post.findFirst({
      where: { post_link: link },
      include: WITH_TAGS,
    });
    if (!saved) return false;

    const before = saved.PostTag.map(({ Tag }) => Tag.tag).sort();
    if (saved.post === text && before.join() === [...tags].sort().join()) {
      return false;
    }
    await this.databaseService.post.update({
      where: { id: saved.id },
      data: {
        post: text,
        updatedAt: new Date(),
        PostTag: { deleteMany: {}, create: linkTags(tags) },
      },
    });
    this.articlesCache = undefined;
    return true;
  }

  async deleteAll() {
    const { count } = await this.databaseService.post.deleteMany({});
    await this.databaseService.tag.deleteMany({
      where: { PostTag: { none: {} } },
    });
    this.articlesCache = undefined;
    return { deletedCount: count, message: 'All posts deleted successfully!' };
  }
}
