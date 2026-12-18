// Typy modułu powiadomień push (Etap 4). Logika: run.ts, dopasowanie: match.ts, treść: messages.ts.
//
// Przepływ (funkcja notify, pg_cron co 15 min):
// 1. zdarzenia – zapisują je triggery w bazie (nowy akt, zmiana etapu/zamknięcie projektu, nowy projekt)
//    oraz notify_enqueue_entry_events (akt wchodzi jutro w życie) → tabela notification_events;
// 2. rozesłanie (fan-out) – zdarzenie gotowe → dopasowanie do tematów/obserwowanych → notification_log
//    (unikalne user_id + event_key = deduplikacja);
// 3. wysyłka – oczekujące wpisy użytkownika → jeden push (pojedynczy albo zbiorczy), z limitem dziennym;
// 4. potwierdzenia (receipts) Expo – DeviceNotRegistered → usunięcie tokenu.

import type { ClosedKind, LegislativeStep } from '../sejm/stages.ts';

export type EventKind = 'act_published' | 'act_entry' | 'process_new' | 'process_step' | 'process_closed';

/**
 * Dlaczego użytkownik dostaje zdarzenie (od najsilniejszego powodu):
 * - watched – obserwuje ten akt/projekt,
 * - watched_amended – akt zmienia obserwowany akt (references „Akty zmienione”),
 * - watched_consolidated – akt to nowy tekst jednolity obserwowanego aktu („Tekst jednolity dla aktu”),
 * - topic – temat aktu/projektu jest wśród tematów użytkownika.
 */
export type MatchReason = 'watched' | 'watched_amended' | 'watched_consolidated' | 'topic';

/** Migawka stanu z chwili zdarzenia (kolumna payload) – stan poprzedni ginie przy upsercie. */
export interface EventPayload {
  step?: LegislativeStep;
  previous_step?: LegislativeStep;
  closed_kind?: ClosedKind;
  closed_outcome?: string | null;
  /** act_entry: dzień wejścia w życie (yyyy-mm-dd) */
  date?: string;
  /** act_entry: wchodzi tylko część przepisów (etap z staged_entry_dates) */
  staged?: boolean;
  provisions?: string | null;
}

/** Zdarzenie czekające na rozesłanie + aktualny stan aktu/projektu (widok notification_events_pending). */
export interface PendingEvent {
  id: number;
  event_key: string;
  kind: EventKind;
  act_eli: string | null;
  process_term: number | null;
  process_number: string | null;
  payload: EventPayload;
  created_at: string;
  expires_at: string | null;
  /** Czy akt/projekt nadal jest w bazie. */
  source_exists: boolean;
  title: string | null;
  act_type: string | null;
  topics: string[];
  /** acts.text_status albo processes.summary_status – czekamy na streszczenie i tematy od AI. */
  content_status: string | null;
  /** ELI aktów zmienianych przez ten akt (act_references, „Akty zmienione”). */
  amended_elis: string[];
  /** ELI aktów, których to jest tekst jednolity („Tekst jednolity dla aktu”). */
  consolidated_elis: string[];
}

export interface SubscriptionQuery {
  topics: string[];
  actElis: string[];
  processes: { term: number; number: string }[];
}

export interface Subscriptions {
  topics: { user_id: string; topic_slug: string }[];
  acts: { user_id: string; eli: string }[];
  processes: { user_id: string; term: number; number: string }[];
}

export interface Recipient {
  user_id: string;
  reason: MatchReason;
  topic_slug: string | null;
}

export interface LogInsert extends Recipient {
  event_id: number;
  event_key: string;
}

/** Zdarzenie w postaci potrzebnej do treści pusha (widok notification_deliveries_pending). */
export interface DeliveryEvent {
  event_key: string;
  kind: EventKind;
  act_eli: string | null;
  process_term: number | null;
  process_number: string | null;
  payload: EventPayload;
  expires_at: string | null;
  title: string | null;
  entry_into_force: string | null;
}

export interface PendingDelivery {
  log_id: number;
  user_id: string;
  reason: MatchReason;
  topic_slug: string | null;
  created_at: string;
  event: DeliveryEvent;
}

/** Dane w powiadomieniu – aplikacja otwiera `url` (ścieżka Expo Router). */
export interface PushData {
  [key: string]: unknown;
  url: string;
  kind: EventKind | 'digest';
  event_key?: string;
  count?: number;
}

export interface PushContent {
  title: string;
  body: string;
  data: PushData;
}

export interface PushPlan extends PushContent {
  user_id: string;
  event_count: number;
  log_ids: number[];
}

export interface TicketRow {
  ticket_id: string;
  push_id: number;
  token: string;
  created_at: string;
}

