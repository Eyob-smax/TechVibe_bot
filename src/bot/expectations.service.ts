import { Injectable } from '@nestjs/common';
import { Context } from 'telegraf';

const MINUTE = 60 * 1000;

/** What someone's next message is for, after the bot asked them for it. */
export type Expected =
  | { kind: 'question' }
  | { kind: 'answer'; question: string }
  | { kind: 'change'; draft: string }
  | { kind: 'resource' }
  | { kind: 'interview_question' }
  | { kind: 'post_job'; mode?: 'hiring' | 'external' }
  | { kind: 'apply_cv'; jobId: number }
  | { kind: 'apply_note'; jobId: number; cvFileId: string; cvFileName: string }
  | {
      kind: 'review_comment';
      applicationId: number;
      decision: 'approved' | 'rejected' | 'comment';
    };

/** A change left waiting must not swallow a voice note meant as a new post. */
const LASTS: Record<Expected['kind'], number> = {
  question: 60 * MINUTE,
  answer: 60 * MINUTE,
  change: 10 * MINUTE,
  resource: 15 * MINUTE,
  interview_question: 15 * MINUTE,
  post_job: 30 * MINUTE,
  apply_cv: 30 * MINUTE,
  apply_note: 30 * MINUTE,
  review_comment: 30 * MINUTE,
};

/**
 * Remembers what the bot asked each person for. Telegram offers to reply when
 * the bot asks, but people often just type instead.
 */
@Injectable()
export class ExpectationsService {
  private readonly expected = new Map<
    number,
    { what: Expected; until: number }
  >();

  set(ctx: Context, what: Expected) {
    const now = Date.now();
    for (const [id, { until }] of this.expected) {
      if (until < now) this.expected.delete(id);
    }
    if (!ctx.from) return;
    this.expected.set(ctx.from.id, { what, until: now + LASTS[what.kind] });
  }

  get(ctx: Context): Expected | undefined {
    const entry = this.expected.get(ctx.from?.id ?? 0);
    return entry && entry.until >= Date.now() ? entry.what : undefined;
  }

  clear(ctx: Context) {
    if (ctx.from) this.expected.delete(ctx.from.id);
  }
}
