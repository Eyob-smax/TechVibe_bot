import {
  formatChannelResourcesHubTeaser,
  formatChannelResourceTeaser,
  formatResourceCard,
  normalizeCategory,
  PAGE_SIZE,
  parseResourceInput,
  resourceCategoryScreen,
  resourcesHomeScreen,
  resourceTeasePickerScreen,
} from '../src/bot/utils/resources-format.js';

const cbData = (btn: object) =>
  'callback_data' in btn
    ? (btn as { callback_data: string }).callback_data
    : undefined;

describe('resources format', () => {
  it.each([
    ['books', 'books'],
    ['Book', 'books'],
    ['videos', 'videos'],
    ['VIDEO', 'videos'],
    ['links', 'links'],
    ['tools', 'links'],
    ['interview', 'interview'],
    ['interview-prep', 'interview'],
    ['prep', 'interview'],
  ])('normalizes %s -> %s', (input, expected) => {
    expect(normalizeCategory(input)).toBe(expected);
  });

  it('returns undefined for unknown categories', () => {
    expect(normalizeCategory('podcasts')).toBeUndefined();
  });

  it('parses a resource with URL and note', () => {
    expect(
      parseResourceInput(
        'books | DDIA | https://dataintensive.net | Best backend book',
      ),
    ).toEqual({
      ok: true,
      data: {
        category: 'books',
        title: 'DDIA',
        url: 'https://dataintensive.net',
        note: 'Best backend book',
      },
    });
  });

  it('parses a resource with a note and no URL', () => {
    expect(
      parseResourceInput('interview | Blind 75 | Great DSA practice set'),
    ).toEqual({
      ok: true,
      data: {
        category: 'interview',
        title: 'Blind 75',
        url: undefined,
        note: 'Great DSA practice set',
      },
    });
  });

  it('parses a resource with a URL and no note', () => {
    expect(
      parseResourceInput('videos | Event Loop | https://youtu.be/abc'),
    ).toEqual({
      ok: true,
      data: {
        category: 'videos',
        title: 'Event Loop',
        url: 'https://youtu.be/abc',
        note: undefined,
      },
    });
  });

  it('rejects invalid input', () => {
    expect(parseResourceInput('books only').ok).toBe(false);
    expect(parseResourceInput('other | Title').ok).toBe(false);
    expect(parseResourceInput('books |  ').ok).toBe(false);
    expect(
      parseResourceInput('books | Title | ftp://bad.example | note').ok,
    ).toBe(false);
  });

  it('renders home counts and admin hint', () => {
    const userScreen = resourcesHomeScreen(
      { books: 2, videos: 1, links: 0, interview: 0 },
      false,
    );
    expect(userScreen.text).toContain('3 curated resources');
    expect(userScreen.text).not.toContain('/addresource');
    expect(userScreen.buttons).toHaveLength(5);
    expect(userScreen.buttons[4][0].text).toBe('➕ Suggest a resource');
    expect(userScreen.buttons[4][1].text).toBe('🔖 My Saved');

    const adminScreen = resourcesHomeScreen(
      { books: 0, videos: 0, links: 0, interview: 0 },
      true,
    );
    expect(adminScreen.text).toContain('No resources added yet');
    expect(adminScreen.text).toContain('/addresource');
    expect(adminScreen.buttons[4][0].text).toBe('➕ Add a resource');
    expect(adminScreen.buttons[4][1].text).toBe('🔖 My Saved');
    expect(adminScreen.buttons).toHaveLength(6);
    expect(cbData(adminScreen.buttons[5][0])).toBe('res:tease_pick:0');
  });

  it('formats channel resource teaser without exposing raw URL', () => {
    const html = formatChannelResourceTeaser(
      {
        id: 1,
        category: 'books',
        title: 'DDIA <2nd>',
        url: 'https://dataintensive.net',
        note: 'Distributed & reliable',
      },
      'techvibe_zbot',
    );
    expect(html).toContain('New Resource on the Bot — Go Check It Out!');
    expect(html).toContain('DDIA &lt;2nd&gt;');
    expect(html).toContain('📚 Books');
    expect(html).toContain('Distributed &amp; reliable');
    expect(html).not.toContain('dataintensive.net');
    expect(html).toContain('Join my TechVibe community bot: @techvibe_zbot');
    expect(html).toContain('#TechVibe #resources');
  });

  it('formats resources hub teaser and single resource card', () => {
    const hub = formatChannelResourcesHubTeaser(12, 'techvibe_zbot');
    expect(hub).toContain('Curated Dev Resources on the Bot!');
    expect(hub).toContain('12 curated resources');
    expect(hub).toContain('Join my TechVibe community bot: @techvibe_zbot');

    const card = formatResourceCard({
      id: 1,
      category: 'videos',
      title: 'Event Loop & Microtasks',
      url: 'https://youtu.be/abc',
      note: 'Must watch',
    });
    expect(card).toContain('🎬 Videos');
    expect(card).toContain('Event Loop &amp; Microtasks');
    expect(card).toContain('Must watch');
    expect(card).toContain('https://youtu.be/abc');
  });

  it('renders resource tease picker with pagination and hub option', () => {
    const items = Array.from({ length: PAGE_SIZE + 1 }, (_, i) => ({
      id: i + 1,
      category: 'links',
      title: i === 0 ? 'A'.repeat(55) : `Item ${i + 1}`,
      url: null,
      note: null,
    }));
    const page0 = resourceTeasePickerScreen(items, 0);
    expect(cbData(page0.buttons[0][0])).toBe('res:tease:1');
    expect(page0.buttons[0][0].text.endsWith('…')).toBe(true);
    expect(cbData(page0.buttons[0][1])).toBe('res:del_ask:1:pick:0');
    const flat = page0.buttons.flat();
    expect(flat.some((b) => cbData(b) === 'res:tease_pick:1')).toBe(true);
    expect(flat.some((b) => cbData(b) === 'res:tease_hub')).toBe(true);
    expect(flat.some((b) => cbData(b) === 'res:home')).toBe(true);
  });

  it('escapes HTML, shows admin ids, and paginates', () => {
    const items = Array.from({ length: PAGE_SIZE + 2 }, (_, i) => ({
      id: i + 1,
      category: 'books',
      title: `Book <${i + 1}>`,
      url: i === 0 ? 'https://example.com/?a=1&b=2' : null,
      note: i === 0 ? 'A & B' : null,
    }));

    const page0 = resourceCategoryScreen('books', items, 0, true, new Set([1]));
    expect(page0.text).toContain(
      '[#1] <a href="https://example.com/?a=1&amp;b=2">Book &lt;1&gt;</a> — A &amp; B',
    );
    expect(page0.buttons).toHaveLength(10);
    expect(page0.buttons[0][0].text).toBe('✅ Book <1>');
    expect(cbData(page0.buttons[0][1])).toBe('res:tease:1');
    expect(cbData(page0.buttons[0][2])).toBe('res:del_ask:1:books:0');

    const userPage1 = resourceCategoryScreen('books', items, 1, false);
    expect(userPage1.text).not.toContain('[#');
    expect(userPage1.text).toContain('Book &lt;9&gt;');
    expect(
      userPage1.buttons
        .flat()
        .some(
          (b) =>
            cbData(b)?.startsWith('res:tease:') ||
            cbData(b)?.startsWith('res:del_ask:'),
        ),
    ).toBe(false);
  });
});
