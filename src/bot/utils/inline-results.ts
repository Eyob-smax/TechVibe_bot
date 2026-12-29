import { createHash } from 'node:crypto';
import { Markup } from 'telegraf';
import type { InlineQueryResultArticle } from 'telegraf/types';
import { type Article, articleTitle } from '../../posts/article-search.js';
import { type Project, projects } from '../portfolio/content.js';
import { SITE } from '../portfolio/screens.js';
import { formatChannelJobPost, type JobRecord } from './jobs-format.js';
import { CHANNEL_URL } from './menu-buttons.js';
import { CHANNEL_MENTION, escapeHtml } from './post-text.js';
import { RESOURCE_CATEGORIES, type ResourceItem } from './resources-format.js';

export const MAX_INLINE_RESULTS = 12;
const MAX_DESCRIPTION_LENGTH = 120;
const MAX_EXCERPT_LENGTH = 380;

const { url } = Markup.button;

const clamp = (text: string, max: number) => {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= max
    ? clean
    : `${clean.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
};

const safeId = (prefix: string, raw: string) => {
  const direct = `${prefix}:${raw}`;
  if (Buffer.byteLength(direct, 'utf8') <= 64) return direct;
  const hash = createHash('sha256').update(raw).digest('hex').slice(0, 16);
  return `${prefix}:${hash}`;
};

const articleExcerpt = (post: string): string => {
  const title = articleTitle(post);
  const body = post
    .replace(/^\W*article of the day\b[\s:.–—-]*/i, '')
    .replace(title, '')
    .trim();
  return body || post.trim();
};

export function articleInlineResult(
  article: Article,
  botUsername: string,
): InlineQueryResultArticle {
  const title = articleTitle(article.post);
  const excerpt = articleExcerpt(article.post);
  const key =
    article.id !== undefined
      ? String(article.id)
      : (article.post_link ?? `${title}-${article.date.getTime()}`);

  return {
    type: 'article',
    id: safeId('art', key),
    title: `📚 ${title}`,
    description: clamp(excerpt, MAX_DESCRIPTION_LENGTH),
    input_message_content: {
      message_text: [
        `📚 <b>${escapeHtml(title)}</b>`,
        '',
        escapeHtml(clamp(excerpt, MAX_EXCERPT_LENGTH)),
        '',
        `<b>${CHANNEL_MENTION}</b> #TechVibe`,
      ].join('\n'),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    },
    reply_markup: {
      inline_keyboard: [
        [
          url(
            `📖 Read on ${CHANNEL_MENTION}`,
            article.post_link ?? CHANNEL_URL,
          ),
        ],
        [url('🤖 Open bot', `https://t.me/${botUsername}`)],
      ],
    },
  };
}

export function resourceInlineResult(
  item: ResourceItem,
  botUsername: string,
): InlineQueryResultArticle {
  const categoryLabel =
    RESOURCE_CATEGORIES[item.category as keyof typeof RESOURCE_CATEGORIES] ??
    '📚 Resource';
  const lines = [
    `${categoryLabel} — <b>${escapeHtml(item.title)}</b>`,
    ...(item.note ? ['', escapeHtml(item.note)] : []),
    ...(item.url ? ['', escapeHtml(item.url)] : []),
    '',
    `<b>${CHANNEL_MENTION}</b>`,
  ];

  return {
    type: 'article',
    id: safeId('res', String(item.id)),
    title: `${categoryLabel} — ${item.title}`,
    description: clamp(
      item.note ?? item.url ?? `Curated resource from ${CHANNEL_MENTION}`,
      MAX_DESCRIPTION_LENGTH,
    ),
    input_message_content: {
      message_text: lines.join('\n'),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    },
    reply_markup: {
      inline_keyboard: [
        ...(item.url ? [[url('🔗 Open resource', item.url)]] : []),
        [
          url(
            '📚 More resources',
            `https://t.me/${botUsername}?start=resources`,
          ),
        ],
      ],
    },
  };
}

export function jobInlineResult(
  job: JobRecord,
  botUsername: string,
): InlineQueryResultArticle {
  return {
    type: 'article',
    id: safeId('job', String(job.id)),
    title: job.applyUrl
      ? `🔗 Job Link: ${job.title}`
      : `💼 Hiring: ${job.title}`,
    description: clamp(
      `${job.location}${job.compensation ? ` · ${job.compensation}` : ''}`,
      MAX_DESCRIPTION_LENGTH,
    ),
    input_message_content: {
      message_text: formatChannelJobPost(job, botUsername),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    },
    reply_markup: {
      inline_keyboard: [
        [
          url(
            '📄 Apply Now',
            `https://t.me/${botUsername}?start=apply-${job.id}`,
          ),
        ],
        [url(`📢 ${CHANNEL_MENTION}`, CHANNEL_URL)],
      ],
    },
  };
}

export function projectInlineResult(
  project: Project,
  // Kept symmetric with the other builders.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _botUsername: string,
): InlineQueryResultArticle {
  const viewUrl = project.visit ?? `${SITE}/projects/${project.slug}`;
  return {
    type: 'article',
    id: safeId('proj', project.slug),
    title: `🚀 ${project.title}`,
    description: clamp(project.summary, MAX_DESCRIPTION_LENGTH),
    input_message_content: {
      message_text: [
        `🚀 <b>${escapeHtml(project.title)}</b>`,
        '',
        escapeHtml(project.summary),
        '',
        `<i>Built with: ${escapeHtml(project.tags.join(', '))}</i>`,
        '',
        `<b>${CHANNEL_MENTION}</b>`,
      ].join('\n'),
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    },
    reply_markup: {
      inline_keyboard: [
        [
          url('🌐 View project', viewUrl),
          ...(project.source ? [url('💻 Code', project.source)] : []),
        ],
        [url(`📢 ${CHANNEL_MENTION}`, CHANNEL_URL)],
      ],
    },
  };
}

const termsOf = (query: string) =>
  query
    .toLowerCase()
    .split(/\s+/)
    .map((term) => term.trim())
    .filter((term) => term.length > 0);

export function matchProjects(query: string, limit: number): Project[] {
  const trimmed = query.trim();
  if (!trimmed || /^projects?$/i.test(trimmed)) {
    return projects.slice(0, limit);
  }
  const terms = termsOf(trimmed);
  return projects
    .filter((project) => {
      const haystack = [
        project.title,
        project.slug,
        project.summary,
        ...project.tags,
      ]
        .join(' ')
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    })
    .slice(0, limit);
}

export function matchResources(
  items: ResourceItem[],
  query: string,
  limit: number,
): ResourceItem[] {
  const trimmed = query.trim();
  if (!trimmed || /^resources?$/i.test(trimmed)) {
    return items.slice(0, limit);
  }
  const terms = termsOf(trimmed);
  return items
    .filter((item) => {
      const haystack = [
        item.title,
        item.category,
        item.note ?? '',
        item.url ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    })
    .slice(0, limit);
}

export function matchJobs(
  jobs: JobRecord[],
  query: string,
  limit: number,
): JobRecord[] {
  const trimmed = query.trim();
  if (!trimmed || /^(jobs?|hiring|intern(?:ship)?s?)$/i.test(trimmed)) {
    return jobs.slice(0, limit);
  }
  const terms = termsOf(trimmed);
  return jobs
    .filter((job) => {
      const haystack = [
        job.title,
        job.location,
        job.details,
        job.compensation ?? '',
        job.applyUrl ? 'external link' : 'hiring cv',
      ]
        .join(' ')
        .toLowerCase();
      return terms.every((term) => haystack.includes(term));
    })
    .slice(0, limit);
}
