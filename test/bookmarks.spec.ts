import type { InlineKeyboardButton } from 'telegraf/types';
import {
  articleBookmarkButtons,
  BOOKMARKS_PAGE_SIZE,
  bookmarkButtonLabel,
  bookmarksScreen,
  isBookmarkKind,
  shortLabel,
  toggleKeyboardLabel,
} from '../src/bot/utils/bookmarks-format.js';

describe('bookmarks format', () => {
  it('validates bookmark kinds', () => {
    expect(isBookmarkKind('post')).toBe(true);
    expect(isBookmarkKind('resource')).toBe(true);
    expect(isBookmarkKind('job')).toBe(true);
    expect(isBookmarkKind('other')).toBe(false);
  });

  it('truncates and normalizes labels', () => {
    expect(shortLabel('  Clean   Code  ', 20)).toBe('Clean Code');
    expect(shortLabel('Designing Data-Intensive Applications', 16)).toBe(
      'Designing Data-…',
    );
  });

  it('formats save button labels for each kind', () => {
    expect(bookmarkButtonLabel('job', 'Senior Backend', false)).toBe(
      '🔖 Save job',
    );
    expect(bookmarkButtonLabel('job', 'Senior Backend', true)).toBe(
      '✅ Saved job',
    );
    expect(bookmarkButtonLabel('post', 'Redis Caching', false)).toBe(
      '🔖 Redis Caching',
    );
    expect(bookmarkButtonLabel('resource', 'Redis Caching', true)).toBe(
      '✅ Redis Caching',
    );
  });

  it('toggles matching keyboard button label symmetrically', () => {
    const keyboard: InlineKeyboardButton[][] = [
      [
        { text: '🔖 Redis', callback_data: 'bm:toggle:post:1' },
        { text: '🔖 Docker', callback_data: 'bm:toggle:post:2' },
      ],
      [{ text: '🔖 Save job', callback_data: 'bm:toggle:job:5' }],
    ];

    const savedPost = toggleKeyboardLabel(keyboard, 'bm:toggle:post:1', true);
    expect(savedPost?.[0][0]).toMatchObject({ text: '✅ Redis' });
    expect(savedPost?.[0][1]).toMatchObject({ text: '🔖 Docker' });

    const unsavedPost = toggleKeyboardLabel(
      savedPost!,
      'bm:toggle:post:1',
      false,
    );
    expect(unsavedPost?.[0][0]).toMatchObject({ text: '🔖 Redis' });

    const savedJob = toggleKeyboardLabel(keyboard, 'bm:toggle:job:5', true);
    expect(savedJob?.[1][0]).toMatchObject({ text: '✅ Saved job' });

    const unsavedJob = toggleKeyboardLabel(savedJob!, 'bm:toggle:job:5', false);
    expect(unsavedJob?.[1][0]).toMatchObject({ text: '🔖 Save job' });

    expect(
      toggleKeyboardLabel(keyboard, 'bm:toggle:post:999', true),
    ).toBeUndefined();
  });

  it('builds 2-per-row article save buttons and skips items without id', () => {
    const date = new Date('2026-06-21T00:00:00Z');
    const buttons = articleBookmarkButtons(
      [
        {
          id: 1,
          post: 'Article of the day: First Post\nBody',
          post_link: null,
          date,
          tags: [],
        },
        {
          post: 'Article of the day: Missing ID\nBody',
          post_link: null,
          date,
          tags: [],
        },
        {
          id: 2,
          post: 'Article of the day: Second Post\nBody',
          post_link: null,
          date,
          tags: [],
        },
        {
          id: 3,
          post: 'Article of the day: Third Post\nBody',
          post_link: null,
          date,
          tags: [],
        },
      ],
      new Set([2]),
    );

    expect(buttons).toHaveLength(3);
    expect(buttons[0]).toHaveLength(2);
    expect(buttons[0][0]).toMatchObject({
      text: '🔖 First Post',
      callback_data: 'bm:toggle:post:1',
    });
    expect(buttons[0][1]).toMatchObject({
      text: '✅ Second Post',
      callback_data: 'bm:toggle:post:2',
    });
    expect(buttons[1]).toHaveLength(1);
    expect(buttons[1][0]).toMatchObject({
      text: '🔖 Third Post',
      callback_data: 'bm:toggle:post:3',
    });
    expect(buttons[2][0]).toMatchObject({
      text: '🔖 My Saved',
      callback_data: 'bm:list',
    });

    expect(
      articleBookmarkButtons(
        [{ post: 'No id', post_link: null, date, tags: [] }],
        new Set(),
      ),
    ).toEqual([]);
  });

  it('renders empty state with browse buttons', () => {
    const screen = bookmarksScreen([], 0);
    expect(screen.text).toContain('Nothing saved yet!');
    expect(screen.buttons).toHaveLength(1);
    expect(screen.buttons[0][0]).toMatchObject({
      text: '📚 Browse Resources',
      callback_data: 'res:home',
    });
    expect(screen.buttons[0][1]).toMatchObject({
      text: '💼 Browse Jobs',
      callback_data: 'job:home',
    });
  });

  it('renders mixed items with escaped HTML, job actions, and pagination', () => {
    const items = [
      {
        id: 10,
        kind: 'post' as const,
        itemId: 1,
        title: 'Caching <Fast>',
        url: 'https://t.me/devwitheyob/1?a=1&b=2',
        meta: '21 Jun 2026',
      },
      {
        id: 11,
        kind: 'job' as const,
        itemId: 5,
        title: 'Backend & DevOps',
        url: null,
        meta: 'Remote',
      },
      {
        id: 12,
        kind: 'resource' as const,
        itemId: 7,
        title: 'DDIA',
        url: 'https://dataintensive.net',
        meta: 'Great book',
      },
    ];

    const screen = bookmarksScreen(items, 0);
    expect(screen.text).toContain('Your Saved List</b> (3)');
    expect(screen.text).toContain(
      '1. 📚 <a href="https://t.me/devwitheyob/1?a=1&amp;b=2">Caching &lt;Fast&gt;</a> — 21 Jun 2026',
    );
    expect(screen.text).toContain('2. 💼 <b>Backend &amp; DevOps</b> — Remote');
    expect(screen.text).toContain(
      '3. 📌 <a href="https://dataintensive.net">DDIA</a> — Great book',
    );
    expect(screen.buttons[0][0]).toMatchObject({
      callback_data: 'job:view:5',
    });
    expect(screen.buttons[0][1]).toMatchObject({
      text: '🗑️ Remove',
      callback_data: 'bm:del:11:0',
    });
    expect(screen.buttons[1]).toHaveLength(2);
    expect(screen.buttons[1][0]).toMatchObject({
      callback_data: 'bm:del:10:0',
    });
    expect(screen.buttons[1][1]).toMatchObject({
      callback_data: 'bm:del:12:0',
    });

    const many = Array.from({ length: BOOKMARKS_PAGE_SIZE + 2 }, (_, i) => ({
      id: i + 1,
      kind: 'resource' as const,
      itemId: i + 1,
      title: `Item ${i + 1}`,
      url: null,
    }));
    const page1 = bookmarksScreen(many, 1);
    expect(page1.text).toContain('9. 📌 <b>Item 9</b>');
    expect(page1.text).toContain('10. 📌 <b>Item 10</b>');
    const pager = page1.buttons.at(-1)!;
    expect(pager[0]).toMatchObject({ callback_data: 'bm:page:0' });
    expect(pager[1]).toMatchObject({ text: '2 of 2' });
    expect(pager[2]).toMatchObject({ callback_data: 'bm:page:0' });
  });
});
