import { describe, expect, it, vi } from 'vitest';
import { envelopeUrl, reportFailure } from './report.ts';

const dsn = 'https://klucz@o1.ingest.de.sentry.io/42';

describe('reportFailure', () => {
  it('bez DSN nic nie wysyła', async () => {
    const fetchFn = vi.fn();
    expect(await reportFailure('daily-sync', ['x'], { dsn: '', fetch: fetchFn })).toBe(false);
    expect(envelopeUrl('nie-dsn')).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('wysyła kopertę: nagłówek, typ, zdarzenie', async () => {
    const fetchFn = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response('{}'));
    expect(await reportFailure('daily-sync', ['a'.repeat(900), 'b'], { dsn, fetch: fetchFn as typeof fetch })).toBe(true);
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe('https://o1.ingest.de.sentry.io/api/42/envelope/');
    expect((init!.headers as Record<string, string>)['X-Sentry-Auth']).toContain('sentry_key=klucz');
    const lines = String(init!.body).trimEnd().split('\n').map((l) => JSON.parse(l));
    expect(lines).toHaveLength(3);
    expect(lines[0].event_id).toBe(lines[2].event_id);
    expect(lines[1]).toEqual({ type: 'event' });
    expect(lines[2].tags.job).toBe('daily-sync');
    expect(lines[2].extra.errors[0]).toHaveLength(500);
  });

  it('awaria Sentry nie przerywa zadania', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = (async () => { throw new Error('brak sieci'); }) as typeof fetch;
    expect(await reportFailure('notify', ['x'], { dsn, fetch: failing })).toBe(false);
    vi.restoreAllMocks();
  });
});
