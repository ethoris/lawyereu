// Jeden przebieg funkcji notify (pg_cron co 15 min): zdarzenia „jutro wchodzi w życie” → rozesłanie
// zdarzeń do użytkowników → wysyłka pushy (zbiorczo, z limitem) → potwierdzenia Expo.
// Każda faza ma własną obsługę błędów – awaria jednej nie blokuje pozostałych.

import {
  chunk,
  errorCode,
  type ExpoPushMessage,
  type ExpoPushTicket,
  isDeviceNotRegistered,
  MAX_MESSAGES_PER_REQUEST,
  MAX_RECEIPT_IDS_PER_REQUEST,
  type PushSender,
} from './expo.ts';
import { eventReadiness, indexSubscriptions, matchEvent, subscriptionQuery } from './match.ts';
import { buildPushContent } from './messages.ts';
import { addDays, isQuietHour, warsawParts } from './time.ts';
import {
  DEFAULT_NOTIFY_CONFIG,
  type LogInsert,
  type NotifyConfig,
  type NotifyStore,
  type PendingDelivery,
  type PushPlan,
  type TicketCheck,
} from './types.ts';

export interface NotifyDeps {
  store: NotifyStore;
  expo: PushSender;
  now?: () => Date;
  config?: Partial<NotifyConfig>;
  log?: (msg: string) => void;
}

export interface NotifyResult {
  status: 'ok' | 'partial';
  stats: Record<string, number>;
  errors: string[];
}

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// ---------------------------------------------------------------------------
// Faza 1: rozesłanie zdarzeń (fan-out) do notification_log
// ---------------------------------------------------------------------------

export async function fanOutEvents(
  store: NotifyStore,
  now: Date,
  cfg: NotifyConfig,
): Promise<{ ready: number; waiting: number; dropped: number; recipients: number }> {
  const events = await store.getPendingEvents(cfg.eventBatch);
  const ready = [];
  const done: number[] = [];
  let waiting = 0;
  for (const e of events) {
    const r = eventReadiness(e, now, cfg);
    if (r === 'ready') ready.push(e);
    else if (r === 'drop') done.push(e.id);
    else waiting++;
  }
  const dropped = done.length;

  let recipients = 0;
  if (ready.length > 0) {
    const idx = indexSubscriptions(await store.getSubscriptions(subscriptionQuery(ready)));
    const rows: LogInsert[] = [];
    for (const e of ready) {
      for (const r of matchEvent(e, idx, cfg)) rows.push({ ...r, event_id: e.id, event_key: e.event_key });
      done.push(e.id);
    }
    recipients = rows.length;
    // Najpierw log, potem znacznik „przetworzone”: po awarii w środku zdarzenie wróci,
    // a ponowny zapis tych samych (user_id, event_key) baza pominie.
    if (rows.length > 0) await store.insertLog(rows);
  }
  if (done.length > 0) await store.markEventsProcessed(done);
  return { ready: ready.length, waiting, dropped, recipients };
}

// ---------------------------------------------------------------------------
// Faza 2: wysyłka
// ---------------------------------------------------------------------------

function isExpired(d: PendingDelivery, now: Date, cfg: NotifyConfig): boolean {
  if (d.event.expires_at && Date.parse(d.event.expires_at) <= now.getTime()) return true;
  return now.getTime() - Date.parse(d.created_at) > cfg.maxPendingAgeMs;
}

/** Czy wolno teraz wysłać użytkownikowi kolejny push (limit dzienny i odstęp). */
export function canPushNow(sentAt: readonly string[], now: Date, cfg: NotifyConfig): boolean {
  const dayAgo = now.getTime() - 24 * 60 * 60 * 1000;
  const recent = sentAt.map((s) => Date.parse(s)).filter((t) => t > dayAgo);
  if (recent.length >= cfg.maxPushesPer24h) return false;
  const last = Math.max(-Infinity, ...recent);
  return now.getTime() - last >= cfg.minPushIntervalMs;
}

interface OutgoingMessage {
  user_id: string;
  push_id: number;
  token: string;
  message: ExpoPushMessage;
}

