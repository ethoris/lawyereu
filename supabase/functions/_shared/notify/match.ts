// Gotowość zdarzeń i dopasowanie do użytkowników (tematy, obserwowane akty i projekty).

import type {
  MatchReason,
  NotifyConfig,
  PendingEvent,
  Recipient,
  SubscriptionQuery,
  Subscriptions,
} from './types.ts';

export const processKey = (term: number, number: string): string => `${term}/${number}`;

/** Statusy kolejki process-queue, po których akt/projekt ma już streszczenie (albo go nie dostanie). */
const SETTLED_CONTENT = new Set(['done', 'skipped', 'deferred']);

/**
 * ready – roześlij teraz; wait – czekaj na streszczenie i tematy od AI; drop – nie wysyłaj (nieaktualne).
 * Nowy akt czeka na kolejkę (wtedy push ma treść, a temat jest pewniejszy), ale najwyżej contentWaitMs.
 */
export function eventReadiness(e: PendingEvent, now: Date, cfg: NotifyConfig): 'ready' | 'wait' | 'drop' {
  const age = now.getTime() - Date.parse(e.created_at);
  if (age > cfg.maxEventAgeMs) return 'drop';
  if (e.expires_at && Date.parse(e.expires_at) <= now.getTime()) return 'drop';
  if (!e.source_exists) return 'drop';
  if (e.kind === 'act_entry') return 'ready';
  if (e.content_status !== null && SETTLED_CONTENT.has(e.content_status)) return 'ready';
  return age >= cfg.contentWaitMs ? 'ready' : 'wait';
}

const isActEvent = (e: Pick<PendingEvent, 'kind'>) => e.kind === 'act_published' || e.kind === 'act_entry';

/** Co trzeba doczytać z bazy, żeby dopasować te zdarzenia. */
export function subscriptionQuery(events: readonly PendingEvent[]): SubscriptionQuery {
  const topics = new Set<string>();
  const actElis = new Set<string>();
  const processes = new Map<string, { term: number; number: string }>();
  for (const e of events) {
    for (const t of e.topics) topics.add(t);
    if (e.act_eli) actElis.add(e.act_eli);
    for (const eli of e.amended_elis) actElis.add(eli);
    for (const eli of e.consolidated_elis) actElis.add(eli);
    if (e.process_term !== null && e.process_number !== null) {
      processes.set(processKey(e.process_term, e.process_number), { term: e.process_term, number: e.process_number });
    }
  }
  return { topics: [...topics].sort(), actElis: [...actElis].sort(), processes: [...processes.values()] };
}

export interface SubscriptionIndex {
  topics: Map<string, string[]>;
  acts: Map<string, string[]>;
  processes: Map<string, string[]>;
}

function push(map: Map<string, string[]>, key: string, user: string): void {
  const list = map.get(key);
  if (list) list.push(user);
  else map.set(key, [user]);
}

export function indexSubscriptions(s: Subscriptions): SubscriptionIndex {
  const idx: SubscriptionIndex = { topics: new Map(), acts: new Map(), processes: new Map() };
  for (const r of s.topics) push(idx.topics, r.topic_slug, r.user_id);
  for (const r of s.acts) push(idx.acts, r.eli, r.user_id);
  for (const r of s.processes) push(idx.processes, processKey(r.term, r.number), r.user_id);
  return idx;
}

const PRIORITY: Readonly<Record<MatchReason, number>> = {
  watched: 0,
  watched_amended: 1,
  watched_consolidated: 2,
  topic: 3,
};

/** Odbiorcy zdarzenia – każdy użytkownik raz, z najsilniejszym powodem. */
export function matchEvent(e: PendingEvent, idx: SubscriptionIndex, cfg: NotifyConfig): Recipient[] {
  const best = new Map<string, Recipient>();
  const add = (users: readonly string[] | undefined, reason: MatchReason, topic: string | null = null) => {
    for (const user_id of users ?? []) {
      const cur = best.get(user_id);
      if (!cur || PRIORITY[reason] < PRIORITY[cur.reason]) best.set(user_id, { user_id, reason, topic_slug: topic });
    }
  };

  let topicsAllowed = true;
  if (isActEvent(e)) {
    if (e.act_eli) add(idx.acts.get(e.act_eli), 'watched');
    for (const eli of e.amended_elis) add(idx.acts.get(eli), 'watched_amended');
    // Nowy tekst jednolity to informacja przy publikacji; „wchodzi w życie” go nie dotyczy (obwieszczenie).
    if (e.kind === 'act_published') {
      for (const eli of e.consolidated_elis) add(idx.acts.get(eli), 'watched_consolidated');
    }
    topicsAllowed = !(e.act_type !== null && cfg.topicExcludedActTypes.includes(e.act_type));
  } else {
    if (e.process_term !== null && e.process_number !== null) {
      add(idx.processes.get(processKey(e.process_term, e.process_number)), 'watched');
    }
    // Publikację ustawy temat dostaje jako „nowy akt” (act_published) – bez dubla z etapu projektu.
    if (e.kind === 'process_step' && e.payload.step === 'published') topicsAllowed = false;
  }

  if (topicsAllowed) {
    for (const slug of e.topics) add(idx.topics.get(slug), 'topic', slug);
  }
  return [...best.values()].sort((a, b) => a.user_id.localeCompare(b.user_id));
}
