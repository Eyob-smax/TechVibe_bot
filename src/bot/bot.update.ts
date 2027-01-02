import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Command,
  Ctx,
  Hears,
  Help,
  InjectBot,
  Next,
  On,
  Start,
  Update,
  Use,
} from 'nestjs-telegraf';
import { Context, Telegraf } from 'telegraf';
import { BotService } from './bot.service.js';
import { RULES } from './utils/post-rules.js';
import { NewsService } from '../news/news.service.js';
import { PostsService } from '../posts/posts.service.js';
import { Article, articleTitle } from '../posts/article-search.js';
import { DraftsService } from './drafts.service.js';
import { VoicePostsService } from './voice-posts.service.js';
import { QuestionsService } from './questions.service.js';
import { PortfolioService } from './portfolio/portfolio.service.js';
import { MenuService } from './menu.service.js';
import { SubscriptionService } from './subscription.service.js';
import { MENU, MENU_LABELS, mainKeyboard } from './utils/menu-buttons.js';
import { BIO, DESCRIPTION } from './utils/profile.js';
import { JoinLinksService } from './join-links.service.js';
import { ResourcesService } from './resources.service.js';
import { InterviewQuestionsService } from './interview-questions.service.js';
import { ReferralsService } from './referrals.service.js';
import { SubmissionsService } from './submissions.service.js';
import { StatsService } from './stats.service.js';
import { JobsService } from './jobs.service.js';
import { InlineService } from './inline.service.js';
import { BookmarksService } from './bookmarks.service.js';
import { RecapService } from './recap.service.js';
import { AlertsService } from './alerts.service.js';
import { CommunityService } from './community.service.js';
import { DailyQuestionsService } from './daily/daily-questions.service.js';
import { ContributeFormService } from './contribute-form.service.js';
import { articleBookmarkButtons } from './utils/bookmarks-format.js';
import { normalizeMissedTopic } from './utils/stats-format.js';
import { CHANNEL_MENTION, escapeHtml } from './utils/post-text.js';
import { describeUpdate, formatTraceLine } from './utils/trace.js';

const COMMANDS = [
  { command: 'start', description: 'Show the buttons' },
  { command: 'about', description: 'About Eyob and the channel' },
  { command: 'help', description: 'What I can do' },
  { command: 'rules', description: 'How I handle channel posts' },
];
const ADMIN_COMMANDS = [
  ...COMMANDS,
  { command: 'links', description: 'Join links, and who they brought' },
  { command: 'addresource', description: 'Add a resource' },
  { command: 'delresource', description: 'Delete a resource by id' },
  {
    command: 'teaseresource',
    description: 'Post a resource teaser to the channel',
  },
  { command: 'addquestion', description: 'Add an interview question' },
  { command: 'delquestion', description: 'Delete an interview question by id' },
  { command: 'pending', description: 'Review pending user submissions' },
  { command: 'stats', description: 'Bot usage, contributors, and health' },
  { command: 'postjob', description: 'Post a job opening with Apply button' },
  { command: 'applicants', description: 'View applicants for a job' },
  { command: 'closejob', description: 'Close a job opening' },
  { command: 'recap', description: 'Preview & post the weekly recap' },
  { command: 'thanks', description: 'Prepare the thank-you post' },
  { command: 'admin', description: 'Open the admin control panel' },
];
const ADMIN_HELP =
  '🎙️ Only for you: send me a voice note and I will write a post from it. You see it before it goes live.\n/links shows which links bring followers.\n/stats shows usage, top contributors, and bot health.\n/recap previews and posts the weekly recap.\n/postjob, /applicants and /closejob manage jobs & CV applications.\n/pending reviews community submissions.\n/thanks prepares a post that thanks the contributors of this month.\n/addresource, /teaseresource and /delresource manage resources.\n/addquestion (or send a Quiz Poll) and /delquestion manage interview questions.\n\nWhat everyone can do:';
const UNKNOWN_COMMAND = 'I do not know that command. Try /help.';

const isPrivate = (ctx: Context) => ctx.chat?.type === 'private';

const articleLine = ({ post, post_link, date }: Article) => {
  const title = escapeHtml(articleTitle(post));
  const day = date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return `• ${post_link ? `<a href="${escapeHtml(post_link)}">${title}</a>` : title} (${day})`;
};