export async function deliverPending(
  store: NotifyStore,
  expo: PushSender,
  now: Date,
  cfg: NotifyConfig,
): Promise<Record<string, number>> {
  const stats = { expired: 0, waiting_batch: 0, rate_limited: 0, no_token: 0, pushes: 0, messages: 0, failed: 0, retry: 0, tokens_removed: 0 };
  const rows = await store.getPendingDeliveries(cfg.maxDeliveryRows);

  const expired = rows.filter((d) => isExpired(d, now, cfg));
  if (expired.length > 0) await store.setLogStatus(expired.map((d) => d.log_id), 'expired');
  stats.expired = expired.length;

  const byUser = new Map<string, PendingDelivery[]>();
  for (const d of rows) {
    if (isExpired(d, now, cfg)) continue;
    const list = byUser.get(d.user_id);
    if (list) list.push(d);
    else byUser.set(d.user_id, [d]);
  }

  // Okno zbierania: czekamy, aż najstarszy wpis odczeka batchWindowMs – kolejne zdarzenia dołączą do tego samego pusha.
  const due = [...byUser.entries()].filter(([, items]) => {
    const oldest = Math.min(...items.map((d) => Date.parse(d.created_at)));
    return now.getTime() - oldest >= cfg.batchWindowMs;
  });
  stats.waiting_batch = byUser.size - due.length;
  if (due.length === 0) return stats;

  const dueUsers = due.map(([u]) => u);
  const recent = await store.getRecentPushes(dueUsers, new Date(now.getTime() - 24 * 60 * 60 * 1000));
  const sentByUser = new Map<string, string[]>();
  for (const p of recent) sentByUser.set(p.user_id, [...(sentByUser.get(p.user_id) ?? []), p.sent_at]);

  const allowed = due.filter(([u]) => canPushNow(sentByUser.get(u) ?? [], now, cfg)).slice(0, cfg.maxUsersPerRun);
  stats.rate_limited = due.length - allowed.length;
  if (allowed.length === 0) return stats;

  const tokens = await store.getTokens(allowed.map(([u]) => u));
  const tokensByUser = new Map<string, string[]>();
  for (const t of tokens) tokensByUser.set(t.user_id, [...(tokensByUser.get(t.user_id) ?? []), t.token]);

  const noToken = allowed.filter(([u]) => !tokensByUser.has(u));
  if (noToken.length > 0) {
    await store.setLogStatus(noToken.flatMap(([, items]) => items.map((d) => d.log_id)), 'no_token');
  }
  stats.no_token = noToken.length;

  const sendable = allowed.filter(([u]) => tokensByUser.has(u));
  if (sendable.length === 0) return stats;

  const topicNames = await store.getTopicNames();
  const today = warsawParts(now).date;
  const plans: PushPlan[] = sendable.map(([user_id, items]) => ({
    user_id,
    ...buildPushContent(items, topicNames, today),
    event_count: items.length,
    log_ids: items.map((d) => d.log_id),
  }));
  const pushIds = await store.recordPushes(plans);

  const outgoing: OutgoingMessage[] = plans.flatMap((plan, i) =>
    (tokensByUser.get(plan.user_id) ?? []).map((token) => ({
      user_id: plan.user_id,
      push_id: pushIds[i]!,
      token,
      message: {
        to: token,
        title: plan.title,
        body: plan.body,
        data: plan.data,
        sound: 'default' as const,
        priority: 'default' as const,
        ttl: cfg.ttlSeconds,
      },
    })),
  );

  const okUsers = new Set<string>();
  const requestFailedUsers = new Set<string>();
  const tickets: { ticket_id: string; push_id: number; token: string }[] = [];
  const deadTokens = new Set<string>();

  for (const part of chunk(outgoing, MAX_MESSAGES_PER_REQUEST)) {
    let result: ExpoPushTicket[];
    try {
      result = await expo.send(part.map((m) => m.message));
    } catch {
      // Całe żądanie odrzucone (sieć, 5xx, TOO_MANY_REQUESTS) – spróbujemy w następnym przebiegu.
      for (const m of part) requestFailedUsers.add(m.user_id);
      continue;
    }
    result.forEach((ticket, i) => {
      const m = part[i]!;
      if (ticket.status === 'ok') {
        okUsers.add(m.user_id);
        tickets.push({ ticket_id: ticket.id, push_id: m.push_id, token: m.token });
      } else if (isDeviceNotRegistered(ticket)) {
        deadTokens.add(m.token);
      }
    });
  }
  stats.messages = outgoing.length;

  const retry: number[] = [];
  const failed: number[] = [];
  plans.forEach((plan, i) => {
    if (okUsers.has(plan.user_id)) stats.pushes++;
    else if (requestFailedUsers.has(plan.user_id)) retry.push(pushIds[i]!);
    // Wszystkie tickety z błędem (np. DeviceNotRegistered, MessageTooBig) – ponowienie nic nie da.
    else failed.push(pushIds[i]!);
  });
  if (retry.length > 0) await store.releasePushes(retry, 'pending');
  if (failed.length > 0) await store.releasePushes(failed, 'failed');
  stats.retry = retry.length;
  stats.failed = failed.length;

  if (tickets.length > 0) await store.saveTickets(tickets);
  if (deadTokens.size > 0) await store.deleteTokens([...deadTokens]);
  stats.tokens_removed = deadTokens.size;
  return stats;
}

