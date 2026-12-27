import {
  buildSummaryPromptInput,
  eatSundayWeekKey,
  fallbackOneSentence,
  formatWeeklyRecap,
  isSundayRecapWindow,
  MAX_SUMMARY_LENGTH,
  recapItemCount,
  sanitizeAiSummary,
} from '../src/bot/utils/recap-format.js';

describe('weekly recap format', () => {
  it('computes the most recent Sunday weekKey in EAT', () => {
    // Sunday 2026-12-27 18:00 EAT (15:00 UTC)
    expect(eatSundayWeekKey(new Date('2026-12-27T15:00:00Z'))).toBe(
      '2026-12-27',
    );
    // Saturday 2026-12-26 23:00 UTC = Sunday 2026-12-27 02:00 EAT
    expect(eatSundayWeekKey(new Date('2026-12-26T23:00:00Z'))).toBe(
      '2026-12-27',
    );
    // Monday 2026-12-28 08:00 EAT (05:00 UTC) -> Sunday 2026-12-27
    expect(eatSundayWeekKey(new Date('2026-12-28T05:00:00Z'))).toBe(
      '2026-12-27',
    );
    // Saturday 2026-12-26 12:00 EAT (09:00 UTC) -> previous Sunday 2026-12-20
    expect(eatSundayWeekKey(new Date('2026-12-26T09:00:00Z'))).toBe(
      '2026-12-20',
    );
  });

  it('detects the Sunday 18:00+ EAT recap window', () => {
    // Sunday 17:59 EAT (14:59 UTC)
    expect(isSundayRecapWindow(new Date('2026-12-27T14:59:00Z'))).toBe(false);
    // Sunday 18:00 EAT (15:00 UTC)
    expect(isSundayRecapWindow(new Date('2026-12-27T15:00:00Z'))).toBe(true);
    // Sunday 23:30 EAT (20:30 UTC)
    expect(isSundayRecapWindow(new Date('2026-12-27T20:30:00Z'))).toBe(true);
    // Monday 00:00 EAT (Sunday 21:00 UTC)
    expect(isSundayRecapWindow(new Date('2026-12-27T21:00:00Z'))).toBe(false);
  });

  it('sanitizes AI summaries and blocks secrets', () => {
    expect(sanitizeAiSummary('  "Big week\nwith Redis & Docker."  ')).toBe(
      'Big week with Redis & Docker.',
    );
    expect(sanitizeAiSummary('   ')).toBeUndefined();
    expect(sanitizeAiSummary(`Use ghp_${'a1'.repeat(18)} now`)).toBeUndefined();

    const long = 'a'.repeat(MAX_SUMMARY_LENGTH + 40);
    const cleaned = sanitizeAiSummary(long)!;
    expect(cleaned.length).toBeLessThanOrEqual(MAX_SUMMARY_LENGTH);
    expect(cleaned.endsWith('…')).toBe(true);
  });

  it('builds deterministic fallback sentences skipping zeros', () => {
    expect(
      fallbackOneSentence({
        articles: [{ post: 'A', post_link: null }],
        jobs: [],
        resources: [],
        newQuestionsCount: 0,
      }),
    ).toBe('This week on @devwitheyob: 1 article.');

    expect(
      fallbackOneSentence({
        articles: [{ post: 'A', post_link: null }],
        jobs: [{ id: 1, title: 'Dev', location: 'Remote' }],
        resources: [{ title: 'Book', url: null, category: 'books' }],
        newQuestionsCount: 2,
      }),
    ).toBe(
      'This week on @devwitheyob: 1 article, 1 open job, 1 resource, and 2 new interview quizzes.',
    );
  });

  it('counts items and builds concise prompt input', () => {
    const input = {
      articles: [{ post: 'Article of the day: Redis\nBody', post_link: null }],
      jobs: [{ id: 3, title: 'Backend Dev', location: 'Addis' }],
      resources: [
        { title: 'DDIA', url: 'https://dataintensive.net', category: 'books' },
      ],
      newQuestionsCount: 1,
      botUsername: 'tv_bot',
    };
    expect(recapItemCount(input)).toBe(4);
    const prompt = buildSummaryPromptInput(input);
    expect(prompt).toContain('Articles:\n- Redis');
    expect(prompt).toContain('Open jobs:\n- Backend Dev (Addis)');
    expect(prompt).toContain('New resources:\n- DDIA');
    expect(prompt).toContain('1 new question');
  });

  it('formats weekly recap HTML with escaped text, links, and footer', () => {
    const html = formatWeeklyRecap(
      {
        articles: [
          {
            post: 'Article of the day: Fast <Caching>\nBody',
            post_link: 'https://t.me/devwitheyob/10?a=1&b=2',
          },
        ],
        jobs: [{ id: 4, title: 'Node & TS', location: 'Remote' }],
        resources: [
          {
            title: 'System Design',
            url: 'https://example.com',
            category: 'links',
          },
        ],
        newQuestionsCount: 3,
        botUsername: 'tv_bot',
      },
      'Big week with caching & a new backend role.',
    );

    expect(html).toContain('🗓 <b>This week on @devwitheyob</b>');
    expect(html).toContain(
      '<i>Big week with caching &amp; a new backend role.</i>',
    );
    expect(html).toContain(
      '<a href="https://t.me/devwitheyob/10?a=1&amp;b=2">Fast &lt;Caching&gt;</a>',
    );
    expect(html).toContain(
      '<a href="https://t.me/tv_bot?start=apply-4">Node &amp; TS</a> (Remote)',
    );
    expect(html).toContain('<a href="https://example.com">System Design</a>');
    expect(html).toContain(
      '<a href="https://t.me/tv_bot?start=questions">3 new interview questions added — practice in the bot!</a>',
    );
    expect(html).toContain('Join my TechVibe community bot: @tv_bot');
    expect(html).toContain('#TechVibe #WeeklyRecap');
  });

  it('clamps very long titles so the weekly recap stays under Telegram 4096 limit', () => {
    const longTitle = 'Architecture '.repeat(40);
    const html = formatWeeklyRecap(
      {
        articles: Array.from({ length: 10 }, (_, i) => ({
          post: `Article ${i}: ${longTitle}\nBody`,
          post_link: `https://t.me/devwitheyob/${i + 1}`,
        })),
        jobs: Array.from({ length: 6 }, (_, i) => ({
          id: i + 1,
          title: `Role ${i}: ${longTitle}`,
          location: 'Remote '.repeat(20),
        })),
        resources: Array.from({ length: 8 }, (_, i) => ({
          title: `Res ${i}: ${longTitle}`,
          url: `https://example.com/${i}`,
          category: 'links',
        })),
        newQuestionsCount: 5,
        botUsername: 'tv_bot',
      },
      'A busy week across backend, infra, and hiring.',
    );

    expect(html.length).toBeLessThan(4096);
    expect(html).toContain('…');
  });
});
