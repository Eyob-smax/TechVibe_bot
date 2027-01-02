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
import { SubmissionsService } from './submissions.service.js';
import { JoinLinksService } from './join-links.service.js';
import { AlertsService } from './alerts.service.js';
import { CommunityService } from './community.service.js';
import { DailyQuestionsService } from './daily/daily-questions.service.js';
import { ContributeFormService } from './contribute-form.service.js';
import { FactKind, FACTS } from './utils/facts.js';
import {
  ADMIN_MENU,
  adminKeyboard,
  CHANNEL_URL,
  CONTRIBUTE_MENU,
  contributeKeyboard,
  isMenuScreen,
  mainKeyboard,
  MENU,
  MenuScreen,
  moreButtons,
  screenOf,
  shareUrl,
  TOPICS,
  workButtons,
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
    private readonly submissions: SubmissionsService,
    private readonly joinLinks: JoinLinksService,
    private readonly alerts: AlertsService,
    private readonly community: CommunityService,
    private readonly daily: DailyQuestionsService,
    private readonly forms: ContributeFormService,
  ) {}

  async welcome(ctx: Context) {
    // Telegram sends a name as typed, and this message is plain text.
    const isAdmin = this.questions.isAdmin(ctx);
    if (isAdmin) {
      await ctx.reply(
        `👋 Welcome back, Eyob (Admin)!\n\nYour admin controls are at the top of the keyboard. Tap ${ADMIN_MENU.panel} anytime, send a voice note to draft a post, or pick a button below.\n\nBuilt by ${CHANNEL_MENTION}`,
        mainKeyboard(true),
      );
      await this.sendAdminPanel(ctx);
      return;
    }
    const name = ctx.from?.first_name;
    await ctx.reply(
      `👋 Welcome${name ? `, ${name}` : ''}!\n\nWelcome to the ${CHANNEL_MENTION} community collection center — jobs, interview prep, resources, tech news, and Eyob's CV. Everything is right in the buttons below, or type any topic.\n\nBuilt by ${CHANNEL_MENTION}`,
      mainKeyboard(false),
    );
    await this.sendAbout(ctx);
    await this.alerts.askOnce(ctx);
  }

  async sendAdminPanel(ctx: Context) {
    if (!this.questions.isAdmin(ctx)) return;
    this.expectations.clear(ctx);
    await ctx.replyWithHTML(
      [
        '🛡️ <b>Admin Panel — Eyob</b>',
        '',
        'All admin controls are on the buttons below.',
        `• Activity alerts: <b>${this.stats.isAlertsEnabled() ? 'ON' : 'PAUSED'}</b> (anonymous 5-min digest)`,
        '• Send a voice note anytime to draft a channel post',
        '• Manage items: /closejob &lt;id&gt; · /delresource &lt;id&gt; · /delquestion &lt;id&gt;',
        '',
        `<i>Built by ${CHANNEL_MENTION}</i>`,
      ].join('\n'),
      adminKeyboard(),
    );
  }

  async sendMenu(ctx: Context) {
    this.expectations.clear(ctx);
    await ctx.reply(
      `📱 Menu opened.\n\nBuilt by ${CHANNEL_MENTION}`,
      mainKeyboard(this.questions.isAdmin(ctx)),
    );
  }

  async sendContributeMenu(ctx: Context) {
    this.expectations.clear(ctx);
    await ctx.replyWithHTML(
      [
        `🤝 <b>Contribute to ${CHANNEL_MENTION}</b>`,
        '',
        'Share a job opening, learning resource, or interview quiz with the community. Everything is reviewed by Eyob before going live.',
        '',
        'Tap a button below, or press <b>⬅️ Back</b>:',
        '',
        `<i>Built by ${CHANNEL_MENTION}</i>`,
      ].join('\n'),
      contributeKeyboard(),
    );
  }

  /** What a link like t.me/<bot>?start=projects opens. */
  async openLink(ctx: Context, payload: string | undefined): Promise<boolean> {
    if (payload === 'ask') await this.questions.prompt(ctx);
    else if (payload === 'projects') await this.portfolio.sendProjects(ctx);
    else if (payload === 'experience') await this.portfolio.sendExperience(ctx);
    else if (payload === 'resume') await this.portfolio.sendResume(ctx);
    else if (payload === 'resources') await this.resources.sendHome(ctx);
    else if (payload === 'questions' || payload === 'daily')
      await this.daily.sendHome(ctx);
    else if (payload === 'jobs') await this.jobs.sendHome(ctx);
    else if (payload === 'saved') await this.bookmarks.sendSaved(ctx);
    else if (payload === 'recap') await this.recap.sendRecap(ctx);
    else if (payload === 'applications')
      await this.jobs.sendMyApplications(ctx);
    else if (payload === 'community') await this.community.sendCommunity(ctx);
    else if (payload && /^apply-\d+$/.test(payload)) {
      await this.jobs.openApplyFromLink(ctx, Number(payload.slice(6)));
    } else if (payload && /^res-\d+$/.test(payload)) {
      await this.resources.openFromLink(ctx, Number(payload.slice(4)));
    } else return false;
    return true;
  }

  /** Answers a button under the text field. */
  async press(ctx: Context, label: string) {
    // Pressing a button means the last thing asked for is no longer coming.
    this.expectations.clear(ctx);
    if (label === ADMIN_MENU.recap && this.questions.isAdmin(ctx)) {
      return this.open(ctx, 'recap');
    }
    const found = screenOf(label);
    if (!found) return this.openOther(ctx, label);
    // Only the old keyboard has this label, so this is sent once.
    if (found.old && found.screen !== 'hide') {
      await ctx.reply(
        `✨ The buttons are shorter now. Everything else is in ${MENU.more}.`,
        mainKeyboard(this.questions.isAdmin(ctx)),
      );
    }
    return this.open(ctx, found.screen);
  }

  /** Opens a screen, from a button or a command. */
  async open(ctx: Context, screen: MenuScreen) {
    this.expectations.clear(ctx);
    this.stats.trackFrom(ctx, 'feature', screen);
    switch (screen) {
      case 'jobs':
        return this.jobs.sendHome(ctx);
      case 'questions':
        return this.daily.sendHome(ctx);
      case 'resources':
        return this.resources.sendHome(ctx);
      case 'work':
        await ctx.reply(
          '👤 Eyob is a full-stack engineer, backend focused.\n\nWhat do you want to see?',
          workButtons(),
        );
        return;
      case 'contribute':
        return this.sendContributeMenu(ctx);
      case 'more':
        await ctx.reply(
          '☰ What else do you want to open?\n\nYou can also type any topic, like Docker, to find articles.',
          moreButtons(),
        );
        return;
      case 'projects':
        return this.portfolio.sendProjects(ctx);
      case 'experience':
        return this.portfolio.sendExperience(ctx);
      case 'posts':
        return this.sendPosts(ctx);
      case 'articles':
        return this.sendTopics(ctx);
      case 'ask':
        return this.questions.prompt(ctx);
      case 'saved':
        return this.bookmarks.sendSaved(ctx);
      case 'recap':
        return this.recap.sendRecap(ctx);
      case 'about':
        return this.sendAbout(ctx);
      case 'hide':
        await ctx.reply(
          '🔽 Menu hidden. Tap /menu anytime to bring the buttons back.',
          Markup.removeKeyboard(),
        );
        return;
    }
  }

  /** The buttons of the Contribute and admin keyboards. */
  private async openOther(ctx: Context, label: string) {
    switch (label) {
      case CONTRIBUTE_MENU.submitJob:
        return this.jobs.handlePostJobCommand(ctx, '');
      case CONTRIBUTE_MENU.addResource:
        return this.forms.start(ctx, 'resource');
      case CONTRIBUTE_MENU.addQuiz:
        return this.interviewQuestions.handleAddCommand(ctx, '');
      case CONTRIBUTE_MENU.back:
        await ctx.reply(
          `🏠 Main menu.\n\nBuilt by ${CHANNEL_MENTION}`,
          mainKeyboard(this.questions.isAdmin(ctx)),
        );
        return;
      case ADMIN_MENU.panel:
        if (!this.questions.isAdmin(ctx)) return;
        return this.sendAdminPanel(ctx);
      case ADMIN_MENU.stats:
        if (!this.questions.isAdmin(ctx)) return;
        return this.stats.sendStats(ctx);
      case ADMIN_MENU.pending:
        if (!this.questions.isAdmin(ctx)) return;
        return this.submissions.handlePendingCommand(ctx);
      case ADMIN_MENU.links:
        if (!this.questions.isAdmin(ctx)) return;
        return this.joinLinks.handleCommand(ctx, '');
      case ADMIN_MENU.postJob:
        if (!this.questions.isAdmin(ctx)) return;
        return this.jobs.handlePostJobCommand(ctx, '');
      case ADMIN_MENU.applicants:
        if (!this.questions.isAdmin(ctx)) return;
        return this.jobs.handleApplicantsCommand(ctx, '');
      case ADMIN_MENU.alerts: {
        if (!this.questions.isAdmin(ctx)) return;
        const on = this.stats.toggleAlerts();
        await ctx.reply(
          on
            ? '🔔 Anonymous activity alerts are now ON (batched every 5 min).'
            : '🔕 Anonymous activity alerts are now PAUSED.',
          adminKeyboard(),
        );
        return;
      }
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
    const target = /^menu:go:(\w+)$/.exec(data)?.[1];
    if (target && isMenuScreen(target)) {
      await ctx.answerCbQuery();
      await this.open(ctx, target);
      return true;
    }
    if (data === 'menu:about') {
      await ctx.answerCbQuery();
      const { text, extra } = await this.aboutScreen(
        this.questions.isAdmin(ctx),
      );
      await ctx.editMessageText(text, extra);
      return true;
    }
    if (data === 'menu:posts') {
      await ctx.answerCbQuery();
      await this.sendPosts(ctx);
      return true;
    }
    if (data === 'menu:recap') {
      await ctx.answerCbQuery();
      this.stats.trackFrom(ctx, 'feature', 'recap');
      await this.recap.sendRecap(ctx);
      return true;
    }
    if (data === 'menu:resume') {
      await ctx.answerCbQuery();
      await this.portfolio.sendResume(ctx);
      return true;
    }
    if (data === 'admin:panel') {
      await ctx.answerCbQuery();
      if (this.questions.isAdmin(ctx)) await this.sendAdminPanel(ctx);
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
    const { text, extra } = await this.aboutScreen(this.questions.isAdmin(ctx));
    await ctx.reply(text, extra);
  }

  private async aboutScreen(isAdmin = false) {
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
        '',
        `<i>Built by ${CHANNEL_MENTION}</i>`,
      ].join('\n'),
      extra: {
        parse_mode: 'HTML' as const,
        ...NO_PREVIEW,
        ...Markup.inlineKeyboard([
          [
            button.callback('👤 About Eyob', 'fact:eyob:0'),
            button.callback('❤️ What Eyob loves', 'fact:love:0'),
          ],
          [
            button.callback('➕ Submit a Job', 'job:submit'),
            button.callback('➕ Add a Resource', 'res:add'),
          ],
          [
            button.callback('🧠 Suggest a Quiz', 'iq:add'),
            button.callback('🔖 My Saved', 'bm:list'),
          ],
          [
            button.callback('🗓 Weekly Recap', 'menu:recap'),
            button.callback("📄 Eyob's CV", 'menu:resume'),
          ],
          [
            button.callback('👥 The community', 'menu:community'),
            button.callback('🎲 Channel facts', 'fact:channel:1'),
          ],
          [button.url('Share it with a friend', shareUrl())],
          ...(isAdmin
            ? [[button.callback('🛡️ Open Admin Panel', 'admin:panel')]]
            : []),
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