@Update()
export class BotUpdate {
  private readonly logger = new Logger(BotUpdate.name);
  private readonly adminId: number;

  constructor(
    config: ConfigService,
    private readonly botService: BotService,
    private readonly newsService: NewsService,
    private readonly drafts: DraftsService,
    private readonly questions: QuestionsService,
    private readonly voicePosts: VoicePostsService,
    private readonly posts: PostsService,
    private readonly joinLinks: JoinLinksService,
    private readonly menu: MenuService,
    private readonly portfolio: PortfolioService,
    private readonly subscription: SubscriptionService,
    private readonly resources: ResourcesService,
    private readonly interviewQuestions: InterviewQuestionsService,
    private readonly referrals: ReferralsService,
    private readonly submissions: SubmissionsService,
    private readonly stats: StatsService,
    private readonly jobs: JobsService,
    private readonly inline: InlineService,
    private readonly bookmarks: BookmarksService,
    private readonly recap: RecapService,
    private readonly alerts: AlertsService,
    private readonly forms: ContributeFormService,
    private readonly community: CommunityService,
    private readonly daily: DailyQuestionsService,
    @InjectBot() private readonly bot: Telegraf,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
  }

  /** Sets the bio, the opening text and the menu. The bot works without. */
  async publishProfile() {
    try {
      await this.bot.telegram.setMyShortDescription(BIO);
      await this.bot.telegram.setMyDescription(DESCRIPTION);
      await this.bot.telegram.setMyCommands(COMMANDS);
      await this.bot.telegram.setMyCommands(ADMIN_COMMANDS, {
        scope: { type: 'chat', chat_id: this.adminId },
      });
    } catch (error) {
      this.logger.warn(`Profile not updated: ${(error as Error).message}`);
    }
  }

  /** Before everything else: in private, the bot is for subscribers only. */
  @Use()
  async onUpdate(@Ctx() ctx: Context, @Next() next: () => Promise<void>) {
    const start = performance.now();
    const trace = describeUpdate(ctx, this.adminId);
    let status: 'ok' | 'gated' | 'error' = 'ok';
    try {
      if (await this.subscription.admit(ctx)) {
        this.alerts.remember(ctx);
        await next();
      } else {
        status = 'gated';
      }
    } catch (error) {
      status = 'error';
      const msg = error instanceof Error ? error.message : String(error);
      this.stats.recordError(trace.kind, msg);
      this.logger.error(
        formatTraceLine(trace, performance.now() - start, 'error', msg),
      );
      throw error;
    } finally {
      const ms = performance.now() - start;
      this.stats.recordUpdate(ms);
      if (status !== 'error') {
        if (ms >= 1000) {
          this.logger.warn(`slow ${formatTraceLine(trace, ms, status)}`);
        } else if (
          trace.kind.startsWith('cmd:') ||
          trace.kind.startsWith('btn:') ||
          trace.kind === 'inline' ||
          trace.kind === 'channel_post'
        ) {
          this.logger.log(formatTraceLine(trace, ms, status));
        }
      }
    }
  }

