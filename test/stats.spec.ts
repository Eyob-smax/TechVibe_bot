import {
  activityLabel,
  contributorFrom,
  formatActivityLog,
  formatDuration,
  formatStatsReport,
  normalizeMissedTopic,
} from '../src/bot/utils/stats-format.js';

describe('stats helpers', () => {
  it('derives contributor labels safely', () => {
    expect(
      contributorFrom({ username: 'abebe_dev', first_name: 'Abebe' }),
    ).toBe('@abebe_dev');
    expect(contributorFrom({ first_name: 'Selam' })).toBe('Selam');
    expect(contributorFrom({})).toBeUndefined();
    expect(contributorFrom({ username: 'a'.repeat(60) })).toHaveLength(40);
  });

  it('normalizes short missed topics and drops sentences/secrets/urls', () => {
    expect(normalizeMissedTopic('Kubernetes')).toBe('kubernetes');
    expect(normalizeMissedTopic('what is GraphQL?')).toBe('graphql');
    expect(normalizeMissedTopic('system design')).toBe('system design');
    expect(normalizeMissedTopic('https://example.com')).toBeUndefined();
    expect(normalizeMissedTopic('ghp_' + 'a1'.repeat(18))).toBeUndefined();
    expect(
      normalizeMissedTopic('this is way too long a sentence'),
    ).toBeUndefined();
    expect(normalizeMissedTopic('hi')).toBeUndefined();
  });

  it('formats uptime durations cleanly', () => {
    expect(formatDuration(45_000)).toBe('45s');
    expect(formatDuration(14 * 60_000 + 30_000)).toBe('14m 30s');
    expect(formatDuration(2 * 3600_000 + 5 * 60_000)).toBe('2h 5m');
    expect(formatDuration(3 * 86400_000 + 4 * 3600_000 + 12 * 60_000)).toBe(
      '3d 4h 12m',
    );
  });

  it('renders the full HTML stats report with escaping', () => {
    const html = formatStatsReport({
      range: '7d',
      subscribers: 1222,
      joinsWeek: 5,
      joinsTotal: 42,
      referralLinks: 3,
      friendsInvited: 4,
      usersUnlocked: 1,
      gateHits: 10,
      gateJoined: 4,
      articles: 90,
      resourcesByCat: { books: 2, videos: 1, links: 3, interview: 0 },
      questions: 5,
      openJobs: 2,
      jobApplications: 4,
      jobApproved: 1,
      submissionsPending: 1,
      submissionsApproved: 3,
      submissionsRejected: 1,
      features: { resources: 8, projects: 5 },
      resourceCatViews: { books: 6, links: 2 },
      quizPlayed: 12,
      askSent: 2,
      referralUnlocks: 1,
      missedTopics: [{ topic: 'kubernetes', count: 4 }],
      contributors: [
        { name: '@abebe_dev', resources: 1, questions: 2, total: 3 },
        { name: '<script>', resources: 1, questions: 0, total: 1 },
      ],
      uptimeMs: 75_000,
      rssMb: 64,
      heapMb: 32,
      nodeVersion: 'v24.0.0',
      updatesHandled: 20,
      avgLatencyMs: 14,
      errorsCount: 0,
      dbPingMs: 28,
    });

    expect(html).toContain('Bot Stats (Last 7 days)');
    expect(html).toContain('Subscribers: <b>1,222</b>');
    expect(html).toContain(
      'Referrals: <b>3</b> links, <b>4</b> friends, <b>1</b> unlocked',
    );
    expect(html).toContain('Daily questions answered: <b>12</b>');
    expect(html).toContain('kubernetes (4)');
    expect(html).toContain(
      '<b>@abebe_dev</b> — 3 approved (1 resource, 2 quizzes)',
    );
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('Uptime: <b>1m 15s</b>');
    expect(html).toContain('DB ping: <b>28 ms</b>');
  });

  it('maps anonymous activity labels and renders zero-PII activity logs', () => {
    expect(activityLabel('feature', 'jobs')).toBe('Jobs');
    expect(activityLabel('feature', 'submit_job')).toBe('Submit a Job');
    expect(activityLabel('resource_cat', 'books')).toBe('Resources (books)');
    expect(activityLabel('search_miss', 'secret query')).toBe(
      'Unmatched topic searches',
    );
    expect(activityLabel('gate_hit', '')).toBeUndefined();

    const log = formatActivityLog(
      3,
      {
        Jobs: 2,
        'Resources (books)': 4,
        'Bookmarks saved': 1,
      },
      5,
    );
    expect(log).toContain('Bot Activity</b> (last 5m)');
    expect(log).toContain('<b>3</b> visitors · <b>7</b> actions');
    expect(log).toContain(
      'Resources (books): <b>4</b> · Jobs: <b>2</b> · Bookmarks saved: <b>1</b>',
    );
    expect(log).toContain('Anonymous log · Built by @devwitheyob');
  });
});
