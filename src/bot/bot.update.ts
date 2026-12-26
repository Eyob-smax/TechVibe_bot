import { Command, Ctx, Hears, Help, On, Start, Update } from 'nestjs-telegraf';
import { Context } from 'telegraf';
import { BotService } from './bot.service.js';
import { RULES } from './utils/post-rules.js';
import { NewsService } from '../news/news.service.js';

@Update()
export class BotUpdate {
  constructor(
    private readonly botService: BotService,
    private readonly newsService: NewsService,
  ) {}

  // Registered first: @Hears and @Command also match channel posts, so a post
  // saying just "hi" would otherwise be answered instead of processed.
  @On('channel_post')
  async onChannelPost(@Ctx() ctx: Context) {
    await this.botService.onChannelPost(ctx);
  }

  @On('edited_channel_post')
  async onEditedChannelPost(@Ctx() ctx: Context) {
    await this.botService.onEditedChannelPost(ctx);
  }

  @On('callback_query')
  async onCallbackQuery(@Ctx() ctx: Context) {
    await this.botService.handleCallbackQuery(ctx);
  }

  @Start()
  async onStart(@Ctx() ctx: Context) {
    await ctx.reply('👋 Hello! Welcome to the TechVibe bot!');
  }

  @Help()
  async onHelp(@Ctx() ctx: Context) {
    await ctx.reply(
      '💡 Send me a topic and I will find the latest tech news about it.\n/about tells you what else I do, and /rules how I handle channel posts.',
    );
  }

  @Command('about')
  async onAbout(@Ctx() ctx: Context) {
    await ctx.reply(
      'I look after the @devwitheyob channel: I tag new posts, save articles to the dev journal on the portfolio, and suggest grammar fixes.',
    );
  }

  @Command('rules')
  async onRules(@Ctx() ctx: Context) {
    await ctx.reply(RULES);
  }

  @Hears(/^hi$/i)
  async onHi(@Ctx() ctx: Context) {
    await ctx.reply('Hey there! 👋 How can I help you today?');
  }

  @On('text')
  async onText(@Ctx() ctx: Context) {
    const topic = (ctx.message as { text: string }).text.trim();
    if (topic.startsWith('/')) {
      await ctx.reply('I do not know that command. Try /help.');
      return;
    }

    let articles: string[];
    try {
      articles = await this.newsService.findArticles(topic);
    } catch {
      await ctx.reply('I could not fetch the news right now. Try again later.');
      return;
    }

    if (articles.length === 0) {
      await ctx.reply('I found no news about that.');
      return;
    }
    for (const article of articles) await ctx.replyWithHTML(article);
  }
}
