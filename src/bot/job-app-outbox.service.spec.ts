import { jest } from '@jest/globals';
import {
  collectOutbox,
  outboxKeyFromBotToken,
  type OutboxItem,
} from './job-app-outbox.service.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

describe('collectOutbox', () => {
  it('delivers each item and reports the result back', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fake = jest.fn((url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(
        init?.method === 'POST'
          ? json({ ok: true })
          : json({
              items: [
                { id: 1, kind: 'job', payload: { title: 'A' } },
                { id: 2, kind: 'job', payload: { title: 'B' } },
              ],
            }),
      );
    });
    const deliver = jest.fn((item: OutboxItem) =>
      Promise.resolve(
        item.id === 1
          ? { ok: true as const, ref: 41 }
          : { ok: false as const, error: 'bad' },
      ),
    );

    const count = await collectOutbox({
      url: 'https://app.example/',
      key: 'k',
      fetch: fake as unknown as typeof fetch,
      deliver,
    });

    expect(count).toBe(2);
    expect(calls[0].url).toBe('https://app.example/api/techvibe/outbox');
    expect(
      (calls[0].init?.headers as Record<string, string>).authorization,
    ).toBe('Bearer k');
    const reports = calls
      .filter((c) => c.init?.method === 'POST')
      .map((c) => JSON.parse(c.init?.body as string) as unknown);
    expect(reports).toEqual([
      { id: 1, ok: true, ref: 41 },
      { id: 2, ok: false, error: 'bad' },
    ]);
  });

  it('reports a thrown delivery as a failure', async () => {
    const posts: unknown[] = [];
    const fake = (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') posts.push(JSON.parse(init.body as string));
      return Promise.resolve(
        init?.method === 'POST'
          ? json({ ok: true })
          : json({ items: [{ id: 7, kind: 'job', payload: {} }] }),
      );
    };
    await collectOutbox({
      url: 'https://app.example',
      key: 'k',
      fetch: fake as unknown as typeof fetch,
      deliver: () => Promise.reject(new Error('boom')),
    });
    expect(posts).toEqual([{ id: 7, ok: false, error: 'boom' }]);
  });

  it('throws when the app refuses the key', async () => {
    await expect(
      collectOutbox({
        url: 'https://app.example',
        key: 'wrong',
        fetch: (() =>
          Promise.resolve(
            json({ error: 'no' }, 401),
          )) as unknown as typeof fetch,
        deliver: () => Promise.resolve({ ok: true }),
      }),
    ).rejects.toThrow('HTTP 401');
  });
});

describe('outboxKeyFromBotToken', () => {
  it('is stable, hex, and ignores surrounding spaces', () => {
    const key = outboxKeyFromBotToken('123:abc');
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(outboxKeyFromBotToken(' 123:abc ')).toBe(key);
    expect(outboxKeyFromBotToken('123:abd')).not.toBe(key);
  });
});
