import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Context, Markup } from 'telegraf';
import { DatabaseService } from '../database/database.service.js';
import { ChannelInfoService } from './channel-info.service.js';
import { REQUIRED_INVITES } from './utils/interview-question.js';
import {
  ContributorStat,
  formatStatsReport,
  StatsRange,
  StatsReport,
} from './utils/stats-format.js';
import { redactSecrets } from './utils/trace.js';

const MAX_RECENT_ERRORS = 10;

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const HTML = {
  parse_mode: 'HTML' as const,
  link_preview_options: { is_disabled: true },
};

const { callback } = Markup.button;

const utcDay = (date = new Date()) => date.toISOString().slice(0, 10);

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

@Injectable()
export class StatsService {
  private readonly logger = new Logger(StatsService.name);
  private readonly adminId: number;
  private readonly startedAt = Date.now();
  private updatesHandled = 0;
  private errorsCount = 0;
  private totalLatencyMs = 0;
  private readonly inflight = new Set<Promise<void>>();
  private readonly recentErrors: {
    at: string;
    kind: string;
    message: string;
  }[] = [];

  constructor(
    config: ConfigService,
    private readonly database: DatabaseService,
    private readonly channel: ChannelInfoService,
  ) {
    this.adminId = Number(config.getOrThrow<string>('BOT_ADMIN_ID'));
  }

  recordUpdate(durationMs: number) {
    this.updatesHandled += 1;
    this.totalLatencyMs += durationMs;
  }

  recordError(kind = 'unknown', message = '') {
    this.errorsCount += 1;
    this.recentErrors.push({
      at: new Date().toISOString(),
      kind,
      message: redactSecrets(message).replace(/\s+/g, ' ').trim().slice(0, 160),
    });
    if (this.recentErrors.length > MAX_RECENT_ERRORS) {
      this.recentErrors.shift();
    }
  }

  async healthSnapshot() {
    let dbOk = true;
    let dbPingMs = -1;
    const pingStart = performance.now();
    try {
      await this.database.$queryRaw`SELECT 1`;
      dbPingMs = Math.round(performance.now() - pingStart);
    } catch {
      dbOk = false;
    }
    return {
      status: dbOk ? 'ok' : 'degraded',
      uptimeSec: Math.floor((Date.now() - this.startedAt) / 1000),
      dbPingMs,
      updatesHandled: this.updatesHandled,
      avgLatencyMs:
        this.updatesHandled > 0
          ? Math.round(this.totalLatencyMs / this.updatesHandled)
          : 0,
      errorsCount: this.errorsCount,
      recentErrors: [...this.recentErrors],
    };
  }

  track(event: string, target = ''): void {
    const day = utcDay();
    const task = this.database.botStat
      .upsert({
        where: { day_event_target: { day, event, target } },
        create: { day, event, target, count: 1 },
        update: { count: { increment: 1 } },
      })
      .then(() => undefined)
      .catch((error: unknown) => {
        this.logger.warn(
          `Stat write failed (${event}:${target}): ${errorMessage(error)}`,
        );
      });
    this.inflight.add(task);
    void task.finally(() => this.inflight.delete(task));
  }

  trackFrom(ctx: Context, event: string, target = ''): void {
    if (ctx.from?.id === this.adminId) return;
    this.track(event, target);
  }

  async sendStats(ctx: Context, range: StatsRange = '7d') {
    const html = formatStatsReport(await this.buildReport(range));
    await ctx.reply(html, {
      ...HTML,
      ...Markup.inlineKeyboard(this.buttons(range)),
    });
  }

  async handleButton(ctx: Context): Promise<boolean> {
    const query = ctx.callbackQuery;
    const data = query && 'data' in query ? query.data : '';
    const match = /^stats:(7d|all)$/.exec(data);
    if (!match) return false;

    if (query?.from.id !== this.adminId) {
      await ctx.answerCbQuery();
      return true;
    }

    const range = match[1] as StatsRange;
    await ctx.answerCbQuery();
    const html = formatStatsReport(await this.buildReport(range));
    try {
      await ctx.editMessageText(html, {
        ...HTML,
        ...Markup.inlineKeyboard(this.buttons(range)),
      });
    } catch (error) {
      if (!/message is not modified/i.test(errorMessage(error))) throw error;
    }
    return true;
  }

  private buttons(range: StatsRange) {
    return [
      [
        callback(
          range === '7d' ? '• Last 7 days •' : 'Last 7 days',
          'stats:7d',
        ),
        callback(range === 'all' ? '• All time •' : 'All time', 'stats:all'),
      ],
      [callback('🔄 Refresh', `stats:${range}`)],
    ];
  }

