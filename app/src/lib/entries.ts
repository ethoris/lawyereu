// Daty wejścia w życie aktu: główna (entry_into_force) i etapowe (staged_entry_dates z pola comments).

import { addDays, parseIsoDate, type IsoDate } from './dates';

export interface StagedEntryDate {
  date: IsoDate;
  provisions: string;
}

export interface EntryEvent {
  date: IsoDate;
  /** Których przepisów dotyczy; null = główna data wejścia w życie (pozostałe przepisy / cały akt). */
  provisions: string | null;
}

export interface ActEntryFields {
  entry_into_force: IsoDate | null;
  staged_entry_dates: readonly StagedEntryDate[] | null;
}

/** Wszystkie daty wejścia w życie, rosnąco. Błędne daty są pomijane. */
export function entryEvents(act: ActEntryFields): EntryEvent[] {
  const events: EntryEvent[] = [];
  if (act.entry_into_force && parseIsoDate(act.entry_into_force)) {
    events.push({ date: act.entry_into_force, provisions: null });
  }
  for (const staged of act.staged_entry_dates ?? []) {
    if (staged && typeof staged.date === 'string' && parseIsoDate(staged.date)) {
      events.push({ date: staged.date, provisions: staged.provisions?.trim() || null });
    }
  }
  // Stabilnie: przy tej samej dacie główna data przed etapowymi.
  return events.sort((a, b) => a.date.localeCompare(b.date) || (a.provisions === null ? -1 : b.provisions === null ? 1 : 0));
}

/** Najbliższa data wejścia w życie nie wcześniejsza niż `today`; null, gdy wszystko już obowiązuje. */
export function nextEntryEvent(act: ActEntryFields, today: IsoDate): EntryEvent | null {
  return entryEvents(act).find((e) => e.date >= today) ?? null;
}

/** Daty wejścia w życie w przedziale [from, from + days]. */
export function entriesWithin(act: ActEntryFields, from: IsoDate, days: number): EntryEvent[] {
  const to = addDays(from, days);
  return entryEvents(act).filter((e) => e.date >= from && e.date <= to);
}
