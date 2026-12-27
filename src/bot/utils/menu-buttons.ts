import { Markup } from 'telegraf';
import { CHANNEL_MENTION } from './post-text.js';

export const CHANNEL_URL = `https://t.me/${CHANNEL_MENTION.slice(1)}`;
export const COMMUNITY_BOT_CTA = 'Join my TechVibe community bot';

export const communityBotTag = (username?: string) =>
  username ? `${COMMUNITY_BOT_CTA}: @${username}` : COMMUNITY_BOT_CTA;

export const communityBotButton = (username?: string) =>
  username
    ? Markup.button.url(`🤖 ${COMMUNITY_BOT_CTA}`, `https://t.me/${username}`)
    : undefined;

/** The buttons under the text field. Telegram sends the label as a message. */
export const MENU = {
  jobs: 'Jobs',
  resources: 'Resources',
  questions: 'Interview Questions',
  contribute: '➕ Contribute',
  saved: '🔖 My Saved',
  recap: '🗓 Weekly Recap',
  articles: 'Find an Article',
  posts: 'Last 5 Posts',
  projects: 'Projects',
  experience: 'Experience & Resume',
  ask: 'Ask Eyob',
  about: 'ℹ️ About',
  hide: '🔽 Hide Menu',
} as const;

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
  links: '🔗 Join Links',
  postJob: '💼 Post a Job',
  applicants: '👥 Applicants',
  alerts: '🔔 Activity Alerts',
} as const;

export const MENU_LABELS: string[] = [
  ...Object.values(MENU),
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
    ...(isAdmin ? [[ADMIN_MENU.panel, ADMIN_MENU.stats]] : []),
    [MENU.jobs, MENU.resources],
    [MENU.questions, MENU.contribute],
    [MENU.saved, MENU.recap],
    [MENU.articles, MENU.posts],
    [MENU.projects, MENU.experience],
    [MENU.ask, MENU.about],
    [MENU.hide],
  ]).resize();

export const contributeKeyboard = () =>
  Markup.keyboard([
    [CONTRIBUTE_MENU.submitJob, CONTRIBUTE_MENU.addResource],
    [CONTRIBUTE_MENU.addQuiz, MENU.ask],
    [CONTRIBUTE_MENU.back],
  ]).resize();

export const adminKeyboard = () =>
  Markup.keyboard([
    [ADMIN_MENU.stats, ADMIN_MENU.pending],
    [MENU.recap, ADMIN_MENU.links],
    [ADMIN_MENU.postJob, ADMIN_MENU.applicants],
    [CONTRIBUTE_MENU.addResource, CONTRIBUTE_MENU.addQuiz],
    [ADMIN_MENU.alerts, CONTRIBUTE_MENU.back],
  ]).resize();

export const shareUrl = () =>
  `https://t.me/share/url?url=${encodeURIComponent(CHANNEL_URL)}&text=${encodeURIComponent('Tech, projects and jobs, from Eyob')}`;
