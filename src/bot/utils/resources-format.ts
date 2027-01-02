import { Markup } from 'telegraf';
import type { Screen } from '../portfolio/screens.js';
import { bookmarkButtonLabel, pairRows } from './bookmarks-format.js';
import { postedLive, postedWhen } from './dates.js';
import { CHANNEL_MENTION, escapeHtml } from './post-text.js';

export const RESOURCE_CATEGORIES = {
  books: '📚 Books',
  videos: '🎬 Videos',
  links: '🔗 Links & Tools',
  interview: '🎯 Interview Prep',
} as const;

export type ResourceCategory = keyof typeof RESOURCE_CATEGORIES;

export interface ResourceItem {
  id: number;
  category: string;
  title: string;
  url: string | null;
  note: string | null;
  createdAt?: Date;
}

export interface ResourceInput {
  category: ResourceCategory;
  title: string;
  url?: string;
  note?: string;
}

export const PAGE_SIZE = 8;
const MAX_TITLE_LENGTH = 120;
const MAX_NOTE_LENGTH = 240;

const CATEGORY_ALIASES: Record<string, ResourceCategory> = {
  book: 'books',
  books: 'books',
  video: 'videos',
  videos: 'videos',
  link: 'links',
  links: 'links',
  tool: 'links',
  tools: 'links',
  interview: 'interview',
  prep: 'interview',
  'interview-prep': 'interview',
};

const { callback } = Markup.button;

export function normalizeCategory(input: string): ResourceCategory | undefined {
  return CATEGORY_ALIASES[input.trim().toLowerCase()];
}

const isHttpUrl = (value: string) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

export function parseResourceInput(
  raw: string,
): { ok: true; data: ResourceInput } | { ok: false; error: string } {
  const parts = raw
    .split('|')
    .map((part) => part.trim())
    .filter((part, index) => index < 2 || part.length > 0);
  if (parts.length < 2) {
    return {
      ok: false,
      error:
        'Use: category | title | url (optional) | note (optional)\nCategories: books, videos, links, interview',
    };
  }

  const category = normalizeCategory(parts[0]);
  if (!category) {
    return {
      ok: false,
      error: `Unknown category "${parts[0]}". Use one of: books, videos, links, interview.`,
    };
  }

  const title = parts[1];
  let url: string | undefined;
  let note: string | undefined;
  if (parts.length === 3) {
    if (/^https?:\/\//i.test(parts[2])) {
      if (!isHttpUrl(parts[2])) {
        return { ok: false, error: 'URL must be a valid http(s) link.' };
      }
      url = parts[2];
    } else {
      note = parts[2];
    }
  } else if (parts.length >= 4) {
    if (!isHttpUrl(parts[2])) {
      return { ok: false, error: 'URL must be a valid http(s) link.' };
    }
    url = parts[2];
    note = parts.slice(3).join(' | ').trim() || undefined;
  }

  return checkResource({ category, title, url, note });
}

export function checkResource(
  data: ResourceInput,
): { ok: true; data: ResourceInput } | { ok: false; error: string } {
  const { category, title, url, note } = data;
  if (!title) {
    return { ok: false, error: 'Title cannot be empty.' };
  }
  if (title.length > MAX_TITLE_LENGTH) {
    return {
      ok: false,
      error: `Title is too long (${title.length}/${MAX_TITLE_LENGTH} chars).`,
    };
  }

  if (url && !isHttpUrl(url)) {
    return { ok: false, error: 'URL must be a valid http(s) link.' };
  }
  if (note && note.length > MAX_NOTE_LENGTH) {
    return {
      ok: false,
      error: `Note is too long (${note.length}/${MAX_NOTE_LENGTH} chars).`,
    };
  }

  return { ok: true, data: { category, title, url, note } };
}

export function resourcesHomeScreen(
  counts: Record<ResourceCategory, number>,
  isAdmin: boolean,
): Screen {
  const categories = Object.keys(RESOURCE_CATEGORIES) as ResourceCategory[];
  const total = categories.reduce((sum, key) => sum + (counts[key] ?? 0), 0);
  const lines = [
    '📚 <b>Resources</b>',
    '',
    total === 0
      ? 'No resources added yet. Check back soon!'
      : `${total} curated ${total === 1 ? 'resource' : 'resources'} — pick a category:`,
    ...(isAdmin
      ? [
          '',
          '<i>Admin: /addresource · /teaseresource &lt;id&gt; · /delresource &lt;id&gt;</i>',
        ]
      : []),
  ];

  return {
    text: lines.join('\n'),
    buttons: [
      ...categories.map((key) => [
        callback(
          `${RESOURCE_CATEGORIES[key]} (${counts[key] ?? 0})`,
          `res:cat:${key}:0`,
        ),
      ]),
      [
        callback(
          isAdmin ? '➕ Add a resource' : '➕ Suggest a resource',
          'res:add',
        ),
        callback('🔖 My Saved', 'bm:list'),
      ],
      ...(isAdmin
        ? [[callback('📢 Tease a resource on channel', 'res:tease_pick:0')]]
        : []),
    ],
  };
}

