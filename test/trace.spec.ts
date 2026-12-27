import type { Context } from 'telegraf';
import {
  anonymizeActor,
  describeUpdate,
  formatTraceLine,
  redactSecrets,
} from '../src/bot/utils/trace.js';

describe('trace and redaction utilities', () => {
  it('redacts Telegram tokens, file paths, DB passwords, and API keys', () => {
    const sample = [
      'bot 123456789:ABCDEFghijklmnopQRSTuvwxYZ1234567890',
      'https://api.telegram.org/file/bot123456789:secret/voice/1.oga',
      'postgresql://user:supersecret@db.example.com:5432/app',
      'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def',
      `ghp_${'a1'.repeat(18)}`,
      `AIza${'B'.repeat(30)}`,
      `sk-${'c2'.repeat(16)}`,
    ].join(' | ');

    const clean = redactSecrets(sample);
    expect(clean).not.toContain('ABCDEFghijklmnop');
    expect(clean).not.toContain('voice/1.oga');
    expect(clean).not.toContain('supersecret');
    expect(clean).not.toContain('eyJhbGciOi');
    expect(clean).not.toContain(`ghp_${'a1'.repeat(18)}`);
    expect(clean).not.toContain(`AIza${'B'.repeat(30)}`);
    expect(clean).not.toContain(`sk-${'c2'.repeat(16)}`);
    expect(clean).toContain('[REDACTED_TOKEN]');
    expect(clean).toContain('/file/[REDACTED]');
    expect(clean).toContain('[REDACTED]@');
    expect(clean).toContain('[REDACTED_GH]');
    expect(clean).toContain('[REDACTED_GOOGLE]');
    expect(clean).toContain('[REDACTED_KEY]');
  });

  it('anonymizes actors deterministically without exposing user IDs', () => {
    expect(anonymizeActor(undefined, 42)).toBe('system');
    expect(anonymizeActor(42, 42)).toBe('admin');
    const u1 = anonymizeActor(12345, 42);
    expect(u1).toMatch(/^u:[a-f0-9]{8}$/);
    expect(u1).toBe(anonymizeActor(12345, 42));
    expect(u1).not.toContain('12345');
    expect(u1).not.toBe(anonymizeActor(67890, 42));
  });

  it('describes updates without leaking raw text or callback payloads', () => {
    const cmd = describeUpdate(
      {
        update: { update_id: 10 },
        from: { id: 42 },
        message: { text: '/postjob secret details here' },
      } as unknown as Context,
      42,
    );
    expect(cmd).toEqual({
      traceId: 'u10',
      kind: 'cmd:/postjob',
      actor: 'admin',
    });

    const btn = describeUpdate(
      {
        update: { update_id: 11 },
        from: { id: 7 },
        callbackQuery: { data: 'bm:toggle:post:99' },
      } as unknown as Context,
      42,
    );
    expect(btn.kind).toBe('btn:bm:toggle');
    expect(btn.actor).toMatch(/^u:/);

    const text = describeUpdate(
      {
        update: { update_id: 12 },
        from: { id: 7 },
        message: { text: 'very private question text' },
      } as unknown as Context,
      42,
    );
    expect(text.kind).toBe('text');
    expect(JSON.stringify(text)).not.toContain('private');

    expect(
      describeUpdate(
        {
          update: { update_id: 13 },
          inlineQuery: { query: 'redis' },
        } as unknown as Context,
        42,
      ).kind,
    ).toBe('inline');
  });

  it('formats structured trace lines and redacts error strings', () => {
    const line = formatTraceLine(
      { traceId: 'u55', kind: 'cmd:/recap', actor: 'admin' },
      12.6,
      'error',
      'failed with postgresql://u:pw123@host/db',
    );
    expect(line).toBe(
      'trace=u55 kind=cmd:/recap actor=admin ms=13 status=error error=failed with postgresql://u:[REDACTED]@host/db',
    );
  });
});
