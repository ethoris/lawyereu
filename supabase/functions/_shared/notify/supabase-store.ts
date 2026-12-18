// NotifyStore na Supabase (klient z kluczem secret – omija RLS).
// PostgREST zwraca maks. 1000 wierszy (api.max_rows) – listy czytamy stronami; filtry `in` dzielimy na kawałki
// (długość URL).

import type { SupabaseClient } from '@supabase/supabase-js';
import { chunk } from './expo.ts';
import type {
  DeliveryEvent,
  LogInsert,
  NotifyStore,
  PendingDelivery,
  PendingEvent,
  PushPlan,
  SubscriptionQuery,
  Subscriptions,
  TicketCheck,
  TicketRow,
} from './types.ts';

type Res<T> = { data: T | null; error: { message: string } | null };

function check<T>(what: string, res: Res<T>): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data as T;
}

const PAGE = 1000;
const IN_CHUNK = 100;

/** Czyta wszystkie strony zapytania (do `max` wierszy). Zapytanie musi mieć stabilne sortowanie. */
async function readPages<T>(
  what: string,
  query: (from: number, to: number) => PromiseLike<Res<T[]>>,
  max = Number.POSITIVE_INFINITY,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; out.length < max; from += PAGE) {
    const to = Math.min(from + PAGE, max) - 1;
    const rows = check(what, await query(from, to)) ?? [];
    out.push(...rows);
    if (rows.length < to - from + 1) break;
  }
  return out;
}

export class SupabaseNotifyStore implements NotifyStore {
  constructor(private readonly db: SupabaseClient) {}

  async enqueueEntryEvents(date: string): Promise<number> {
    return check('notify_enqueue_entry_events', await this.db.rpc('notify_enqueue_entry_events', { target: date })) as number;
  }

  async getPendingEvents(limit: number): Promise<PendingEvent[]> {
    return readPages(
      'notification_events_pending',
      (from, to) =>
        this.db.from('notification_events_pending').select('*').order('created_at').order('id').range(from, to),
      limit,
    ) as Promise<PendingEvent[]>;
  }

  async getSubscriptions(q: SubscriptionQuery): Promise<Subscriptions> {
    const result: Subscriptions = { topics: [], acts: [], processes: [] };
    for (const part of chunk(q.topics, IN_CHUNK)) {
      result.topics.push(
        ...(await readPages('user_topics', (from, to) =>
          this.db
            .from('user_topics')
            .select('user_id, topic_slug')
            .in('topic_slug', part)
            .order('user_id')
            .order('topic_slug')
            .range(from, to),
        )),
      );
    }
    for (const part of chunk(q.actElis, IN_CHUNK)) {
      result.acts.push(
        ...(await readPages('user_watched_acts', (from, to) =>
          this.db.from('user_watched_acts').select('user_id, eli').in('eli', part).order('user_id').order('eli').range(from, to),
        )),
      );
    }
    // Para (term, number) – filtrujemy po numerze, kadencję sprawdzamy tutaj.
    const wanted = new Set(q.processes.map((p) => `${p.term}/${p.number}`));
    for (const part of chunk([...new Set(q.processes.map((p) => p.number))], IN_CHUNK)) {
      const rows = (await readPages('user_watched_processes', (from, to) =>
        this.db
          .from('user_watched_processes')
          .select('user_id, term, number')
          .in('number', part)
          .order('user_id')
          .order('term')
          .order('number')
          .range(from, to),
      )) as Subscriptions['processes'];
      result.processes.push(...rows.filter((r) => wanted.has(`${r.term}/${r.number}`)));
    }
    return result;
  }

  async insertLog(rows: LogInsert[]): Promise<void> {
    for (const part of chunk(rows, 500)) {
      check(
        'notification_log',
        await this.db.from('notification_log').upsert(part, { onConflict: 'user_id,event_key', ignoreDuplicates: true }),
      );
    }
  }

  async markEventsProcessed(ids: number[]): Promise<void> {
    const at = new Date().toISOString();
    for (const part of chunk(ids, 200)) {
      check('notification_events', await this.db.from('notification_events').update({ processed_at: at }).in('id', part));
    }
  }

