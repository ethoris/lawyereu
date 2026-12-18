// Pomocnicze funkcje TYLKO dla testów (Vitest/Node) – nie importować w kodzie produkcyjnym.
// FakeNotifyStore odwzorowuje semantykę migracji 20261218110000_notifications.sql w pamięci:
// unikalne (user_id, event_key) w logu, widoki *_pending, notify_record_pushes / notify_release_pushes.

import { readFileSync } from 'node:fs';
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

const ROOT = new URL('../../../../', import.meta.url);

/** Tytuły z prawdziwych próbek API (data/samples). */
export function sampleTitle(path: string): string {
  return (JSON.parse(readFileSync(new URL(`data/samples/${path}`, ROOT), 'utf8')) as { title: string }).title;
}

export const TOPIC_NAMES: Record<string, string> = {
  praca: 'Praca',
  podatki: 'Podatki',
  kierowcy: 'Kierowcy i drogi',
  zdrowie: 'Zdrowie',
  firma: 'Firma i działalność gospodarcza',
};

let nextEventId = 1;

export function pendingEvent(over: Partial<PendingEvent> & Pick<PendingEvent, 'kind'>): PendingEvent {
  const id = over.id ?? nextEventId++;
  const isAct = over.kind === 'act_published' || over.kind === 'act_entry';
  return {
    id,
    event_key: over.event_key ?? `${over.kind}:${id}`,
    act_eli: isAct ? `DU/2026/${id}` : null,
    process_term: isAct ? null : 10,
    process_number: isAct ? null : String(id),
    payload: {},
    created_at: '2026-12-18T07:00:00Z',
    expires_at: null,
    source_exists: true,
    title: `Tytuł ${id}`,
    act_type: isAct ? 'Ustawa' : null,
    topics: [],
    content_status: 'done',
    amended_elis: [],
    consolidated_elis: [],
    ...over,
  };
}

interface LogRow extends LogInsert {
  id: number;
  status: 'pending' | 'sent' | 'failed' | 'expired' | 'no_token';
  push_id: number | null;
  created_at: string;
}

interface PushRow extends PushPlan {
  id: number;
  sent_at: string;
}

interface TicketState extends TicketRow {
  checked_at: string | null;
  status: TicketCheck['status'] | null;
  error: string | null;
}

export class FakeNotifyStore implements NotifyStore {
  events: (PendingEvent & { processed: boolean; entry_into_force?: string | null })[] = [];
  subs: Subscriptions = { topics: [], acts: [], processes: [] };
  log: LogRow[] = [];
  pushes: PushRow[] = [];
  tokens: { user_id: string; token: string }[] = [];
  tickets: TicketState[] = [];
  entryRequests: string[] = [];
  /** Zdarzenia act_entry, które „wstawi” notify_enqueue_entry_events (klucz: data). */
  entryEventsByDate = new Map<string, PendingEvent[]>();
  private seq = 1;

  constructor(private readonly clock: () => Date) {}

  addEvent(e: PendingEvent, entryIntoForce: string | null = null): void {
    this.events.push({ ...e, processed: false, entry_into_force: entryIntoForce });
  }

  async enqueueEntryEvents(date: string): Promise<number> {
    this.entryRequests.push(date);
    let added = 0;
    for (const e of this.entryEventsByDate.get(date) ?? []) {
      if (this.events.some((x) => x.event_key === e.event_key)) continue;
      this.addEvent(e);
      added++;
    }
    return added;
  }

  async getPendingEvents(limit: number): Promise<PendingEvent[]> {
    return this.events.filter((e) => !e.processed).slice(0, limit);
  }

  lastQuery: SubscriptionQuery | null = null;
  async getSubscriptions(q: SubscriptionQuery): Promise<Subscriptions> {
    this.lastQuery = q;
    const procs = new Set(q.processes.map((p) => `${p.term}/${p.number}`));
    return {
      topics: this.subs.topics.filter((s) => q.topics.includes(s.topic_slug)),
      acts: this.subs.acts.filter((s) => q.actElis.includes(s.eli)),
      processes: this.subs.processes.filter((s) => procs.has(`${s.term}/${s.number}`)),
    };
  }

