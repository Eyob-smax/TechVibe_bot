import { createHmac } from 'node:crypto';
import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateInterviewQuestionDto } from './dto/interview-questions.dto.js';
import { CreateJobDto } from './dto/jobs.dto.js';
import { InterviewQuestionsService } from './interview-questions.service.js';
import { JobsService } from './jobs.service.js';

const DEFAULT_URL = 'https://job-application-assistant-beta-three.vercel.app';
const DEFAULT_POLL_MS = 30_000;

export type OutboxItem = { id: number; kind: string; payload: unknown };
export type Delivered =
  | { ok: true; ref?: number }
  | { ok: false; error: string };

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/**
 * The key for the job app's outbox. Both sides derive it from the bot token,
 * so nothing new has to be configured and the token never leaves the bot.
 */
export const outboxKeyFromBotToken = (botToken: string) =>
  createHmac('sha256', botToken.trim())
    .update('job-application-assistant:techvibe-outbox')
    .digest('hex');

/** Checks a payload against a DTO and returns the first problem, if any. */
async function check<T extends object>(
  dto: new () => T,
  payload: unknown,
): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
  if (!payload || typeof payload !== 'object') {
    return { ok: false, error: 'Empty payload' };
  }
  const value = plainToInstance(dto, payload);
  const problems = await validate(value, { whitelist: true });
  if (problems.length) {
    const first = Object.values(problems[0].constraints ?? {})[0];
    return { ok: false, error: first ?? 'Invalid payload' };
  }
  return { ok: true, value };
}

/**
 * Collects jobs and quiz questions shared from the job application app.
 * The bot calls out over HTTPS, so it needs no public address or open port.
 */
export async function collectOutbox(options: {
  url: string;
  key: string;
  fetch: typeof fetch;
  deliver: (item: OutboxItem) => Promise<Delivered>;
}): Promise<number> {
  const endpoint = `${options.url.replace(/\/+$/, '')}/api/techvibe/outbox`;
  const headers = {
    authorization: `Bearer ${options.key}`,
    'content-type': 'application/json',
  };
  const response = await options.fetch(endpoint, {
    headers,
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`Outbox returned HTTP ${response.status}`);
  }
  const body = (await response.json()) as { items?: OutboxItem[] };
  const items = Array.isArray(body.items) ? body.items : [];
  for (const item of items) {
    let result: Delivered;
    try {
      result = await options.deliver(item);
    } catch (error) {
      result = { ok: false, error: errorMessage(error) };
    }
    await options.fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ id: item.id, ...result }),
      signal: AbortSignal.timeout(15_000),
    });
  }
  return items.length;
}

@Injectable()
export class JobAppOutboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(JobAppOutboxService.name);
  private readonly url: string;
  private readonly key: string;
  private readonly pollMs: number;
  private timer?: NodeJS.Timeout;
  private running = false;
  private lastError = '';

  constructor(
    config: ConfigService,
    private readonly jobs: JobsService,
    private readonly interviewQuestions: InterviewQuestionsService,
  ) {
    this.url = config.get<string>('JOB_APP_URL')?.trim() || DEFAULT_URL;
    this.key =
      config.get<string>('JOB_APP_OUTBOX_KEY')?.trim() ||
      outboxKeyFromBotToken(config.get<string>('BOT_TOKEN') ?? '');
    const poll = Number(config.get<string>('JOB_APP_POLL_MS'));
    this.pollMs =
      Number.isFinite(poll) && poll >= 5_000 ? poll : DEFAULT_POLL_MS;
  }

  onModuleInit() {
    if (this.url === 'off' || process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.tick(), this.pollMs);
    this.timer.unref();
    void this.tick();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const count = await collectOutbox({
        url: this.url,
        key: this.key,
        fetch,
        deliver: (item) => this.deliver(item),
      });
      if (count) this.logger.log(`Delivered ${count} item(s) from the job app`);
      this.lastError = '';
    } catch (error) {
      const message = errorMessage(error);
      // Say it once, not every 30 seconds.
      if (message !== this.lastError) {
        this.logger.warn(`Could not collect the job app outbox: ${message}`);
        this.lastError = message;
      }
    } finally {
      this.running = false;
    }
  }

  async deliver(item: OutboxItem): Promise<Delivered> {
    if (item.kind === 'job') {
      const checked = await check(CreateJobDto, item.payload);
      if (!checked.ok) return checked;
      const created = await this.jobs.createJobApi(checked.value);
      return { ok: true, ref: (created as { id?: number }).id };
    }
    if (item.kind === 'question') {
      const checked = await check(CreateInterviewQuestionDto, item.payload);
      if (!checked.ok) return checked;
      const saved = await this.interviewQuestions.createQuestionApi(
        checked.value,
      );
      return { ok: true, ref: saved.id };
    }
    return { ok: false, error: `Unknown kind: ${item.kind}` };
  }
}
