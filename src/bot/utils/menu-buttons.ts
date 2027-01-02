import { Markup } from 'telegraf';
import { CHANNEL_MENTION } from './post-text.js';

export const CHANNEL_URL = `https://t.me/${CHANNEL_MENTION.slice(1)}`;
export const COMMUNITY_BOT_CTA = 'Join my TechVibe community bot';

export const communityBotButton = (username?: string) =>
  username
    ? Markup.button.url(`🤖 ${COMMUNITY_BOT_CTA}`, `https://t.me/${username}`)
    : undefined;

/** The buttons under the text field. Telegram sends the label as a message. */
export const MENU = {
  jobs: '💼 Jobs',
  questions: '🎯 Daily Questions',
  resources: '📚 Resources',
  work: "👤 Eyob's Work & CV",
  contribute: '➕ Contribute',
  more: '☰ More',
} as const;

/** The screens behind More and Eyob's Work & CV. */
export const MORE = {
  ask: '💬 Ask Eyob',
  saved: '🔖 My Saved',
  articles: '🔎 Find an Article',
  posts: '📰 Last 5 Posts',
  recap: '🗓 Weekly Recap',
  about: 'ℹ️ About',
  hide: '🔽 Hide Menu',
  projects: '🚀 Projects',
  experience: '💼 Experience',
} as const;

export type MenuScreen = keyof typeof MENU | keyof typeof MORE;

/** Labels of the longer keyboard many people still have on their phone. */
const OLD_LABELS: Record<string, MenuScreen> = {
  Jobs: 'jobs',
  Resources: 'resources',
  'Interview Questions': 'questions',
  '🔖 My Saved': 'saved',
  '🗓 Weekly Recap': 'recap',
  'Find an Article': 'articles',
  'Last 5 Posts': 'posts',
  Projects: 'projects',
  'Experience & Resume': 'experience',
  'Ask Eyob': 'ask',
  'ℹ️ About': 'about',
  '🔽 Hide Menu': 'hide',
};

export const isMenuScreen = (name: string): name is MenuScreen =>
  Object.hasOwn(MENU, name) || Object.hasOwn(MORE, name);

/** The screen a label opens, and whether it came from the old keyboard. */
export function screenOf(
  label: string,
): { screen: MenuScreen; old: boolean } | undefined {
  const current = Object.entries(MENU).find(([, text]) => text === label);
  if (current) return { screen: current[0] as MenuScreen, old: false };
  return Object.hasOwn(OLD_LABELS, label)
    ? { screen: OLD_LABELS[label], old: true }
    : undefined;
}

export const CONTRIBUTE_MENU = {
  submitJob: '💼 Submit a Job',
  addResource: '📚 Add a Resource',
  addQuiz: '🧠 Add a Quiz',
  back: '⬅️ Back',
} as const;

export const ADMIN_MENU = {
  panel: '🛡️ Admin Panel',
  stats: '📊 Bot Stats',
  pending: '📋 Pending Queue',
  recap: '🗓 Weekly Recap',
  links: '🔗 Join Links',
  postJob: '💼 Post a Job',
  applicants: '👥 Applicants',
  alerts: '🔔 Activity Alerts',
} as const;

export const MENU_LABELS: string[] = [
  ...Object.values(MENU),
  ...Object.keys(OLD_LABELS),
  ...Object.values(CONTRIBUTE_MENU),
  ...Object.values(ADMIN_MENU),
];

/** Topics with several articles in the journal. */
export const TOPICS = [
  'System design',
  'Databases',
  'Docker',
  'Redis',
  'JavaScript',
  'Security',
  'AI',
  'Go',
];

export const mainKeyboard = (isAdmin = false) =>
  Markup.keyboard([
    ...(isAdmin ? [[ADMIN_MENU.panel]] : []),
    [MENU.jobs, MENU.questions],
    [MENU.resources, MENU.work],
    [MENU.contribute, MENU.more],
  ]).resize();

const go = (screen: keyof typeof MORE) =>
  Markup.button.callback(MORE[screen], `menu:go:${screen}`);

export const moreButtons = () =>
  Markup.inlineKeyboard([
    [go('ask'), go('saved')],
    [go('articles'), go('posts')],
    [go('recap'), Markup.button.callback('🏆 Leaderboard', 'dq:top:week')],
    [
      Markup.button.callback('🔔 Job alerts', 'pref:open'),
      Markup.button.callback('📄 My applications', 'app:mine'),
    ],
    [Markup.button.callback('👥 Community', 'menu:community'), go('about')],
    [go('hide')],
  ]);

export const workButtons = () =>
  Markup.inlineKeyboard([
    [go('projects'), go('experience')],
    [Markup.button.callback('📄 Resume (PDF)', 'menu:resume')],
  ]);

export const contributeKeyboard = () =>
  Markup.keyboard([
    [CONTRIBUTE_MENU.submitJob, CONTRIBUTE_MENU.addResource],
    [CONTRIBUTE_MENU.addQuiz, CONTRIBUTE_MENU.back],
  ]).resize();

export const adminKeyboard = () =>
  Markup.keyboard([
    [ADMIN_MENU.stats, ADMIN_MENU.pending],
    [ADMIN_MENU.recap, ADMIN_MENU.links],
    [ADMIN_MENU.postJob, ADMIN_MENU.applicants],
    [CONTRIBUTE_MENU.addResource, CONTRIBUTE_MENU.addQuiz],
    [ADMIN_MENU.alerts, CONTRIBUTE_MENU.back],
  ]).resize();

export const shareUrl = () =>
  `https://t.me/share/url?url=${encodeURIComponent(CHANNEL_URL)}&text=${encodeURIComponent('Tech, projects and jobs, from Eyob')}`;