  async insertLog(rows: LogInsert[]): Promise<void> {
    for (const r of rows) {
      if (this.log.some((l) => l.user_id === r.user_id && l.event_key === r.event_key)) continue;
      this.log.push({ ...r, id: this.seq++, status: 'pending', push_id: null, created_at: this.clock().toISOString() });
    }
  }

  async markEventsProcessed(ids: number[]): Promise<void> {
    for (const e of this.events) if (ids.includes(e.id)) e.processed = true;
  }

  async getPendingDeliveries(limit: number): Promise<PendingDelivery[]> {
    return this.log
      .filter((l) => l.status === 'pending')
      .slice(0, limit)
      .map((l) => {
        const e = this.events.find((x) => x.id === l.event_id)!;
        const event: DeliveryEvent = {
          event_key: e.event_key,
          kind: e.kind,
          act_eli: e.act_eli,
          process_term: e.process_term,
          process_number: e.process_number,
          payload: e.payload,
          expires_at: e.expires_at,
          title: e.title,
          entry_into_force: e.entry_into_force ?? null,
        };
        return { log_id: l.id, user_id: l.user_id, reason: l.reason, topic_slug: l.topic_slug, created_at: l.created_at, event };
      });
  }

  async setLogStatus(ids: number[], status: 'expired' | 'no_token' | 'failed'): Promise<void> {
    for (const l of this.log) if (ids.includes(l.id) && l.status === 'pending') l.status = status;
  }

  async getRecentPushes(userIds: string[], since: Date) {
    return this.pushes
      .filter((p) => userIds.includes(p.user_id) && Date.parse(p.sent_at) >= since.getTime())
      .map((p) => ({ user_id: p.user_id, sent_at: p.sent_at }));
  }

  async getTokens(userIds: string[]) {
    return this.tokens.filter((t) => userIds.includes(t.user_id));
  }

  async getTopicNames() {
    return TOPIC_NAMES;
  }

  async recordPushes(plans: PushPlan[]): Promise<number[]> {
    return plans.map((plan) => {
      const id = this.seq++;
      this.pushes.push({ ...plan, id, sent_at: this.clock().toISOString() });
      for (const l of this.log) {
        if (plan.log_ids.includes(l.id) && l.status === 'pending') {
          l.status = 'sent';
          l.push_id = id;
        }
      }
      return id;
    });
  }

  async releasePushes(pushIds: number[], status: 'pending' | 'failed'): Promise<void> {
    for (const l of this.log) {
      if (l.push_id !== null && pushIds.includes(l.push_id)) {
        l.status = status;
        l.push_id = null;
      }
    }
    this.pushes = this.pushes.filter((p) => !pushIds.includes(p.id));
  }

  async saveTickets(rows: Omit<TicketRow, 'created_at'>[]): Promise<void> {
    for (const r of rows) {
      this.tickets.push({ ...r, created_at: this.clock().toISOString(), checked_at: null, status: null, error: null });
    }
  }

  async deleteTokens(tokens: string[]): Promise<void> {
    this.tokens = this.tokens.filter((t) => !tokens.includes(t.token));
  }

  async getTicketsToCheck(createdBefore: Date, limit: number): Promise<TicketRow[]> {
    return this.tickets
      .filter((t) => t.checked_at === null && Date.parse(t.created_at) <= createdBefore.getTime())
      .slice(0, limit)
      .map(({ ticket_id, push_id, token, created_at }) => ({ ticket_id, push_id, token, created_at }));
  }

  async markTickets(rows: TicketCheck[]): Promise<void> {
    for (const r of rows) {
      const t = this.tickets.find((x) => x.ticket_id === r.ticket_id)!;
      Object.assign(t, { status: r.status, error: r.error, checked_at: this.clock().toISOString() });
    }
  }

  prunedBefore: Date | null = null;
  async pruneTickets(checkedBefore: Date): Promise<void> {
    this.prunedBefore = checkedBefore;
    this.tickets = this.tickets.filter((t) => t.checked_at === null || Date.parse(t.checked_at) >= checkedBefore.getTime());
  }
}