  async getPendingDeliveries(limit: number): Promise<PendingDelivery[]> {
    type Row = Omit<PendingDelivery, 'event'> & DeliveryEvent;
    const rows = (await readPages(
      'notification_deliveries_pending',
      (from, to) =>
        this.db.from('notification_deliveries_pending').select('*').order('created_at').order('log_id').range(from, to),
      limit,
    )) as Row[];
    return rows.map((r) => ({
      log_id: r.log_id,
      user_id: r.user_id,
      reason: r.reason,
      topic_slug: r.topic_slug,
      created_at: r.created_at,
      event: {
        event_key: r.event_key,
        kind: r.kind,
        act_eli: r.act_eli,
        process_term: r.process_term,
        process_number: r.process_number,
        payload: r.payload ?? {},
        expires_at: r.expires_at,
        title: r.title,
        entry_into_force: r.entry_into_force,
      },
    }));
  }

  async setLogStatus(ids: number[], status: 'expired' | 'no_token' | 'failed'): Promise<void> {
    const at = new Date().toISOString();
    for (const part of chunk(ids, 200)) {
      check(
        'notification_log',
        await this.db.from('notification_log').update({ status, updated_at: at }).in('id', part).eq('status', 'pending'),
      );
    }
  }

  async getRecentPushes(userIds: string[], since: Date): Promise<{ user_id: string; sent_at: string }[]> {
    const out: { user_id: string; sent_at: string }[] = [];
    for (const part of chunk(userIds, IN_CHUNK)) {
      out.push(
        ...(await readPages('notification_pushes', (from, to) =>
          this.db
            .from('notification_pushes')
            .select('user_id, sent_at')
            .in('user_id', part)
            .gte('sent_at', since.toISOString())
            .order('id')
            .range(from, to),
        )),
      );
    }
    return out;
  }

  async getTokens(userIds: string[]): Promise<{ user_id: string; token: string }[]> {
    const out: { user_id: string; token: string }[] = [];
    for (const part of chunk(userIds, IN_CHUNK)) {
      out.push(
        ...(await readPages('push_tokens', (from, to) =>
          this.db.from('push_tokens').select('user_id, token').in('user_id', part).order('user_id').order('token').range(from, to),
        )),
      );
    }
    return out;
  }

  async getTopicNames(): Promise<Record<string, string>> {
    const rows = check('topics', await this.db.from('topics').select('slug, name')) as { slug: string; name: string }[];
    return Object.fromEntries(rows.map((r) => [r.slug, r.name]));
  }

  async recordPushes(plans: PushPlan[]): Promise<number[]> {
    const ids: number[] = [];
    for (const part of chunk(plans, 200)) {
      const pushes = part.map(({ user_id, title, body, data, event_count, log_ids }) => ({
        user_id,
        title,
        body,
        data,
        event_count,
        log_ids,
      }));
      const res = check('notify_record_pushes', await this.db.rpc('notify_record_pushes', { pushes })) as number[];
      if (!Array.isArray(res) || res.length !== part.length) throw new Error('notify_record_pushes: zła liczba id');
      ids.push(...res.map(Number));
    }
    return ids;
  }

  async releasePushes(pushIds: number[], status: 'pending' | 'failed'): Promise<void> {
    for (const part of chunk(pushIds, 500)) {
      check(
        'notify_release_pushes',
        await this.db.rpc('notify_release_pushes', { push_ids: part, new_status: status }),
      );
    }
  }

  async saveTickets(rows: Omit<TicketRow, 'created_at'>[]): Promise<void> {
    for (const part of chunk(rows, 500)) {
      check('push_tickets', await this.db.from('push_tickets').upsert(part, { onConflict: 'ticket_id', ignoreDuplicates: true }));
    }
  }

  async deleteTokens(tokens: string[]): Promise<void> {
    for (const part of chunk(tokens, IN_CHUNK)) {
      check('push_tokens', await this.db.from('push_tokens').delete().in('token', part));
    }
  }

  async getTicketsToCheck(createdBefore: Date, limit: number): Promise<TicketRow[]> {
    return check(
      'push_tickets',
      await this.db
        .from('push_tickets')
        .select('ticket_id, push_id, token, created_at')
        .is('checked_at', null)
        .lte('created_at', createdBefore.toISOString())
        .order('created_at')
        .limit(Math.min(limit, PAGE)),
    ) as TicketRow[];
  }

  async markTickets(rows: TicketCheck[]): Promise<void> {
    const at = new Date().toISOString();
    for (const part of chunk(rows, 500)) {
      check(
        'push_tickets',
        await this.db
          .from('push_tickets')
          .upsert(part.map((r) => ({ ...r, checked_at: at })), { onConflict: 'ticket_id' }),
      );
    }
  }

  async pruneTickets(checkedBefore: Date): Promise<void> {
    check('push_tickets', await this.db.from('push_tickets').delete().lt('checked_at', checkedBefore.toISOString()));
  }
}
