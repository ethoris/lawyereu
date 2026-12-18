// Historia powiadomień: wiersze notification_log (aplikacja czyta tylko swoje – RLS „own rows read”).
// Tabela nie ma tytułu ani celu powiadomienia, tylko klucz zdarzenia (event_key), np.
//   'act_published:DU/2026/1245', 'act_entry:DU/2026/1245:2026-12-19',
//   'process_new:10/2557', 'process_step:10/2557:senate', 'process_closed:10/2557'
// (format z supabase/migrations/20261218110000_notifications.sql). Tytuły dociągamy z acts / processes.

import { formatDatePl } from './dates';
import { actPath, parseEli, processPath } from './eli';
import { isLegislativeStep, STEP_LABELS } from './legislative';

export const NOTIFICATION_KINDS = [
  'act_published',
  'act_entry',
  'process_new',
  'process_step',
  'process_closed',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export type NotificationReason = 'watched' | 'watched_amended' | 'watched_consolidated' | 'topic';
export type NotificationStatus = 'pending' | 'sent' | 'failed' | 'expired' | 'no_token';

export type EventTarget = { type: 'act'; eli: string } | { type: 'process'; term: number; number: string };

export interface ParsedEventKey {
  kind: NotificationKind;
  target: EventTarget;
  /** act_entry: dzień wejścia w życie (YYYY-MM-DD). */
  date: string | null;
  /** process_step: krok paska, na który przeszedł projekt. */
  step: string | null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PROCESS_RE = /^(\d+)\/([^/:]+)$/;

const isKind = (v: string): v is NotificationKind => (NOTIFICATION_KINDS as readonly string[]).includes(v);

/** Klucz zdarzenia → rodzaj i cel. Nieznany format → null (wpis pokazujemy wtedy bez linku). */
export function parseEventKey(key: string | null | undefined): ParsedEventKey | null {
  if (!key) return null;
  const sep = key.indexOf(':');
  if (sep <= 0) return null;
  const kind = key.slice(0, sep);
  const rest = key.slice(sep + 1);
  if (!isKind(kind)) return null;

  if (kind === 'act_published' || kind === 'act_entry') {
    const [eli, date, ...extra] = rest.split(':');
    if (!eli || !parseEli(eli) || extra.length > 0) return null;
    if (kind === 'act_entry') {
      if (!date || !ISO_DATE_RE.test(date)) return null;
      return { kind, target: { type: 'act', eli }, date, step: null };
    }
    if (date !== undefined) return null;
    return { kind, target: { type: 'act', eli }, date: null, step: null };
  }

  const [proc, step, ...extra] = rest.split(':');
  const m = proc ? PROCESS_RE.exec(proc) : null;
  if (!m || extra.length > 0) return null;
  const target: EventTarget = { type: 'process', term: Number(m[1]), number: m[2]! };
  if (kind === 'process_step') {
    if (!step) return null;
    return { kind, target, date: null, step };
  }
  if (step !== undefined) return null;
  return { kind, target, date: null, step: null };
}

/** Ekran aplikacji, którego dotyczy zdarzenie (ta sama ścieżka co data.url w pushu). */
export function eventPath(target: EventTarget): string {
  return target.type === 'act' ? actPath(target.eli) : processPath(target.term, target.number);
}

const KIND_TITLES: Record<NotificationKind, string> = {
  act_published: 'Nowy akt w Dzienniku Ustaw',
  act_entry: 'Wchodzi w życie',
  process_new: 'Nowy projekt ustawy',
  process_step: 'Projekt ustawy na kolejnym etapie',
  process_closed: 'Prace nad projektem zakończone',
};

/** Krótki opis zdarzenia do listy historii (neutralny, bez ocen). */
export function describeEvent(parsed: ParsedEventKey | null): string {
  if (!parsed) return 'Powiadomienie';
  if (parsed.kind === 'act_entry' && parsed.date) return `Wchodzi w życie ${formatDatePl(parsed.date)}`;
  if (parsed.kind === 'process_step' && parsed.step) {
    return isLegislativeStep(parsed.step)
      ? `Projekt ustawy na etapie: ${STEP_LABELS[parsed.step]}`
      : KIND_TITLES.process_step;
  }
  return KIND_TITLES[parsed.kind];
}

const REASON_LABELS: Record<NotificationReason, string> = {
  watched: 'Obserwujesz',
  watched_amended: 'Zmienia obserwowany akt',
  watched_consolidated: 'Tekst jednolity obserwowanego aktu',
  topic: 'Temat',
};

/** Dlaczego użytkownik dostał powiadomienie; dla tematu – z nazwą tematu, jeśli ją znamy. */
export function reasonLabel(reason: string, topicName?: string | null): string {
  if (reason === 'topic') return topicName ? `Temat: ${topicName}` : REASON_LABELS.topic;
  return REASON_LABELS[reason as NotificationReason] ?? reason;
}

const STATUS_LABELS: Record<NotificationStatus, string> = {
  sent: 'Wysłano',
  pending: 'Czeka na wysyłkę',
  failed: 'Nie udało się wysłać',
  expired: 'Nie wysłano – informacja przestała być aktualna',
  no_token: 'Nie wysłano – powiadomienia na telefonie były wyłączone',
};

export function statusLabel(status: string): string {
  return STATUS_LABELS[status as NotificationStatus] ?? status;
}

/** Cele do pobrania tytułów jednym zapytaniem na tabelę (bez powtórzeń). */
export function collectTargets(keys: readonly (ParsedEventKey | null)[]): {
  elis: string[];
  processes: { term: number; number: string }[];
} {
  const elis = new Set<string>();
  const processes = new Map<string, { term: number; number: string }>();
  for (const p of keys) {
    if (!p) continue;
    if (p.target.type === 'act') elis.add(p.target.eli);
    else processes.set(`${p.target.term}/${p.target.number}`, { term: p.target.term, number: p.target.number });
  }
  return { elis: [...elis], processes: [...processes.values()] };
}
