import { Markup } from 'telegraf';
import type { InlineKeyboardButton } from 'telegraf/types';
import { type Article, articleTitle } from '../../posts/article-search.js';
import type { Screen } from '../portfolio/screens.js';
import { escapeHtml } from './post-text.js';

export type BookmarkKind = 'post' | 'resource' | 'job';

export const BOOKMARKS_PAGE_SIZE = 8;

export const isBookmarkKind = (value: string): value is BookmarkKind =>
  value === 'post' || value === 'resource' || value === 'job';

export interface ResolvedBookmark {
  id: number;
  kind: BookmarkKind;
  itemId: number;
  title: string;
  url?: string | null;
  meta?: string;
}

const ICONS: Record<BookmarkKind, string> = {
  post: '📚',
  resource: '📌',
  job: '💼',
};

const { callback } = Markup.button;

export const pairRows = <T>(items: T[]): T[][] =>
  items.flatMap((_, i) => (i % 2 ? [] : [items.slice(i, i + 2)]));

export function shortLabel(text: string, max = 20): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, Math.max(1, max - 1)).trimEnd()}…`;
}

export function bookmarkButtonLabel(
  kind: BookmarkKind,
  title: string,
  saved: boolean,
): string {
  if (kind === 'job') {
    return saved ? '✅ Saved job' : '🔖 Save job';
  }
  return `${saved ? '✅' : '🔖'} ${shortLabel(title, 20)}`;
}

export function toggleKeyboardLabel(
  keyboard: InlineKeyboardButton[][],
  callbackData: string,
  nowSaved: boolean,
): InlineKeyboardButton[][] | undefined {
  let changed = false;
  const next = keyboard.map((row) =>
    row.map((btn) => {
      if ('callback_data' in btn && btn.callback_data === callbackData) {
        changed = true;
        let text = btn.text;
        if (text === '🔖 Save job' || text === '✅ Saved job') {
          text = nowSaved ? '✅ Saved job' : '🔖 Save job';
        } else if (text.startsWith('🔖 ') || text.startsWith('✅ ')) {
          text = `${nowSaved ? '✅' : '🔖'} ${text.slice(text.indexOf(' ') + 1)}`;
        }
        return { ...btn, text };
      }
      return { ...btn };
    }),
  );
  return changed ? next : undefined;
}

export function articleBookmarkButtons(
  articles: Article[],
  savedIds: ReadonlySet<number>,
): InlineKeyboardButton[][] {
  const buttons = articles
    .filter((a): a is Article & { id: number } => a.id !== undefined)
    .map((a) =>
      callback(
        bookmarkButtonLabel('post', articleTitle(a.post), savedIds.has(a.id)),
        `bm:toggle:post:${a.id}`,
      ),
    );
  if (buttons.length === 0) return [];
  return [...pairRows(buttons), [callback('🔖 My Saved', 'bm:list')]];
}

export function bookmarksScreen(
  items: ResolvedBookmark[],
  page: number,
): Screen {
  if (items.length === 0) {
    return {
      text: [
        '🔖 <b>Your Saved List</b>',
        '',
        'Nothing saved yet!',
        '',
        'Tap <b>🔖 Save</b> under any article, resource, or job to build your study &amp; job-hunt list.',
      ].join('\n'),
      buttons: [
        [
          callback('📚 Browse Resources', 'res:home'),
          callback('💼 Browse Jobs', 'job:home'),
        ],
      ],
    };
  }

  const totalPages = Math.ceil(items.length / BOOKMARKS_PAGE_SIZE);
  const at = ((page % totalPages) + totalPages) % totalPages;
  const slice = items.slice(
    at * BOOKMARKS_PAGE_SIZE,
    (at + 1) * BOOKMARKS_PAGE_SIZE,
  );

  const lines = slice.map((item, i) => {
    const n = at * BOOKMARKS_PAGE_SIZE + i + 1;
    const icon = ICONS[item.kind];
    const title = item.url
      ? `<a href="${escapeHtml(item.url)}">${escapeHtml(item.title)}</a>`
      : `<b>${escapeHtml(item.title)}</b>`;
    const meta = item.meta ? ` — ${escapeHtml(item.meta)}` : '';
    return `${n}. ${icon} ${title}${meta}`;
  });

  const jobRows: InlineKeyboardButton[][] = [];
  const otherRemoveButtons: InlineKeyboardButton[] = [];

  slice.forEach((item, i) => {
    const n = at * BOOKMARKS_PAGE_SIZE + i + 1;
    if (item.kind === 'job') {
      jobRows.push([
        callback(`💼 ${shortLabel(item.title, 18)}`, `job:view:${item.itemId}`),
        callback('🗑️ Remove', `bm:del:${item.id}:${at}`),
      ]);
    } else {
      otherRemoveButtons.push(
        callback(
          `🗑️ #${n} ${shortLabel(item.title, 14)}`,
          `bm:del:${item.id}:${at}`,
        ),
      );
    }
  });

  const pager =
    totalPages > 1
      ? [
          [
            callback('◀️', `bm:page:${(at + totalPages - 1) % totalPages}`),
            callback(`${at + 1} of ${totalPages}`, 'bm:here'),
            callback('▶️', `bm:page:${(at + 1) % totalPages}`),
          ],
        ]
      : [];

  return {
    text: [`🔖 <b>Your Saved List</b> (${items.length})`, '', ...lines].join(
      '\n',
    ),
    buttons: [...jobRows, ...pairRows(otherRemoveButtons), ...pager],
  };
}
