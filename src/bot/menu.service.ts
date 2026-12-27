import { Injectable } from '@nestjs/common';
import { Context, Markup } from 'telegraf';
import { ChannelInfoService } from './channel-info.service.js';
import { ExpectationsService } from './expectations.service.js';
import { PortfolioService } from './portfolio/portfolio.service.js';
import { QuestionsService } from './questions.service.js';
import { ResourcesService } from './resources.service.js';
import { InterviewQuestionsService } from './interview-questions.service.js';
import { StatsService } from './stats.service.js';
import { JobsService } from './jobs.service.js';
import { BookmarksService } from './bookmarks.service.js';
import { RecapService } from './recap.service.js';
import { FactKind, FACTS } from './utils/facts.js';
import {
  CHANNEL_URL,
  mainKeyboard,
  MENU,
  shareUrl,
  TOPICS,
} from './utils/menu-buttons.js';
import { CHANNEL_MENTION, escapeHtml } from './utils/post-text.js';

const PORTFOLIO_URL = 'https://eyobsimachew.vercel.app';
const NO_PREVIEW = { link_preview_options: { is_disabled: true } };
const TITLES: Record<FactKind, string> = {
  eyob: '👤 <b>Eyob says</b>',
  love: '❤️ <b>What Eyob loves</b>',
  channel: '📢 <b>About the channel</b>',
};

const { button } = Markup;

/** The buttons under the text field, and the screens they open. */
@Injectable()
export class MenuService {
  constructor(
    private readonly channel: ChannelInfoService,
    private readonly questions: QuestionsService,
    private readonly expectations: ExpectationsService,
    private readonly portfolio: PortfolioService,
    private readonly resources: ResourcesService,
    private readonly interviewQuestions: InterviewQuestionsService,
    private readonly stats: StatsService,
    private readonly jobs: JobsService,
    private readonly bookmarks: BookmarksService,
    private readonly recap: RecapService,
  ) {}

  async welcome(ctx: Context) {
    // Telegram sends a name as typed, and this message is plain text.
    const name = ctx.from?.first_name;
    await ctx.reply(
      `👋 Welcome${name ? `, ${name}` : ''}!\n\nI am the bot of ${CHANNEL_MENTION}. Use the buttons at the bottom to look around, or ask Eyob something without your name.\n\nYou can also just type a topic, like Redis.`,
      mainKeyboard(),
    );
    await this.sendAbout(ctx);
  }

  /** What a link like t.me/<bot>?start=projects opens. */
  async openLink(ctx: Context, payload: string | undefined): Promise<boolean> {
    if (payload === 'ask') await this.questions.prompt(ctx);
    else if (payload === 'projects') await this.portfolio.sendProjects(ctx);
    else if (payload === 'experience') await this.portfolio.sendExperience(ctx);
    else if (payload === 'resume') await this.portfolio.sendResume(ctx);
    else if (payload === 'resources') await this.resources.sendHome(ctx);
    else if (payload === 'questions')
      await this.interviewQuestions.sendHome(ctx);
    else if (payload === 'jobs') await this.jobs.sendHome(ctx);
    else if (payload === 'saved') await this.bookmarks.sendSaved(ctx);
    else if (payload === 'recap') await this.recap.sendRecap(ctx);
    else if (payload && /^apply-\d+$/.test(payload)) {
      await this.jobs.openApplyFromLink(ctx, Number(payload.slice(6)));
    } else return false;
    return true;
  }

  /** Opens the screen of a button under the text field. */
  async open(ctx: Context, label: string) {
    // Pressing a button means the last thing asked for is no longer coming.
    this.expectations.clear(ctx);
    switch (label) {
      case MENU.projects:
        this.stats.trackFrom(ctx, 'feature', 'projects');
        return this.portfolio.sendProjects(ctx);
      case MENU.experience:
        this.stats.trackFrom(ctx, 'feature', 'experience');
        return this.portfolio.sendExperience(ctx);
      case MENU.jobs:
        this.stats.trackFrom(ctx, 'feature', 'jobs');
        return this.jobs.sendHome(ctx);
      case MENU.resources:
        this.stats.trackFrom(ctx, 'feature', 'resources');
        return this.resources.sendHome(ctx);
      case MENU.questions:
        this.stats.trackFrom(ctx, 'feature', 'questions');
        return this.interviewQuestions.sendHome(ctx);
      case MENU.posts:
        this.stats.trackFrom(ctx, 'feature', 'posts');
        return this.sendPosts(ctx);
      case MENU.articles:
        this.stats.trackFrom(ctx, 'feature', 'articles');
        return this.sendTopics(ctx);
      case MENU.ask:
        this.stats.trackFrom(ctx, 'feature', 'ask');
        return this.questions.prompt(ctx);
    }
  }

