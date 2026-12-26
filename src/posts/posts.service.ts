import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../database/database.service.js';
import { IPost } from '../bot/utils/types.js';

const WITH_TAGS = { PostTag: { include: { Tag: true } } };

@Injectable()
export class PostsService {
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

  /**
   * Stores a post, or returns false if it is already there.
   *
   * Telegram redelivers an update when the bot stops before confirming it, so
   * the same post can legitimately arrive twice.
   */
  async saveNewPost(post: IPost): Promise<boolean> {
    const existing = await this.databaseService.post.findFirst({
      where: { post_link: post.post_link },
      select: { id: true },
    });
    if (existing) return false;

    await this.databaseService.post.create({
      data: {
        post: post.post,
        post_link: post.post_link,
        date_string: post.date_string,
        date: post.date,
        updatedAt: new Date(),
        PostTag: {
          create: post.tags.map((tag) => ({
            Tag: { connectOrCreate: { where: { tag }, create: { tag } } },
          })),
        },
      },
    });
    return true;
  }

  async deleteAll() {
    const { count } = await this.databaseService.post.deleteMany({});
    await this.databaseService.tag.deleteMany({
      where: { PostTag: { none: {} } },
    });
    return { deletedCount: count, message: 'All posts deleted successfully!' };
  }
}
