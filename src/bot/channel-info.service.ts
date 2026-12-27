import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectBot } from 'nestjs-telegraf';
import { Telegraf } from 'telegraf';
import { articleTitle } from '../posts/article-search.js';
import { PostsService } from '../posts/posts.service.js';
import { ChannelPost, parseChannelPage } from './utils/channel-page.js';
import { CHANNEL_MENTION } from './utils/post-text.js';

const POSTS = 5;
const FRESH_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 8000;

/** What is on the channel right now. */
@Injectable()
export class ChannelInfoService {
  private readonly logger = new Logger(ChannelInfoService.name);
  private readonly channelId: string;
  private readonly pageUrl: string;
  private latest?: { posts: ChannelPost[]; at: number };

  constructor(
    config: ConfigService,
    @InjectBot() private readonly bot: Telegraf,
    private readonly journal: PostsService,
  ) {
    this.channelId = config.getOrThrow<string>('CHANNEL_ID').trim();
    this.pageUrl =
      config.get<string>('CHANNEL_PAGE_URL')?.trim() ||
      `https://t.me/s/${CHANNEL_MENTION.slice(1)}`;
  }

  /** The last posts, or the last saved articles if the page is unavailable. */
  async latestPosts(): Promise<ChannelPost[]> {
    if (this.latest && Date.now() - this.latest.at < FRESH_MS) {
      return this.latest.posts;
    }
    try {
      const response = await fetch(this.pageUrl, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const posts = parseChannelPage(await response.text(), POSTS);
      if (posts.length === 0) throw new Error('no posts on the page');
      this.latest = { posts, at: Date.now() };
      return posts;
    } catch (error) {
      this.logger.warn(`Channel page not read: ${(error as Error).message}`);
      return this.latest?.posts ?? this.latestArticles();
    }
  }

  /** Undefined when Telegram does not answer. */
  async subscribers(): Promise<number | undefined> {
    try {
      return await this.bot.telegram.getChatMembersCount(this.channelId);
    } catch (error) {
      this.logger.warn(`Subscribers unknown: ${(error as Error).message}`);
      return undefined;
    }
  }

  private async latestArticles(): Promise<ChannelPost[]> {
    try {
      const articles = await this.journal.fetchPosts(undefined, POSTS);
      return articles.map(({ post, post_link, date }) => ({
        link: post_link ?? `https://t.me/${CHANNEL_MENTION.slice(1)}`,
        date,
        preview: articleTitle(post),
      }));
    } catch (error) {
      this.logger.error(`Articles not read: ${(error as Error).message}`);
      return [];
    }
  }
}
