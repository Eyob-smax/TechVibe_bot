import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import GNews from '@gnews-io/gnews-io-js';
import { CHANNEL_MENTION, escapeHtml } from '../bot/utils/post-text.js';
import { CHANNEL_TAG, NEWS_TAG } from '../bot/utils/post-rules.js';

@Injectable()
export class NewsService {
  private readonly logger = new Logger(NewsService.name);

  constructor(private readonly config: ConfigService) {}

  /** The latest article on a topic, as HTML that is ready to be a post. */
  async findArticles(topic: string): Promise<string[]> {
    try {
      const client = new GNews(this.config.getOrThrow<string>('NEWS_API_KEY'));
      const { articles } = await client.search(topic, {
        page: 1,
        max: 1,
        lang: 'en',
        sortby: 'date',
      });
      return articles.map(
        ({ title, description, url }) =>
          `<b>${escapeHtml(title?.trim() ?? '')}</b>\n\n` +
          `${escapeHtml(description?.trim() ?? '')}\n\n` +
          `<a href="${escapeHtml(url?.trim() ?? '')}"><b>Read more</b></a>\n\n` +
          `<b>${CHANNEL_MENTION}</b>\n${CHANNEL_TAG} ${NEWS_TAG}`,
      );
    } catch (error) {
      this.logger.error(`News lookup failed: ${(error as Error).message}`);
      throw error;
    }
  }
}
