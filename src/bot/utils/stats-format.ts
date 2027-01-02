import { findSecret } from './post-rules.js';
import { escapeHtml } from './post-text.js';
import { RESOURCE_CATEGORIES } from './resources-format.js';

export type StatsRange = '7d' | 'all';

export interface ContributorStat {
  name: string;
  resources: number;
  questions: number;
  jobs?: number;
  total: number;
}

export interface StatsReport {
  range: StatsRange;
  subscribers?: number;
  joinsWeek: number;
  joinsTotal: number;
  referralLinks: number;
  friendsInvited: number;
  usersUnlocked: number;
  gateHits: number;
  gateJoined: number;
  articles: number;
  resourcesByCat: Record<string, number>;
  questions: number;
  openJobs: number;
  jobApplications: number;
  jobApproved: number;
  submissionsPending: number;
  submissionsApproved: number;
  submissionsRejected: number;
  features: Record<string, number>;
  resourceCatViews: Record<string, number>;
  quizPlayed: number;
  askSent: number;
  referralUnlocks: number;
  missedTopics: { topic: string; count: number }[];
  contributors: ContributorStat[];
  uptimeMs: number;
  rssMb: number;
  heapMb: number;
  nodeVersion: string;
  updatesHandled: number;
  avgLatencyMs: number;
  errorsCount: number;
  dbPingMs: number;
}

const FEATURE_LABELS: Record<string, string> = {
  projects: 'Projects',
  experience: 'Experience & Resume',
  resume: 'Resume PDF',
  jobs: 'Jobs',
  resources: 'Resources',
  questions: 'Daily Questions',
  posts: 'Last 5 Posts',
  articles: 'Find an Article',
  article_search: 'Article searches',
  inline: 'Inline searches',
  saved: 'Saved list (/saved)',
  bookmark_save: 'Bookmarks saved',
  recap: 'Weekly recap (/recap)',
  submit_job: 'Submit a Job',
  add_resource: 'Add a Resource',
  contribute: 'Contribute menu',
  ask: 'Ask Eyob button',
  work: "Eyob's Work & CV",
  more: 'More menu',
  about: 'About',
  hide: 'Hide Menu',
};

export function activityLabel(
  event: string,
  target: string,
): string | undefined {
  if (event === 'feature') return FEATURE_LABELS[target] ?? target;
  if (event === 'resource_cat') return `Resources (${target})`;
  if (event === 'quiz_played') return 'Daily questions answered';
  if (event === 'ask_sent') return 'Anonymous questions sent';
  if (event === 'job_applied') return 'Job applications';
  if (event === 'referral_unlock') return 'Referral unlocks';
  if (event === 'gate_joined') return 'Joined channel';
  if (event === 'search_miss') return 'Unmatched topic searches';
  return undefined;
}

export function formatActivityLog(
  visitors: number,
  counts: Record<string, number>,
  windowMinutes: number,
): string {
  const entries = Object.entries(counts)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const totalActions = entries.reduce((sum, [, count]) => sum + count, 0);
  const shown = entries
    .slice(0, 8)
    .map(([label, count]) => `${escapeHtml(label)}: <b>${count}</b>`);
  const extra = entries.length > 8 ? ` · +${entries.length - 8} more` : '';
  return [
    `📡 <b>Bot Activity</b> (last ${windowMinutes}m)`,
    '',
    `• <b>${visitors}</b> ${visitors === 1 ? 'visitor' : 'visitors'} · <b>${totalActions}</b> ${totalActions === 1 ? 'action' : 'actions'}`,
    ...(shown.length > 0 ? [`• ${shown.join(' · ')}${extra}`] : []),
    '',
    '<i>Anonymous log · Built by @devwitheyob</i>',
  ].join('\n');
}

const TOPIC_FILLER = new Set([
  'a',
  'about',
  'an',
  'find',
  'for',
  'hello',
  'hey',
  'hi',
  'how',
  'in',
  'is',
  'me',
  'my',
  'of',
  'on',
  'please',
  'show',
  'tell',
  'the',
  'to',
  'what',
]);

export function contributorFrom(from?: {
  username?: string;
  first_name?: string;
}): string | undefined {
  if (!from) return undefined;
  const raw = from.username?.trim()
    ? `@${from.username.trim().replace(/^@/, '')}`
    : from.first_name?.trim();
  if (!raw) return undefined;
  return raw.slice(0, 40);
}

