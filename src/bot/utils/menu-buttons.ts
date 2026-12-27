import { Markup } from 'telegraf';
import { CHANNEL_MENTION } from './post-text.js';

export const CHANNEL_URL = `https://t.me/${CHANNEL_MENTION.slice(1)}`;

/** The buttons under the text field. Telegram sends the label as a message. */
export const MENU = {
  projects: 'Projects',
  experience: 'Experience & Resume',
  jobs: 'Jobs',
  resources: 'Resources',
  questions: 'Interview Questions',
  posts: 'Last 5 Posts',
  articles: 'Find an Article',
  ask: 'Ask Eyob',
} as const;

export const MENU_LABELS: string[] = Object.values(MENU);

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

export const mainKeyboard = () =>
  Markup.keyboard([
    [MENU.projects, MENU.experience],
    [MENU.jobs, MENU.resources],
    [MENU.questions, MENU.posts],
    [MENU.articles, MENU.ask],
  ])
    .resize()
    .persistent();

export const shareUrl = () =>
  `https://t.me/share/url?url=${encodeURIComponent(CHANNEL_URL)}&text=${encodeURIComponent('Tech, projects and jobs, from Eyob')}`;