export interface TicketCheck extends TicketRow {
  status: 'ok' | 'error' | 'missing';
  error: string | null;
}

/** Dostęp do bazy – implementacja w supabase-store.ts, w testach atrapa. */
export interface NotifyStore {
  /** Wstawia zdarzenia act_entry dla aktów wchodzących w życie w dniu `date` (idempotentne). Zwraca liczbę nowych. */
  enqueueEntryEvents(date: string): Promise<number>;
  getPendingEvents(limit: number): Promise<PendingEvent[]>;
  getSubscriptions(query: SubscriptionQuery): Promise<Subscriptions>;
  /** Wpisy już istniejące (ten sam user_id + event_key) są pomijane. */
  insertLog(rows: LogInsert[]): Promise<void>;
  markEventsProcessed(ids: number[]): Promise<void>;
  getPendingDeliveries(limit: number): Promise<PendingDelivery[]>;
  setLogStatus(ids: number[], status: 'expired' | 'no_token' | 'failed'): Promise<void>;
  getRecentPushes(userIds: string[], since: Date): Promise<{ user_id: string; sent_at: string }[]>;
  getTokens(userIds: string[]): Promise<{ user_id: string; token: string }[]>;
  getTopicNames(): Promise<Record<string, string>>;
  /** Zapisuje pushe i oznacza ich wpisy jako wysłane (przed wysyłką – wolimy zgubić niż zdublować). Zwraca id w kolejności. */
  recordPushes(plans: PushPlan[]): Promise<number[]>;
  /** Cofa zapis pushy (wysyłka się nie udała): wpisy wracają do `status`, pushe są usuwane. */
  releasePushes(pushIds: number[], status: 'pending' | 'failed'): Promise<void>;
  saveTickets(rows: Omit<TicketRow, 'created_at'>[]): Promise<void>;
  deleteTokens(tokens: string[]): Promise<void>;
  getTicketsToCheck(createdBefore: Date, limit: number): Promise<TicketRow[]>;
  markTickets(rows: TicketCheck[]): Promise<void>;
  pruneTickets(checkedBefore: Date): Promise<void>;
}

export interface NotifyConfig {
  /** Ile zdarzeń rozsyłamy w jednym przebiegu. */
  eventBatch: number;
  /** Ile czekamy na streszczenie/tematy (kolejka process-queue), zanim roześlemy zdarzenie bez nich. */
  contentWaitMs: number;
  /** Zdarzenie starsze niż to (np. po awarii) – nie wysyłamy, nieaktualne. */
  maxEventAgeMs: number;
  /** Wpis oczekujący dłużej niż to – wygasa. */
  maxPendingAgeMs: number;
  /** Ile zbieramy zdarzenia użytkownika, zanim wyślemy (żeby kilka aktów z jednego dnia poszło jednym pushem). */
  batchWindowMs: number;
  minPushIntervalMs: number;
  maxPushesPer24h: number;
  /** Cisza nocna (czas polski): od tej godziny… */
  quietStartHour: number;
  /** …do tej godziny wpisy czekają. */
  quietEndHour: number;
  /** Od tej godziny (czas polski) tworzymy zdarzenia „jutro wchodzi w życie”. */
  entryNoticeHour: number;
  maxDeliveryRows: number;
  maxUsersPerRun: number;
  /** Expo zaleca sprawdzać potwierdzenia po 15 min; po 24 h je kasuje. */
  receiptDelayMs: number;
  receiptMaxAgeMs: number;
  ticketRetentionMs: number;
  /** Typy aktów pomijane przy dopasowaniu po temacie (obwieszczenia o tekstach jednolitych itp. – szum). */
  topicExcludedActTypes: string[];
  /** Ważność powiadomienia u dostawcy (FCM/APNs), sekundy. */
  ttlSeconds: number;
}

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const DEFAULT_NOTIFY_CONFIG: NotifyConfig = {
  eventBatch: 500,
  contentWaitMs: 6 * HOUR,
  maxEventAgeMs: 3 * DAY,
  maxPendingAgeMs: 3 * DAY,
  batchWindowMs: 30 * MIN,
  minPushIntervalMs: 3 * HOUR,
  maxPushesPer24h: 3,
  quietStartHour: 21,
  quietEndHour: 7,
  entryNoticeHour: 15,
  maxDeliveryRows: 5000,
  maxUsersPerRun: 500,
  receiptDelayMs: 15 * MIN,
  receiptMaxAgeMs: DAY,
  ticketRetentionMs: 7 * DAY,
  topicExcludedActTypes: ['Obwieszczenie', 'Komunikat'],
  ttlSeconds: DAY / 1000,
};