  private async buildReport(range: StatsRange): Promise<StatsReport> {
    if (this.inflight.size > 0) {
      await Promise.allSettled([...this.inflight]);
    }

    const weekAgo = new Date(Date.now() - WEEK_MS);
    const sevenDaysAgoDay = utcDay(weekAgo);
    const pingStart = performance.now();
    const dbPingPromise = this.database.$queryRaw`SELECT 1`.then(() =>
      Math.round(performance.now() - pingStart),
    );

    const [
      dbPingMs,
      subscribers,
      joinsWeek,
      joinsTotal,
      referralLinks,
      friendsInvited,
      referralGroups,
      articles,
      resourceGroups,
      questions,
      openJobs,
      jobApplications,
      jobApproved,
      submissionGroups,
      approvedContributors,
      statRows,
    ] = await Promise.all([
      dbPingPromise,
      this.channel.subscribers(),
      this.database.channelJoin.count({ where: { date: { gte: weekAgo } } }),
      this.database.channelJoin.count(),
      this.database.referral.count(),
      this.database.referralJoin.count(),
      this.database.referralJoin.groupBy({
        by: ['referralId'],
        _count: true,
      }),
      this.database.post.count(),
      this.database.resource.groupBy({ by: ['category'], _count: true }),
      this.database.interviewQuestion.count(),
      this.database.job.count({ where: { status: 'open' } }),
      this.database.jobApplication.count(),
      this.database.jobApplication.count({ where: { status: 'approved' } }),
      this.database.pendingSubmission.groupBy({
        by: ['status'],
        _count: true,
      }),
      this.database.pendingSubmission.findMany({
        where: { status: 'approved', contributor: { not: null } },
        select: { contributor: true, kind: true },
      }),
      this.database.botStat.findMany({
        where: range === '7d' ? { day: { gte: sevenDaysAgoDay } } : {},
      }),
    ]);

    const resourcesByCat: Record<string, number> = {};
    for (const row of resourceGroups) {
      resourcesByCat[row.category] = row._count;
    }

    const submissionCounts: Record<string, number> = {};
    for (const row of submissionGroups) {
      submissionCounts[row.status] = row._count;
    }

    const contribMap = new Map<string, ContributorStat>();
    for (const row of approvedContributors) {
      const name = row.contributor;
      if (!name) continue;
      const entry = contribMap.get(name) ?? {
        name,
        resources: 0,
        questions: 0,
        total: 0,
      };
      if (row.kind === 'resource') entry.resources += 1;
      else if (row.kind === 'interview_question') entry.questions += 1;
      else if (row.kind === 'job') entry.jobs = (entry.jobs ?? 0) + 1;
      entry.total += 1;
      contribMap.set(name, entry);
    }
    const contributors = [...contribMap.values()]
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
      .slice(0, 10);

    const features: Record<string, number> = {};
    const resourceCatViews: Record<string, number> = {};
    const missedMap = new Map<string, number>();
    let gateHits = 0;
    let gateJoined = 0;
    let quizPlayed = 0;
    let askSent = 0;
    let referralUnlocks = 0;

    for (const row of statRows) {
      if (row.event === 'feature') {
        features[row.target] = (features[row.target] ?? 0) + row.count;
      } else if (row.event === 'resource_cat') {
        resourceCatViews[row.target] =
          (resourceCatViews[row.target] ?? 0) + row.count;
      } else if (row.event === 'gate_hit') {
        gateHits += row.count;
      } else if (row.event === 'gate_joined') {
        gateJoined += row.count;
      } else if (row.event === 'quiz_played') {
        quizPlayed += row.count;
      } else if (row.event === 'ask_sent') {
        askSent += row.count;
      } else if (row.event === 'referral_unlock') {
        referralUnlocks += row.count;
      } else if (row.event === 'search_miss' && row.target) {
        missedMap.set(row.target, (missedMap.get(row.target) ?? 0) + row.count);
      }
    }

    const missedTopics = [...missedMap.entries()]
      .map(([topic, count]) => ({ topic, count }))
      .sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic))
      .slice(0, 5);

    const mem = process.memoryUsage();
    const usersUnlocked = referralGroups.filter(
      (group) => group._count >= REQUIRED_INVITES,
    ).length;

    return {
      range,
      subscribers: subscribers ?? undefined,
      joinsWeek,
      joinsTotal,
      referralLinks,
      friendsInvited,
      usersUnlocked,
      gateHits,
      gateJoined,
      articles,
      resourcesByCat,
      questions,
      openJobs,
      jobApplications,
      jobApproved,
      submissionsPending: submissionCounts.pending ?? 0,
      submissionsApproved: submissionCounts.approved ?? 0,
      submissionsRejected: submissionCounts.rejected ?? 0,
      features,
      resourceCatViews,
      quizPlayed,
      askSent,
      referralUnlocks,
      missedTopics,
      contributors,
      uptimeMs: Date.now() - this.startedAt,
      rssMb: Math.round(mem.rss / 1024 / 1024),
      heapMb: Math.round(mem.heapUsed / 1024 / 1024),
      nodeVersion: process.version,
      updatesHandled: this.updatesHandled,
      avgLatencyMs:
        this.updatesHandled > 0
          ? Math.round(this.totalLatencyMs / this.updatesHandled)
          : 0,
      errorsCount: this.errorsCount,
      dbPingMs,
    };
  }
}