// ---------------------------------------------------------------------------
// Faza 3: potwierdzenia Expo
// ---------------------------------------------------------------------------

export async function checkReceipts(
  store: NotifyStore,
  expo: PushSender,
  now: Date,
  cfg: NotifyConfig,
): Promise<Record<string, number>> {
  const stats = { checked: 0, receipt_errors: 0, missing: 0, tokens_removed: 0 };
  const tickets = await store.getTicketsToCheck(new Date(now.getTime() - cfg.receiptDelayMs), MAX_RECEIPT_IDS_PER_REQUEST);
  if (tickets.length > 0) {
    const receipts = await expo.getReceipts(tickets.map((t) => t.ticket_id));
    const updates: TicketCheck[] = [];
    const deadTokens = new Set<string>();
    for (const t of tickets) {
      const r = receipts[t.ticket_id];
      if (r) {
        updates.push({ ...t, status: r.status, error: errorCode(r) });
        if (r.status === 'error') stats.receipt_errors++;
        if (isDeviceNotRegistered(r)) deadTokens.add(t.token);
      } else if (now.getTime() - Date.parse(t.created_at) > cfg.receiptMaxAgeMs) {
        // Expo kasuje potwierdzenia po 24 h – dalej nie ma na co czekać.
        updates.push({ ...t, status: 'missing', error: null });
        stats.missing++;
      }
    }
    if (updates.length > 0) await store.markTickets(updates);
    if (deadTokens.size > 0) await store.deleteTokens([...deadTokens]);
    stats.checked = updates.length;
    stats.tokens_removed = deadTokens.size;
  }
  await store.pruneTickets(new Date(now.getTime() - cfg.ticketRetentionMs));
  return stats;
}

// ---------------------------------------------------------------------------
// Całość
// ---------------------------------------------------------------------------

export async function runNotify(deps: NotifyDeps): Promise<NotifyResult> {
  const cfg: NotifyConfig = { ...DEFAULT_NOTIFY_CONFIG, ...deps.config };
  const now = (deps.now ?? (() => new Date()))();
  const { date, hour } = warsawParts(now);
  const stats: Record<string, number> = {};
  const errors: string[] = [];

  const phase = async (name: string, fn: () => Promise<Record<string, number> | void>) => {
    try {
      const s = await fn();
      if (s) for (const [k, v] of Object.entries(s)) stats[`${name}.${k}`] = v;
    } catch (e) {
      errors.push(`${name}: ${errorMessage(e)}`);
    }
  };

  // „Jutro wchodzi w życie” – po południu, żeby push przyszedł dzień wcześniej, ale nie w nocy.
  if (hour >= cfg.entryNoticeHour && !isQuietHour(hour, cfg.quietStartHour, cfg.quietEndHour)) {
    await phase('entry', async () => ({ enqueued: await deps.store.enqueueEntryEvents(addDays(date, 1)) }));
  }
  await phase('events', () => fanOutEvents(deps.store, now, cfg));
  if (isQuietHour(hour, cfg.quietStartHour, cfg.quietEndHour)) {
    stats['deliver.quiet_hours'] = 1;
  } else {
    await phase('deliver', () => deliverPending(deps.store, deps.expo, now, cfg));
  }
  await phase('receipts', () => checkReceipts(deps.store, deps.expo, now, cfg));

  const result: NotifyResult = { status: errors.length === 0 ? 'ok' : 'partial', stats, errors };
  deps.log?.(`notify: ${result.status} ${JSON.stringify(stats)}${errors.length ? ` ${JSON.stringify(errors)}` : ''}`);
  return result;
}
