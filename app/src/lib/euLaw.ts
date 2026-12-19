// Prawo UE w „Prawie”: typy aktów, etykiety źródeł i orzeczeń TSUE. Bez React Native – testowane w Vitest.
// Brzmienie zastrzeżenia EU_TEXT_NOTE – dosłownie z docs/teksty-zastrzezen.md (pilnuje tego aboutTexts.test.ts).

import { formatDatePl } from './dates';
import { euNumber, parseEuEli } from './eli';

/** law_acts.type aktów UE (supabase/functions/_shared/eu/catalog.ts). */
export const EU_LAW_TYPES: readonly string[] = [
  'Rozporządzenie UE',
  'Dyrektywa UE',
  'Rozporządzenie wykonawcze UE',
  'Rozporządzenie delegowane UE',
  'Dyrektywa wykonawcza UE',
  'Dyrektywa delegowana UE',
];

export const EU_TEXT_NOTE =
  'Tekst z serwisu Urzędu Publikacji Unii Europejskiej (EUR-Lex, © Unia Europejska). Wersja skonsolidowana uwzględnia ' +
  'późniejsze zmiany, ale służy tylko do celów dokumentacyjnych – autentyczny jest tekst ogłoszony w Dzienniku ' +
  'Urzędowym Unii Europejskiej. Tabele, wzory i grafiki mogą wyglądać inaczej niż w oryginale.';

/** „wersja skonsolidowana z 31 grudnia 2024 r. (EUR-Lex)” / „tekst z Dziennika Urzędowego UE (EUR-Lex)”. */
export function euTextSourceLabel(source: { source_kind: 'tj' | 'act'; source_eli: string }): string {
  const date = parseEuEli(source.source_eli)?.consolidated;
  return source.source_kind === 'tj' && date
    ? `wersja skonsolidowana z ${formatDatePl(date)} r. (EUR-Lex)`
    : 'tekst ogłoszony w Dzienniku Urzędowym UE (EUR-Lex)';
}

/**
 * Numer, po którym funkcja law-case-law szuka aktu UE w treści orzeczeń polskich sądów: „(WE) nr 561/2006” → 561/2006,
 * „96/71/WE” → 96/71/WE (jak euCitation w backendzie).
 */
export function euCitation(act: { eli: string; display_address: string | null }): string | null {
  const eu = parseEuEli(act.eli);
  if (!eu) return null;
  return /\d+\/\d+(?:\/\p{L}+)?/u.exec(act.display_address ?? '')?.[0] ?? euNumber(eu);
}

/**
 * Początek tytułu aktu UE bez przedmiotu (przedmiot jest już nagłówkiem, a tytuły UE bywają bardzo długie):
 * „Rozporządzenie (WE) nr 561/2006 Parlamentu Europejskiego i Rady z dnia 15 marca 2006 r.”
 */
export function euTitleHead(title: string, subject: string): string {
  const head = title.endsWith(subject) ? title.slice(0, title.length - subject.length).trim() : '';
  return head || title;
}

/** Numer CELEX orzeczenia → sygnatura: '62023CJ0164' → 'C-164/23', '62015TJ0122' → 'T-122/15'. */
export function cjeuCaseNumber(celex: string): string | null {
  const m = /^6(\d{4})([CT])[JO](\d{4})/.exec(celex);
  return m ? `${m[2]}-${Number(m[3])}/${m[1]!.slice(2)}` : null;
}
