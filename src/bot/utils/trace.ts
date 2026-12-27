import { createHash } from 'node:crypto';
import type { Context } from 'telegraf';

export interface UpdateTrace {
  traceId: string;
  kind: string;
  actor: string;
}

export function redactSecrets(input: string): string {
  return input
    .replace(/\/file\/bot[^/\s]+\/[^\s"']+/gi, '/file/[REDACTED]')
    .replace(/\b\d{8,10}:[A-Za-z0-9_-]{30,}\b/g, '[REDACTED_TOKEN]')
    .replace(/(postgres(?:ql)?:\/\/[^:\s/]+:)[^@\s]+@/gi, '$1[REDACTED]@')
    .replace(/(\bBearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/\bgh[pousr]_[A-Za-z0-9_]{20,}\b/g, '[REDACTED_GH]')
    .replace(/\bAIza[0-9A-Za-z_-]{25,}\b/g, '[REDACTED_GOOGLE]')
    .replace(/\bsk-[A-Za-z0-9_-]{20,}\b/g, '[REDACTED_KEY]');
}

export function anonymizeActor(
  userId: number | undefined,
  adminId: number,
): string {
  if (!userId) return 'system';
  if (userId === adminId) return 'admin';
  return `u:${createHash('sha256').update(String(userId)).digest('hex').slice(0, 8)}`;
}

/** Describes an update without ever including raw message text, queries, or usernames. */
export function describeUpdate(ctx: Context, adminId: number): UpdateTrace {
  const traceId = `u${ctx.update?.update_id ?? 0}`;
  const actor = anonymizeActor(ctx.from?.id, adminId);

  if (ctx.channelPost) return { traceId, kind: 'channel_post', actor };
  if (ctx.editedChannelPost) {
    return { traceId, kind: 'edited_channel_post', actor };
  }
  if (ctx.inlineQuery) return { traceId, kind: 'inline', actor };
  if (ctx.chatMember) return { traceId, kind: 'chat_member', actor };

  const query = ctx.callbackQuery;
  if (query && 'data' in query && typeof query.data === 'string') {
    const prefix = query.data
      .split(':')
      .slice(0, 2)
      .join(':')
      .replace(/[^a-z0-9_:-]/gi, '')
      .slice(0, 32);
    return { traceId, kind: `btn:${prefix || 'unknown'}`, actor };
  }

  const msg = ctx.message as Record<string, unknown> | undefined;
  if (msg) {
    if (typeof msg.text === 'string' && msg.text.startsWith('/')) {
      const cmd = /^\/([a-z0-9_]{1,24})/i.exec(msg.text)?.[1]?.toLowerCase();
      return { traceId, kind: `cmd:/${cmd ?? 'unknown'}`, actor };
    }
    if ('document' in msg) return { traceId, kind: 'document', actor };
    if ('voice' in msg) return { traceId, kind: 'voice', actor };
    if ('poll' in msg) return { traceId, kind: 'poll', actor };
    if ('text' in msg) return { traceId, kind: 'text', actor };
    return { traceId, kind: 'message', actor };
  }

  return { traceId, kind: 'update', actor };
}

export function formatTraceLine(
  trace: UpdateTrace,
  durationMs: number,
  status: 'ok' | 'gated' | 'error',
  error?: string,
): string {
  const base = `trace=${trace.traceId} kind=${trace.kind} actor=${trace.actor} ms=${Math.round(durationMs)} status=${status}`;
  if (!error) return base;
  const safeErr = redactSecrets(error)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  return `${base} error=${safeErr}`;
}