  // Before the rest: @Hears and @Command also match channel posts, so a post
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
    if (await this.drafts.handleButton(ctx)) return;
    if (await this.questions.handleButton(ctx)) return;
    if (await this.voicePosts.handleButton(ctx)) return;
    if (await this.portfolio.handleButton(ctx)) return;
    if (await this.forms.handleButton(ctx)) return;
    if (await this.community.handleButton(ctx)) return;
    if (await this.resources.handleButton(ctx)) return;
    if (await this.daily.handleButton(ctx)) return;
    if (await this.interviewQuestions.handleButton(ctx)) return;
    if (await this.submissions.handleButton(ctx)) return;
    if (await this.jobs.handleButton(ctx)) return;
    if (await this.bookmarks.handleButton(ctx)) return;
    if (await this.recap.handleButton(ctx)) return;
    if (await this.alerts.handleButton(ctx)) return;
    if (await this.stats.handleButton(ctx)) return;
    if (await this.menu.handleButton(ctx)) return;
    if (await this.handleTopicButton(ctx)) return;
    await this.botService.handleCallbackQuery(ctx);
  }

  @On('chat_member')
  async onChatMember(@Ctx() ctx: Context) {
    this.subscription.onChatMember(ctx);
    await this.joinLinks.onChatMember(ctx);
    await this.referrals.onChatMember(ctx);
  }

  @On('inline_query')
  async onInlineQuery(@Ctx() ctx: Context) {
    await this.inline.handleInlineQuery(ctx);
  }

  @Start()
  async onStart(@Ctx() ctx: Context & { startPayload?: string }) {
    // From a link in the channel: t.me/<bot>?start=ask
    if (isPrivate(ctx)) {
      if (await this.menu.openLink(ctx, ctx.startPayload)) return;
      await this.menu.welcome(ctx);
    } else
      await ctx.reply(
        `Open me in private: https://t.me/${ctx.botInfo.username}`,
      );
  }

  @Command('menu')
  async onMenuCommand(@Ctx() ctx: Context) {
    if (isPrivate(ctx)) await this.menu.sendMenu(ctx);
  }

  @Command('projects')
  async onProjects(@Ctx() ctx: Context) {
    if (isPrivate(ctx)) await this.menu.open(ctx, MENU.projects);
  }

  @Command('experience')
  async onExperience(@Ctx() ctx: Context) {
    if (isPrivate(ctx)) await this.menu.open(ctx, MENU.experience);
  }

  @Command('resume')
  async onResume(@Ctx() ctx: Context) {
    if (isPrivate(ctx)) await this.portfolio.sendResume(ctx);
  }

  @Command('posts')
  async onPosts(@Ctx() ctx: Context) {
    if (isPrivate(ctx)) await this.menu.open(ctx, MENU.posts);
  }

  @Command('resources')
  async onResources(@Ctx() ctx: Context) {
    if (isPrivate(ctx)) await this.menu.open(ctx, MENU.resources);
  }

  @Command('questions')
  async onQuestions(@Ctx() ctx: Context) {
    if (isPrivate(ctx)) await this.menu.open(ctx, MENU.questions);
  }

  @Command('jobs')
  async onJobs(@Ctx() ctx: Context) {
    if (isPrivate(ctx)) await this.menu.open(ctx, MENU.jobs);
  }

  @Command('saved')
  async onSaved(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    this.stats.trackFrom(ctx, 'feature', 'saved');
    await this.bookmarks.sendSaved(ctx);
  }

  @Command('applications')
  async onApplications(@Ctx() ctx: Context) {
    if (isPrivate(ctx)) await this.jobs.sendMyApplications(ctx);
  }

  @Command('alerts')
  async onAlerts(@Ctx() ctx: Context) {
    if (isPrivate(ctx)) await this.alerts.sendChoices(ctx);
  }

  @Command('daily')
  async onDaily(@Ctx() ctx: Context) {
    if (isPrivate(ctx)) await this.daily.sendHome(ctx);
  }

  @Command('leaderboard')
  async onLeaderboard(@Ctx() ctx: Context) {
    if (isPrivate(ctx)) await this.daily.sendLeaderboard(ctx);
  }

  @Command('community')
  async onCommunity(@Ctx() ctx: Context) {
    if (isPrivate(ctx)) await this.community.sendCommunity(ctx);
  }

  @Command('thanks')
  async onThanks(@Ctx() ctx: Context) {
    if (isPrivate(ctx)) await this.community.handleThanksCommand(ctx);
  }

  @Command('admin')
  async onAdmin(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    if (ctx.from?.id !== this.adminId) {
      await ctx.reply(UNKNOWN_COMMAND);
      return;
    }
    await this.menu.sendAdminPanel(ctx);
  }

  @Command('recap')
  async onRecap(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    const text = (ctx.message as { text?: string } | undefined)?.text ?? '';
    const arg = text
      .replace(/^\/recap(?:@\w+)?/i, '')
      .trim()
      .toLowerCase();
    const forceRegen =
      ctx.from?.id === this.adminId && (arg === 'regen' || arg === 'new');
    this.stats.trackFrom(ctx, 'feature', 'recap');
    await this.recap.sendRecap(ctx, forceRegen);
  }

  @Command('postjob')
  async onPostJob(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    const { text } = ctx.message as { text: string };
    await this.jobs.handlePostJobCommand(
      ctx,
      text.replace(/^\/postjob(?:@\w+)?/i, '').trim(),
    );
  }

  @Command('closejob')
  async onCloseJob(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    const { text } = ctx.message as { text: string };
    await this.jobs.handleCloseJobCommand(
      ctx,
      text.replace(/^\/closejob(?:@\w+)?/i, '').trim(),
    );
  }

  @Command('applicants')
  async onApplicants(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    const { text } = ctx.message as { text: string };
    await this.jobs.handleApplicantsCommand(
      ctx,
      text.replace(/^\/applicants(?:@\w+)?/i, '').trim(),
    );
  }

  @Command('addresource')
  async onAddResource(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    const { text } = ctx.message as { text: string };
    const args = text.replace(/^\/addresource(?:@\w+)?/i, '').trim();
    if (args) await this.resources.receiveText(ctx, args);
    else await this.forms.start(ctx, 'resource');
  }

  @Command('delresource')
  async onDelResource(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    if (ctx.from?.id !== this.adminId) {
      await ctx.reply(UNKNOWN_COMMAND);
      return;
    }
    const { text } = ctx.message as { text: string };
    await this.resources.handleDeleteCommand(
      ctx,
      text.replace(/^\/delresource(?:@\w+)?/i, '').trim(),
    );
  }

  @Command('teaseresource')
  async onTeaseResource(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    if (ctx.from?.id !== this.adminId) {
      await ctx.reply(UNKNOWN_COMMAND);
      return;
    }
    const { text } = ctx.message as { text: string };
    await this.resources.handleTeaseCommand(
      ctx,
      text.replace(/^\/teaseresource(?:@\w+)?/i, '').trim(),
    );
  }

  @Command('addquestion')
  async onAddQuestion(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    const { text } = ctx.message as { text: string };
    await this.interviewQuestions.handleAddCommand(
      ctx,
      text.replace(/^\/addquestion(?:@\w+)?/i, '').trim(),
    );
  }

  @Command('pending')
  async onPending(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    if (ctx.from?.id !== this.adminId) {
      await ctx.reply(UNKNOWN_COMMAND);
      return;
    }
    await this.submissions.handlePendingCommand(ctx);
  }

  @Command('stats')
  async onStats(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    if (ctx.from?.id !== this.adminId) {
      await ctx.reply(UNKNOWN_COMMAND);
      return;
    }
    await this.stats.sendStats(ctx);
  }

  @Command('delquestion')
  async onDelQuestion(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    if (ctx.from?.id !== this.adminId) {
      await ctx.reply(UNKNOWN_COMMAND);
      return;
    }
    const { text } = ctx.message as { text: string };
    await this.interviewQuestions.handleDeleteCommand(
      ctx,
      text.replace(/^\/delquestion(?:@\w+)?/i, '').trim(),
    );
  }

  @Hears(MENU_LABELS)
  async onMenu(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    await this.menu.open(ctx, (ctx.message as { text: string }).text);
  }

  @Command('ask')
  async onAsk(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) {
      // Everyone here can see who is asking.
      await ctx.reply(
        `Ask me in private, so nobody sees it is you: https://t.me/${ctx.botInfo.username}?start=ask`,
      );
      return;
    }
    const { text } = ctx.message as { text: string };
    const question = text.replace(/^\/ask(?:@\w+)?/i, '').trim();
    if (question) await this.questions.receive(ctx, question);
    else await this.questions.prompt(ctx);
  }

  @Help()
  async onHelp(@Ctx() ctx: Context) {
    if (this.questions.isAdmin(ctx)) await ctx.reply(ADMIN_HELP);
    await ctx.reply(
      `💡 Send me a topic and I will find the ${CHANNEL_MENTION} articles and the latest news about it.\n/postjob submits a job opening for review.\n/applications shows the jobs you sent your CV to.\n/alerts chooses which new jobs I tell you about.\n/community shows who is here and who contributes.\n/daily opens the interview questions of today.\n/leaderboard shows who knows the most.\n/ask sends Eyob a question without your name.\n/saved shows your saved articles, resources, and jobs.\n/recap shows the latest weekly highlights.\n/about tells you what else I do, and /rules how I handle channel posts.`,
      isPrivate(ctx) ? mainKeyboard(this.questions.isAdmin(ctx)) : undefined,
    );
  }

  @Command('links')
  async onLinks(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    if (ctx.from?.id !== this.adminId) {
      await ctx.reply(UNKNOWN_COMMAND);
      return;
    }
    const { text } = ctx.message as { text: string };
    await this.joinLinks.handleCommand(
      ctx,
      text.replace(/^\/links(?:@\w+)?/i, '').trim(),
    );
  }

  @Command('about')
  async onAbout(@Ctx() ctx: Context) {
    await this.menu.sendAbout(ctx);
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
    if (!isPrivate(ctx)) return;
    if (await this.questions.handleReply(ctx)) return;

    const topic = (ctx.message as { text: string }).text.trim();
    if (topic.startsWith('/')) {
      await ctx.reply(UNKNOWN_COMMAND);
      return;
    }

    if (await this.questions.handleExpected(ctx)) return;
    if (await this.voicePosts.handleExpected(ctx)) return;
    if (await this.forms.handleExpected(ctx)) return;
    if (await this.interviewQuestions.handleExpected(ctx)) return;
    if (await this.jobs.handleExpected(ctx)) return;

    const found = await this.sendArticles(ctx, topic);
    if (found) {
      this.stats.trackFrom(ctx, 'feature', 'article_search');
    } else {
      const missed = normalizeMissedTopic(topic);
      if (missed) this.stats.trackFrom(ctx, 'search_miss', missed);
    }

    let news: string[];
    try {
      news = await this.newsService.findArticles(topic);
    } catch {
      // Someone who already has articles to read does not need to hear this.
      if (!found) {
        await ctx.reply(
          'I have no article about that, and I could not fetch the news right now. Try again later.',
        );
      }
      return;
    }

    if (news.length === 0 && !found) {
      await ctx.reply(
        this.questions.isAdmin(ctx)
          ? 'I found no article or news about that. To answer a question, press Answer under it first.'
          : 'I found no article or news about that. Try one topic, like Redis, or send /ask to ask Eyob.',
      );
    }
    for (const item of news) {
      await ctx.replyWithHTML(item, {
        link_preview_options: { is_disabled: true },
        ...(this.questions.isAdmin(ctx) && this.drafts.postButton()),
      });
    }
  }

  /** Photos, voice notes and so on: something the bot asked for, or a new post. */
  @On('message')
  async onOtherMessage(@Ctx() ctx: Context) {
    if (!isPrivate(ctx)) return;
    if (await this.questions.handleReply(ctx)) return;
    if (await this.questions.handleExpected(ctx)) return;
    if (await this.voicePosts.handleExpected(ctx)) return;
    if (await this.forms.handleExpected(ctx)) return;
    if (await this.jobs.handleDocument(ctx)) return;
    if (await this.jobs.handleExpected(ctx)) return;
    if (await this.interviewQuestions.handlePoll(ctx)) return;
    await this.voicePosts.handleVoice(ctx);
  }

  /** A topic under "Find an article". Returns whether it was one. */
  private async handleTopicButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    if (!data.startsWith('topic:')) return false;
    await ctx.answerCbQuery();
    const topic = data.slice('topic:'.length);
    if (!(await this.sendArticles(ctx, topic))) {
      await ctx.reply('I found no article about that. Try another topic.');
    }
    return true;
  }

  /** Returns whether there was anything to send. */
  private async sendArticles(ctx: Context, topic: string): Promise<boolean> {
    let articles: Article[];
    try {
      articles = await this.posts.findArticles(topic);
    } catch (error) {
      this.logger.error(`Article search failed: ${(error as Error).message}`);
      return false;
    }
    if (articles.length === 0) return false;
    const ids = articles
      .map((a) => a.id)
      .filter((id): id is number => id !== undefined);
    const savedIds = await this.bookmarks.savedIds(
      ctx.from?.id ?? 0,
      'post',
      ids,
    );
    const buttons = articleBookmarkButtons(articles, savedIds);
    await ctx.replyWithHTML(
      `📚 From ${CHANNEL_MENTION}:\n\n${articles.map(articleLine).join('\n')}`,
      {
        link_preview_options: { is_disabled: true },
        ...(buttons.length > 0
          ? { reply_markup: { inline_keyboard: buttons } }
          : {}),
      },
    );
    return true;
  }
}
