// „Mój radar”: zestawienie dat wejścia w życie w najbliższych dniach.

import { addDays, type IsoDate } from './dates';
import { entriesWithin, type ActEntryFields, type EntryEvent } from './entries';

export const RADAR_UPCOMING_DAYS = 30;
export const RADAR_NEW_ACTS_DAYS = 7;
export const RADAR_CHANGED_BILLS_DAYS = 7;
/** Akty z etapowymi datami starsze niż rok rzadko mają jeszcze etap w przyszłości – nie pobieramy ich. */
export const STAGED_LOOKBACK_DAYS = 365;

export interface UpcomingItem<A> {
  act: A;
  event: EntryEvent;
}

/** Każda data wejścia w życie w oknie [today, today + days] jako osobna pozycja; rosnąco po dacie. */
export function upcomingEntries<A extends ActEntryFields & { eli: string }>(
  acts: readonly A[],
  today: IsoDate,
  days: number = RADAR_UPCOMING_DAYS,
): UpcomingItem<A>[] {
  const items: UpcomingItem<A>[] = [];
  const seen = new Set<string>();
  for (const act of acts) {
    if (seen.has(act.eli)) continue;
    seen.add(act.eli);
    for (const event of entriesWithin(act, today, days)) items.push({ act, event });
  }
  return items.sort(
    (a, b) =>
      a.event.date.localeCompare(b.event.date) ||
      (a.event.provisions === null ? 0 : 1) - (b.event.provisions === null ? 0 : 1) ||
      a.act.eli.localeCompare(b.act.eli),
  );
}

/** Początek okna „ostatnich N dni” jako znacznik czasu (dla change_date). */
export function sinceTimestamp(today: IsoDate, days: number): string {
  // Północ czasu polskiego ≈ 23:00 UTC dnia poprzedniego; dla filtra „ostatnie N dni” wystarczy UTC.
  return `${addDays(today, -days)}T00:00:00Z`;
}