export function normalizeMissedTopic(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (!trimmed || /^https?:\/\//i.test(trimmed) || findSecret(trimmed)) {
    return undefined;
  }
  const words = trimmed
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s+#.-]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0 || words.length > 3) return undefined;
  const topicWords = words.filter((word) => !TOPIC_FILLER.has(word));
  if (topicWords.length === 0 || topicWords.length > 2) return undefined;
  const normalized = topicWords.join(' ');
  if (normalized.length < 2 || normalized.length > 32) return undefined;
  return normalized;
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export function formatStatsReport(report: StatsReport): string {
  const label = report.range === '7d' ? 'Last 7 days' : 'All time';
  const totalResources = Object.values(report.resourcesByCat).reduce(
    (sum, n) => sum + n,
    0,
  );
  const resBreakdown = Object.entries(RESOURCE_CATEGORIES)
    .map(
      ([key, name]) =>
        `${name.split(' ')[1] ?? name}: ${report.resourcesByCat[key] ?? 0}`,
    )
    .join(', ');

  const featureRows: { name: string; count: number }[] = [
    ...Object.entries(report.features).map(([key, count]) => ({
      name: FEATURE_LABELS[key] ?? key,
      count,
    })),
    ...(report.quizPlayed > 0
      ? [{ name: 'Daily questions answered', count: report.quizPlayed }]
      : []),
    ...(report.askSent > 0
      ? [{ name: 'Anonymous questions sent', count: report.askSent }]
      : []),
  ]
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count);

  const topCat = Object.entries(report.resourceCatViews)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])[0];
  const topCatLabel = topCat
    ? `${RESOURCE_CATEGORIES[topCat[0] as keyof typeof RESOURCE_CATEGORIES] ?? topCat[0]} (${topCat[1]})`
    : undefined;

  const contributorLines =
    report.contributors.length === 0
      ? ['• None yet.']
      : report.contributors.map((item, idx) => {
          const parts = [
            ...(item.resources > 0
              ? [
                  `${item.resources} ${item.resources === 1 ? 'resource' : 'resources'}`,
                ]
              : []),
            ...(item.questions > 0
              ? [
                  `${item.questions} ${item.questions === 1 ? 'quiz' : 'quizzes'}`,
                ]
              : []),
            ...(item.jobs && item.jobs > 0
              ? [`${item.jobs} ${item.jobs === 1 ? 'job' : 'jobs'}`]
              : []),
          ];
          return `${idx + 1}. <b>${escapeHtml(item.name)}</b> — ${item.total} approved (${parts.join(', ')})`;
        });

  const missedLines =
    report.missedTopics.length > 0
      ? [
          '',
          '<i>Content gaps (0 articles):</i> ' +
            report.missedTopics
              .map((t) => `${escapeHtml(t.topic)} (${t.count})`)
              .join(', '),
        ]
      : [];

  return [
    `📊 <b>Bot Stats (${label})</b>`,
    '',
    '<b>📈 Channel &amp; Growth</b>',
    ...(report.subscribers !== undefined
      ? [`• Subscribers: <b>${report.subscribers.toLocaleString('en-US')}</b>`]
      : []),
    `• Join-link joins: <b>${report.joinsWeek}</b> this week / <b>${report.joinsTotal}</b> total`,
    `• Referrals: <b>${report.referralLinks}</b> links, <b>${report.friendsInvited}</b> friends, <b>${report.usersUnlocked}</b> unlocked`,
    ...(report.referralUnlocks > 0
      ? [`• Unlocks in range: <b>${report.referralUnlocks}</b>`]
      : []),
    `• Gate hits → Joined: <b>${report.gateHits}</b> → <b>${report.gateJoined}</b>`,
    '',
    '<b>📚 Library &amp; Queue</b>',
    `• Journal articles: <b>${report.articles}</b>`,
    `• Resources: <b>${totalResources}</b> (${resBreakdown})`,
    `• Interview questions: <b>${report.questions}</b>`,
    `• Jobs: <b>${report.openJobs}</b> open · <b>${report.jobApplications}</b> applications (<b>${report.jobApproved}</b> approved)`,
    `• Submissions: <b>${report.submissionsPending}</b> pending · <b>${report.submissionsApproved}</b> approved · <b>${report.submissionsRejected}</b> rejected`,
    '',
    '<b>🔥 Feature Usage</b>',
    ...(featureRows.length > 0
      ? featureRows.map(
          (row) => `• ${escapeHtml(row.name)}: <b>${row.count}</b>`,
        )
      : ['• No activity recorded in this period yet.']),
    ...(topCatLabel ? [`• Top resource category: <b>${topCatLabel}</b>`] : []),
    ...missedLines,
    '',
    '<b>🏆 Top Contributors</b>',
    ...contributorLines,
    '',
    '<b>⚙️ Performance &amp; Health</b>',
    `• Uptime: <b>${formatDuration(report.uptimeMs)}</b>`,
    `• Memory: <b>${report.rssMb} MB</b> RSS / <b>${report.heapMb} MB</b> heap`,
    `• Node: <b>${escapeHtml(report.nodeVersion)}</b>`,
    `• Updates: <b>${report.updatesHandled}</b> (avg <b>${report.avgLatencyMs} ms</b>)`,
    `• Errors: <b>${report.errorsCount}</b>`,
    `• DB ping: <b>${report.dbPingMs} ms</b>`,
  ].join('\n');
}
