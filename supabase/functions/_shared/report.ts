// Zgłaszanie awarii zadań serwera do Sentry (koperta HTTP, bez paczek). Wyłączone bez sekretu SENTRY_DSN.
// Wysyłamy tylko nazwę zadania i komunikaty błędów – żadnych danych użytkowników. Nigdy nie rzuca wyjątku.
// Format: https://develop.sentry.dev/sdk/data-model/envelopes/

import { readEnv } from './env.ts';

const MAX_ERRORS = 10;
const MAX_LENGTH = 500;

export interface ReportDeps {
  dsn?: string;
  fetch?: typeof fetch;
  now?: () => Date;
}

export function envelopeUrl(dsn: string): { url: string; key: string } | null {
  const m = /^https:\/\/([^@:/\s]+)@([^/\s]+)\/(\d+)$/.exec(dsn.trim());
  return m ? { url: `https://${m[2]}/api/${m[3]}/envelope/`, key: m[1]! } : null;
}

export async function reportFailure(job: string, errors: readonly string[], deps: ReportDeps = {}): Promise<boolean> {
  const dsn = deps.dsn ?? readEnv('SENTRY_DSN');
  const target = dsn ? envelopeUrl(dsn) : null;
  if (!target) return false;
  const sentAt = (deps.now?.() ?? new Date()).toISOString();
  const eventId = crypto.randomUUID().replaceAll('-', '');
  const event = {
    event_id: eventId,
    timestamp: sentAt,
    platform: 'javascript',
    level: 'error',
    environment: 'backend',
    logger: job,
    message: { formatted: `Zadanie ${job} nie powiodło się` },
    fingerprint: ['backend-job', job],
    tags: { job },
    extra: { errors: errors.slice(0, MAX_ERRORS).map((e) => e.slice(0, MAX_LENGTH)), count: errors.length },
  };
  const body = [{ event_id: eventId, sent_at: sentAt }, { type: 'event' }, event].map((p) => JSON.stringify(p)).join('\n');
  try {
    const res = await (deps.fetch ?? fetch)(target.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=radar-backend/1.0, sentry_key=${target.key}`,
      },
      body: `${body}\n`,
      signal: AbortSignal.timeout(5000),
    });
    await res.body?.cancel();
    if (!res.ok) console.error(`Sentry: HTTP ${res.status}`);
    return res.ok;
  } catch (e) {
    console.error(`Sentry: ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
}

/** Uruchamia zadanie; wyjątek zgłasza i przekazuje dalej. */
export async function withReport<T>(job: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    await reportFailure(job, [e instanceof Error ? e.message : String(e)]);
    throw e;
  }
}
