// Treść powiadomień: po polsku, neutralnie (bez ocen), z linkiem do ekranu aplikacji (ścieżka Expo Router).
// Jedno zdarzenie → konkretny push; kilka → jeden push zbiorczy z liczbami.

import type { ClosedKind, LegislativeStep } from '../sejm/stages.ts';
import { formatDatePl } from './time.ts';
import type { DeliveryEvent, EventKind, PendingDelivery, PushContent } from './types.ts';

/** Polska odmiana liczebnika: 1 akt, 2–4 akty, 5+ aktów (12–14 aktów). */
export function plural(n: number, one: string, few: string, many: string): string {
  if (n === 1) return one;
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) return few;
  return many;
}

/** Skraca na granicy słowa i dodaje „…”. */
export function truncate(text: string, max: number): string {
  const t = text.replace(/\s+/gu, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.–-]+$/u, '')}…`;
}

/** Ścieżka ekranu w aplikacji (Expo Router). */
export function eventUrl(e: Pick<DeliveryEvent, 'act_eli' | 'process_term' | 'process_number'>): string {
  if (e.act_eli?.startsWith('EU/')) return `/prawo/${e.act_eli}`;
  if (e.act_eli) return `/act/${e.act_eli}`;
  if (e.process_term !== null && e.process_number !== null) return `/process/${e.process_term}/${e.process_number}`;
  return DIGEST_URL;
}

/** Ekran „Mój radar” (start aplikacji) – cel pusha zbiorczego. */
export const DIGEST_URL = '/';

const TITLE_MAX = 150;

const STEP_TITLES: Readonly<Record<LegislativeStep, string>> = {
  submitted: 'Projekt ustawy wpłynął do Sejmu',
  first_reading: 'Projekt ustawy: I czytanie',
  second_reading: 'Projekt ustawy: II czytanie',
  third_reading: 'Projekt ustawy: III czytanie',
  senate: 'Ustawa trafiła do Senatu',
  president: 'Ustawa trafiła do Prezydenta',
  published: 'Ustawa opublikowana w Dzienniku Ustaw',
};

const CLOSED_TITLES: Readonly<Record<ClosedKind, string>> = {
  rejected: 'Projekt ustawy odrzucony',
  withdrawn: 'Projekt ustawy wycofany',
  veto_upheld: 'Weto Prezydenta nie zostało odrzucone',
  other: 'Prace nad projektem ustawy zakończone',
};

function entryPhrase(entry: string | null, today: string): string | null {
  if (!entry) return null;
  if (entry > today) return `Wchodzi w życie ${formatDatePl(entry)}`;
  if (entry === today) return 'Wchodzi w życie dzisiaj.';
  return `Obowiązuje od ${formatDatePl(entry)}`;
}

function topicName(slug: string | null, names: Readonly<Record<string, string>>): string | null {
  return slug ? (names[slug] ?? null) : null;
}

function withTopic(base: string, topic: string | null): string {
  return topic ? `${base} · ${topic}` : base;
}

function singleContent(d: PendingDelivery, names: Readonly<Record<string, string>>, today: string): PushContent {
  const e = d.event;
  const title = truncate(e.title ?? '', TITLE_MAX);
  const topic = d.reason === 'topic' ? topicName(d.topic_slug, names) : null;
  const data = { url: eventUrl(e), kind: e.kind, event_key: e.event_key };

  switch (e.kind) {
    case 'act_published': {
      const head =
        d.reason === 'watched_amended'
          ? 'Zmiana w obserwowanym akcie'
          : d.reason === 'watched_consolidated'
            ? 'Nowy tekst jednolity obserwowanego aktu'
            : withTopic('Nowy akt w Dzienniku Ustaw', topic);
      const entry = entryPhrase(e.entry_into_force, today);
      return { title: head, body: entry ? `${title}\n${entry}` : title, data };
    }
    case 'act_entry': {
      const head =
        d.reason === 'watched_amended'
          ? 'Jutro wchodzą w życie zmiany w obserwowanym akcie'
          : e.payload.staged
            ? 'Jutro wchodzi w życie część przepisów'
            : 'Jutro wchodzi w życie';
      const provisions = e.payload.staged && e.payload.provisions ? `\nDotyczy: ${truncate(e.payload.provisions, 80)}` : '';
      return { title: head, body: `${title}${provisions}`, data };
    }
    case 'eu_published': {
      const entry = entryPhrase(e.entry_into_force, today);
      return { title: withTopic('Nowy akt prawa UE', topic), body: entry ? `${title}\n${entry}` : title, data };
    }
    case 'eu_consolidated': {
      const date = e.payload.date ? `\nWersja skonsolidowana z ${formatDatePl(e.payload.date)}` : '';
      return { title: 'Zmieniony tekst obserwowanego aktu UE', body: `${title}${date}`, data };
    }
    case 'eu_case':
      return {
        title: `Nowe orzeczenie TSUE${e.payload.case_number ? ` (${e.payload.case_number})` : ''}`,
        body: `${e.payload.heading ? `${truncate(e.payload.heading, 90)}\n` : ''}Dotyczy: ${title}`,
        data,
      };
    case 'process_new':
      return { title: withTopic('Nowy projekt ustawy', topic), body: title, data };
    case 'process_step':
      return { title: STEP_TITLES[e.payload.step ?? 'submitted'], body: title, data };
    case 'process_closed':
      return { title: CLOSED_TITLES[e.payload.closed_kind ?? 'other'], body: title, data };
  }
}

const DIGEST_ORDER: readonly EventKind[] = [
  'act_published', 'act_entry', 'eu_published', 'eu_consolidated', 'eu_case', 'process_new', 'process_step', 'process_closed',
];

function digestPart(kind: EventKind, n: number): string {
  switch (kind) {
    case 'act_published':
      return `${n} ${plural(n, 'nowy akt', 'nowe akty', 'nowych aktów')}`;
    case 'act_entry':
      return `${n} ${plural(n, 'akt wchodzi', 'akty wchodzą', 'aktów wchodzi')} jutro w życie`;
    case 'eu_published':
      return `${n} ${plural(n, 'nowy akt prawa UE', 'nowe akty prawa UE', 'nowych aktów prawa UE')}`;
    case 'eu_consolidated':
      return `${n} ${plural(n, 'zmieniony tekst aktu UE', 'zmienione teksty aktów UE', 'zmienionych tekstów aktów UE')}`;
    case 'eu_case':
      return `${n} ${plural(n, 'nowe orzeczenie TSUE', 'nowe orzeczenia TSUE', 'nowych orzeczeń TSUE')}`;
    case 'process_new':
      return `${n} ${plural(n, 'nowy projekt ustawy', 'nowe projekty ustaw', 'nowych projektów ustaw')}`;
    case 'process_step':
      return `${n} ${plural(n, 'projekt ustawy', 'projekty ustaw', 'projektów ustaw')} na kolejnym etapie`;
    case 'process_closed':
      return `zakończone prace nad ${n} ${plural(n, 'projektem', 'projektami', 'projektami')}`;
  }
}

function digestContent(items: readonly PendingDelivery[], names: Readonly<Record<string, string>>): PushContent {
  const n = items.length;
  const counts = new Map<EventKind, number>();
  for (const d of items) counts.set(d.event.kind, (counts.get(d.event.kind) ?? 0) + 1);
  const parts = DIGEST_ORDER.filter((k) => counts.has(k)).map((k) => digestPart(k, counts.get(k)!));

  const topicNames = [
    ...new Set(items.filter((d) => d.reason === 'topic').map((d) => topicName(d.topic_slug, names)).filter((t) => t !== null)),
  ];
  const watched = items.some((d) => d.reason !== 'topic');
  const extra: string[] = [];
  if (topicNames.length > 0 && topicNames.length <= 3) extra.push(`Tematy: ${topicNames.join(', ')}.`);
  if (watched) extra.push('W tym obserwowane przez Ciebie akty lub projekty.');

  return {
    title: `${n} ${plural(n, 'nowa informacja', 'nowe informacje', 'nowych informacji')} w Twoim radarze`,
    body: [`${parts.join(', ')}.`, ...extra].join(' '),
    data: { url: DIGEST_URL, kind: 'digest', count: n },
  };
}

/** Jeden push dla wszystkich oczekujących zdarzeń użytkownika. */
export function buildPushContent(
  items: readonly PendingDelivery[],
  topicNames: Readonly<Record<string, string>>,
  today: string,
): PushContent {
  if (items.length === 0) throw new Error('buildPushContent: brak zdarzeń');
  if (items.length === 1) return singleContent(items[0]!, topicNames, today);
  return digestContent(items, topicNames);
}
