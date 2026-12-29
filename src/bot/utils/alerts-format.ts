import { Markup } from 'telegraf';
import type { Screen } from '../portfolio/screens.js';
import type { JobRecord } from './jobs-format.js';
import { CHANNEL_URL } from './menu-buttons.js';
import { CHANNEL_MENTION, escapeHtml } from './post-text.js';
import { RESOURCE_CATEGORIES, type ResourceItem } from './resources-format.js';

const { callback, url } = Markup.button;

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
          callback('🔕 Mute alerts', 'alert:mute'),
        ],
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
      [callback('🔕 Mute alerts', 'alert:mute')],
    ],
  };
}
