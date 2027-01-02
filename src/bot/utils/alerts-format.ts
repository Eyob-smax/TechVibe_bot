import { Markup } from 'telegraf';
import type { Screen } from '../portfolio/screens.js';
import { JOB_FIELDS, JOB_LIMITS, type JobTopic } from './job-match.js';
import { type JobRecord, postedLineLive } from './jobs-format.js';
import { CHANNEL_URL } from './menu-buttons.js';
import { CHANNEL_MENTION, escapeHtml } from './post-text.js';
import { RESOURCE_CATEGORIES, type ResourceItem } from './resources-format.js';

const { callback, url } = Markup.button;

/** Under every job alert: choose better, or stop. */
const alertRow = [
  callback('⚙️ Choose my jobs', 'pref:open'),
  callback('🔕 Mute alerts', 'alert:mute'),
];

const ALL_TOPICS: Record<JobTopic, string> = { ...JOB_FIELDS, ...JOB_LIMITS };
const names = (topics: string[]) =>
  (Object.keys(ALL_TOPICS) as JobTopic[])
    .filter((key) => topics.includes(key))
    .map((key) => ALL_TOPICS[key]);

export const jobAlertsSummary = (mode: string, topics: string[]) =>
  mode === 'none'
    ? '🔕 You will not get messages about new jobs. Change it anytime under Jobs → Job alerts.'
    : mode === 'match' && topics.length
      ? `🔔 You will hear about: <b>${names(topics).map(escapeHtml).join(', ')}</b>.\n\nChange it anytime under Jobs → Job alerts.`
      : '🔔 You will hear about every new job. Change it anytime under Jobs → Job alerts.';

export function jobAlertsScreen(now: {
  jobAlerts: string;
  jobTopics: string[];
  alertsEnabled: boolean;
}): Screen {
  const on = (mode: string) =>
    now.alertsEnabled && now.jobAlerts === mode ? ' ✓' : '';
  return {
    text: [
      '🔔 <b>Which new jobs should I tell you about?</b>',
      '',
      'I send a message when a new job comes in. Choose only what fits you, so I do not send you the rest.',
    ].join('\n'),
    buttons: [
      [callback(`🎯 Only jobs that fit me${on('match')}`, 'pref:match')],
      [callback(`📣 Every new job${on('all')}`, 'pref:all')],
      [callback(`🔕 No job messages${on('none')}`, 'pref:none')],
    ],
  };
}

export function jobTopicsScreen(topics: string[]): Screen {
  const toggle = (key: JobTopic) =>
    callback(
      `${topics.includes(key) ? '✅ ' : ''}${ALL_TOPICS[key]}`,
      `pref:t:${key}`,
    );
  const fields = (Object.keys(JOB_FIELDS) as JobTopic[]).map(toggle);
  return {
    text: '🎯 <b>What fits you?</b>\n\nTap everything you want to hear about, then press Done.',
    buttons: [
      ...fields.flatMap((_, i) => (i % 2 ? [] : [fields.slice(i, i + 2)])),
      ...(Object.keys(JOB_LIMITS) as JobTopic[]).map((key) => [toggle(key)]),
      [callback('👍 Done', 'pref:done')],
    ],
  };
}

const clamp = (text: string, max: number) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
};

export function formatResourceAlert(item: ResourceItem): Screen {
  const category =
    RESOURCE_CATEGORIES[item.category as keyof typeof RESOURCE_CATEGORIES] ??
    '📚 Resource';
  const title = item.url
    ? `<a href="${escapeHtml(item.url)}">${escapeHtml(item.title)}</a>`
    : `<b>${escapeHtml(item.title)}</b>`;
  const lines = [
    '📚 <b>New Resource Added</b>',
    '',
    `<b>Category:</b> ${category}`,
    `• ${title}`,
    ...(item.note ? [`<i>${escapeHtml(clamp(item.note, 200))}</i>`] : []),
    '',
    `<i>Built by ${CHANNEL_MENTION}</i>`,
  ];

  return {
    text: lines.join('\n'),
    buttons: [
      [
        callback('📚 Open in Resources', `res:cat:${item.category}:0`),
        url(`📢 Check ${CHANNEL_MENTION}`, CHANNEL_URL),
      ],
      [callback('🔕 Mute alerts', 'alert:mute')],
    ],
  };
}

export function formatJobAlert(
  job: JobRecord & { channelMessageId?: number | null },
): Screen {
  const isExternal = Boolean(job.applyUrl);
  const meta = [
    `📍 ${escapeHtml(job.location)}`,
    ...(job.compensation ? [`💰 ${escapeHtml(job.compensation)}`] : []),
  ].join(' · ');

  if (job.channelMessageId) {
    const channelLink = `${CHANNEL_URL}/${job.channelMessageId}`;
    return {
      text: [
        isExternal
          ? `🔗 <b>New Shared Job Link on ${CHANNEL_MENTION}</b>`
          : `💼 <b>New Job Posted on ${CHANNEL_MENTION}</b>`,
        '',
        `<b>${escapeHtml(job.title)}</b>`,
        meta,
        ...postedLineLive(job),
        '',
        isExternal
          ? `Check the post on ${CHANNEL_MENTION} or open the bot to get the application link!`
          : `Check the full post on ${CHANNEL_MENTION} and apply right from the channel or bot!`,
        '',
        `<i>Built by ${CHANNEL_MENTION}</i>`,
      ].join('\n'),
      buttons: [
        [url(`📢 View Job on ${CHANNEL_MENTION}`, channelLink)],
        [
          callback(
            isExternal ? '🔗 View & Get Link in Bot' : '📄 View & Apply in Bot',
            `job:view:${job.id}`,
          ),
        ],
        alertRow,
      ],
    };
  }

  return {
    text: [
      isExternal
        ? '🔗 <b>New Shared Job Link</b>'
        : '💼 <b>New Job Available</b>',
      '',
      `<b>${escapeHtml(job.title)}</b>`,
      meta,
      ...postedLineLive(job),
      '',
      escapeHtml(clamp(job.details, 240)),
      '',
      isExternal
        ? `Tap below to view details &amp; get the external application link, and check ${CHANNEL_MENTION} for more openings!`
        : `Tap below to view details &amp; apply, and check ${CHANNEL_MENTION} for more openings!`,
      '',
      `<i>Built by ${CHANNEL_MENTION}</i>`,
    ].join('\n'),
    buttons: [
      [
        callback(
          isExternal ? '🔗 View & Get Link in Bot' : '📄 View & Apply in Bot',
          `job:view:${job.id}`,
        ),
        url(`📢 Check ${CHANNEL_MENTION}`, CHANNEL_URL),
      ],
      alertRow,
    ],
  };
}