  /** Returns whether the pressed button belongs to the menu. */
  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    const fact = /^fact:(eyob|love|channel):(\d+)$/.exec(data);
    if (fact) {
      await ctx.answerCbQuery();
      const screen = this.factScreen(fact[1] as FactKind, Number(fact[2]));
      await ctx.editMessageText(screen.text, screen.extra);
      return true;
    }
    if (data === 'menu:about') {
      await ctx.answerCbQuery();
      const { text, extra } = await this.aboutScreen();
      await ctx.editMessageText(text, extra);
      return true;
    }
    if (data === 'menu:posts') {
      await ctx.answerCbQuery();
      await this.sendPosts(ctx);
      return true;
    }
    return false;
  }

  private async sendPosts(ctx: Context) {
    const posts = await this.channel.latestPosts();
    if (posts.length === 0) {
      await ctx.reply(
        'I could not load the posts right now. They are all on the channel.',
        Markup.inlineKeyboard([button.url('Open the channel', CHANNEL_URL)]),
      );
      return;
    }
    await ctx.replyWithHTML(
      `📰 <b>The last ${posts.length} posts</b>\n\n${posts
        .map(
          ({ link, date, preview }, i) =>
            `${i + 1}. ${escapeHtml(preview)}\n<a href="${escapeHtml(link)}">Read it</a> · ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`,
        )
        .join('\n\n')}`,
      {
        ...NO_PREVIEW,
        ...Markup.inlineKeyboard([
          [button.url('Open the channel', CHANNEL_URL)],
          [button.url('Share it with a friend', shareUrl())],
        ]),
      },
    );
  }

  private async sendTopics(ctx: Context) {
    const rows = TOPICS.map((topic) =>
      button.callback(topic, `topic:${topic}`),
    ).flatMap((_, i, arr) => (i % 2 ? [] : [arr.slice(i, i + 2)]));
    await ctx.reply(
      '📚 Pick a topic, or type your own.',
      Markup.inlineKeyboard([
        ...rows,
        [button.callback('🔖 My Saved', 'bm:list')],
      ]),
    );
  }

  /** Who and what this is, with the way into the facts. */
  async sendAbout(ctx: Context) {
    this.expectations.clear(ctx);
    const { text, extra } = await this.aboutScreen();
    await ctx.reply(text, extra);
  }

  private async aboutScreen() {
    const subscribers = await this.channel.subscribers();
    return {
      text: [
        `📢 <b>DevWithEyob</b> (${CHANNEL_MENTION})`,
        '',
        'Tech, building projects, jobs and what Eyob learns along the way.',
        '',
        'Created: 4 May 2024',
        ...(subscribers
          ? [`Subscribers: ${subscribers.toLocaleString('en-US')}`]
          : []),
      ].join('\n'),
      extra: {
        parse_mode: 'HTML' as const,
        ...NO_PREVIEW,
        ...Markup.inlineKeyboard([
          [
            button.callback('👤 About Eyob', 'fact:eyob:0'),
            button.callback('❤️ What Eyob loves', 'fact:love:0'),
          ],
          [button.callback('🎲 Channel facts', 'fact:channel:1')],
          [button.url('Share it with a friend', shareUrl())],
        ]),
      },
    };
  }

  /** The button carries the next number, so facts come round without repeats. */
  private factScreen(kind: FactKind, index: number) {
    const facts = FACTS[kind];
    const at = index % facts.length;
    const { text, postId } = facts[at];
    const rows = [
      [
        button.callback(
          '🎲 Another one',
          `fact:${kind}:${(at + 1) % facts.length}`,
        ),
      ],
      ...(postId
        ? [[button.url('See the post', `${CHANNEL_URL}/${postId}`)]]
        : []),
      ...(kind === 'eyob'
        ? [
            [
              button.url('Portfolio', PORTFOLIO_URL),
              button.url('GitHub', 'https://github.com/Eyob-smax'),
              button.url(
                'LinkedIn',
                'https://www.linkedin.com/in/eyob-simachew',
              ),
            ],
          ]
        : []),
      [button.callback('⬅️ Back', 'menu:about')],
    ];
    return {
      text: `${TITLES[kind]}\n\n${escapeHtml(text)}`,
      extra: {
        parse_mode: 'HTML' as const,
        ...NO_PREVIEW,
        ...Markup.inlineKeyboard(rows),
      },
    };
  }
}