export function resourceCategoryScreen(
  category: ResourceCategory,
  items: ResourceItem[],
  page: number,
  isAdmin: boolean,
  savedIds: ReadonlySet<number> = new Set(),
): Screen {
  const label = RESOURCE_CATEGORIES[category];
  if (items.length === 0) {
    return {
      text: `<b>${label}</b>\n\nNothing here yet. Check back soon!`,
      buttons: [[callback('⬅️ All categories', 'res:home')]],
    };
  }

  const totalPages = Math.ceil(items.length / PAGE_SIZE);
  const at = ((page % totalPages) + totalPages) % totalPages;
  const slice = items.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE);

  const lines = slice.map((item) => {
    const idPrefix = isAdmin ? `[#${item.id}] ` : '';
    const title = item.url
      ? `<a href="${escapeHtml(item.url)}">${escapeHtml(item.title)}</a>`
      : `<b>${escapeHtml(item.title)}</b>`;
    const note = item.note ? ` — ${escapeHtml(item.note)}` : '';
    const added = item.createdAt
      ? `\n🕒 Added: ${postedWhen(item.createdAt)}`
      : '';
    return `• ${idPrefix}${title}${note}${added}`;
  });

  const pager =
    totalPages > 1
      ? [
          [
            callback(
              '◀️',
              `res:cat:${category}:${(at + totalPages - 1) % totalPages}`,
            ),
            callback(`${at + 1} of ${totalPages}`, 'res:here'),
            callback('▶️', `res:cat:${category}:${(at + 1) % totalPages}`),
          ],
        ]
      : [];

  const actionRows = isAdmin
    ? slice.map((item) => [
        callback(
          bookmarkButtonLabel('resource', item.title, savedIds.has(item.id)),
          `bm:toggle:resource:${item.id}`,
        ),
        callback('📢 Tease', `res:tease:${item.id}`),
        callback('🗑️ Delete', `res:del_ask:${item.id}:${category}:${at}`),
      ])
    : pairRows(
        slice.map((item) =>
          callback(
            bookmarkButtonLabel('resource', item.title, savedIds.has(item.id)),
            `bm:toggle:resource:${item.id}`,
          ),
        ),
      );

  return {
    text: `<b>${label}</b>\n\n${lines.join('\n\n')}`,
    buttons: [
      ...actionRows,
      ...pager,
      [callback('⬅️ All categories', 'res:home')],
    ],
  };
}

export function formatChannelResourceTeaser(item: ResourceItem): string {
  const categoryLabel =
    RESOURCE_CATEGORIES[item.category as ResourceCategory] ?? '📚 Resource';
  return [
    '📚 <b>New Resource on the Bot — Go Check It Out!</b>',
    '',
    `<b>${escapeHtml(item.title)}</b>`,
    categoryLabel,
    ...(item.createdAt
      ? [`🕒 <b>Added:</b> ${postedLive(item.createdAt)}`]
      : []),
    ...(item.note ? ['', escapeHtml(item.note)] : []),
    '',
    'Open it on the bot to get the link and save it to your reading list!',
    '',
    `<b>${CHANNEL_MENTION}</b>`,
    '#TechVibe #resources',
  ].join('\n');
}

export function formatChannelResourcesHubTeaser(total: number): string {
  const summary =
    total === 1 ? '1 curated resource' : `${total} curated resources`;
  return [
    '📚 <b>Curated Dev Resources on the Bot!</b>',
    '',
    `Browse ${summary} across books, videos, links & tools, and interview prep.`,
    '',
    'Tap below to explore the full library and save your favorites!',
    '',
    `<b>${CHANNEL_MENTION}</b>`,
    '#TechVibe #resources',
  ].join('\n');
}

export function formatResourceCard(item: ResourceItem): string {
  const categoryLabel =
    RESOURCE_CATEGORIES[item.category as ResourceCategory] ?? '📚 Resource';
  return [
    categoryLabel,
    ...(item.createdAt
      ? [`🕒 <b>Added:</b> ${postedWhen(item.createdAt)}`]
      : []),
    '',
    `<b>${escapeHtml(item.title)}</b>`,
    ...(item.note ? ['', escapeHtml(item.note)] : []),
    ...(item.url ? ['', escapeHtml(item.url)] : []),
  ].join('\n');
}

const truncateLabel = (text: string, max = 40) =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`;

export function resourceTeasePickerScreen(
  items: ResourceItem[],
  page: number,
): Screen {
  if (items.length === 0) {
    return {
      text: '📢 <b>Tease a resource on channel</b>\n\nNo resources added yet. Use /addresource first.',
      buttons: [
        [callback('📚 Tease full Resources Library', 'res:tease_hub')],
        [callback('⬅️ Back to Resources', 'res:home')],
      ],
    };
  }

  const totalPages = Math.ceil(items.length / PAGE_SIZE);
  const at = ((page % totalPages) + totalPages) % totalPages;
  const slice = items.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE);

  const pager =
    totalPages > 1
      ? [
          [
            callback(
              '◀️',
              `res:tease_pick:${(at + totalPages - 1) % totalPages}`,
            ),
            callback(`${at + 1} of ${totalPages}`, 'res:here'),
            callback('▶️', `res:tease_pick:${(at + 1) % totalPages}`),
          ],
        ]
      : [];

  return {
    text: '📢 <b>Tease a resource on channel</b>\n\nPick a resource to post a teaser on the channel (users open the bot for the link):',
    buttons: [
      ...slice.map((item) => [
        callback(
          `📢 #${item.id} ${truncateLabel(item.title)}`,
          `res:tease:${item.id}`,
        ),
        callback('🗑️', `res:del_ask:${item.id}:pick:${at}`),
      ]),
      ...pager,
      [callback('📚 Tease full Resources Library', 'res:tease_hub')],
      [callback('⬅️ Back to Resources', 'res:home')],
    ],
  };
}
