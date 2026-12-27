import { Markup } from 'telegraf';
import type { Screen } from '../portfolio/screens.js';
import { bookmarkButtonLabel, pairRows } from './bookmarks-format.js';
import { escapeHtml } from './post-text.js';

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
  if (!title) {
    return { ok: false, error: 'Title cannot be empty.' };
  }
  if (title.length > MAX_TITLE_LENGTH) {
    return {
      ok: false,
      error: `Title is too long (${title.length}/${MAX_TITLE_LENGTH} chars).`,
    };
  }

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
      ? ['', '<i>Admin: /addresource or /delresource &lt;id&gt;</i>']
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
    return `• ${idPrefix}${title}${note}`;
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

  const saveRows = pairRows(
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
      ...saveRows,
      ...pager,
      [callback('⬅️ All categories', 'res:home')],
    ],
  };
}
