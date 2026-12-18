// Licznik do wejścia w życie: „za 14 dni”, „jutro”, „dziś”, „obowiązuje od wczoraj”, „obowiązuje od 3 dni”.

import { daysBetween, formatDatePl, parseIsoDate, type IsoDate } from './dates';

export type EntryState = 'future' | 'today' | 'past' | 'unknown';

export interface EntryCountdown {
  state: EntryState;
  /** Liczba dni do daty (future) albo od daty (past); 0 dla today; null dla unknown. */
  days: number | null;
  /** Krótka etykieta licznika, np. „za 14 dni”. */
  label: string;
  /** Pełne zdanie do szczegółów i czytników ekranu, np. „Wchodzi w życie 1 stycznia 2027 (za 14 dni)”. */
  sentence: string;
}

/** „dzień” tylko dla 1; dla pozostałych liczb (2, 5, 22, 100…) poprawną formą jest „dni”. */
export function daysWord(n: number): string {
  return Math.abs(n) === 1 ? 'dzień' : 'dni';
}

export function entryCountdown(entryDate: IsoDate | null | undefined, today: IsoDate): EntryCountdown {
  if (!entryDate || !parseIsoDate(entryDate)) {
    return {
      state: 'unknown',
      days: null,
      label: 'brak daty',
      sentence: 'Brak daty wejścia w życie',
    };
  }
  const diff = daysBetween(today, entryDate);
  const date = formatDatePl(entryDate);
  if (diff === 0) {
    return { state: 'today', days: 0, label: 'dziś', sentence: `Wchodzi w życie dziś (${date})` };
  }
  if (diff > 0) {
    const label = diff === 1 ? 'jutro' : `za ${diff} ${daysWord(diff)}`;
    return { state: 'future', days: diff, label, sentence: `Wchodzi w życie ${date} (${label})` };
  }
  const ago = -diff;
  const label = ago === 1 ? 'obowiązuje od wczoraj' : `obowiązuje od ${ago} ${daysWord(ago)}`;
  return { state: 'past', days: ago, label, sentence: `Obowiązuje od ${date} (${ago === 1 ? 'od wczoraj' : `od ${ago} dni`})` };
}
