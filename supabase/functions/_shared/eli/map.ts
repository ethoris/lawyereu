// Czyste funkcje: odpowiedź API ELI → wiersze tabel (acts, act_references) i pomocnicze wybory.

import { eliDateTimeToIso } from './time.ts';
import { parseStagedEntryDates } from './entry-dates.ts';
import type {
  ActReferenceRow,
  ActRow,
  EliAct,
  EliTextType,
  TextFileRef,
  TopicKeywords,
} from './types.ts';

export const ELI_API_ACT_URL = 'https://api.sejm.gov.pl/eli/acts/';

/**
 * Link do karty aktu w ISAP. Wzór z pola `links` (rel 'isap') w odpowiedziach API Sejmu
 * (data/samples/sejm/processes_modified.json): https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=WDU20260001686
 * `id` = pole `address` aktu ELI (W + publisher + rok + tom(3) + pozycja(4), np. WDU19740240141, WMP20260001188).
 */
export const ISAP_DOC_URL = 'https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=';

export function isapUrl(address: string | null | undefined): string | null {
  if (!address || !/^W[A-ZĄĘĆŁŃÓŚŻŹ_]{2,3}\d{11}$/.test(address)) return null;
  return ISAP_DOC_URL + address;
}

export function eliApiUrl(eli: string): string {
  return ELI_API_ACT_URL + eli;
}

const emptyToNull = (v: string | null | undefined): string | null => (v === undefined || v === '' ? null : v);

/**
 * Akt z API → wiersz `acts`. Kolumny topics/topics_source/summary_* nie są ustawiane (liczone później).
 * `fetchedAt` – gdy podany, trafia do fetched_at (przy upsercie trzeba go podać, bo default now()
 * działa tylko przy insercie).
 */
export function actToRow(detail: EliAct, fetchedAt?: Date): ActRow {
  const row: ActRow = {
    eli: detail.ELI,
    publisher: detail.publisher,
    year: detail.year,
    position: detail.pos,
    title: detail.title,
    type: emptyToNull(detail.type),
    status: emptyToNull(detail.status),
    announcement_date: emptyToNull(detail.announcementDate),
    promulgation_date: emptyToNull(detail.promulgation),
    entry_into_force: emptyToNull(detail.entryIntoForce),
    staged_entry_dates: parseStagedEntryDates(detail.comments),
    entry_into_force_notes: emptyToNull(detail.comments),
    valid_from: emptyToNull(detail.validFrom),
    display_address: emptyToNull(detail.displayAddress),
    in_force: emptyToNull(detail.inForce),
    repeal_date: emptyToNull(detail.repealDate),
    keywords: [...(detail.keywords ?? [])],
    has_html: detail.textHTML === true,
    has_pdf: detail.textPDF === true,
    source_url: eliApiUrl(detail.ELI),
    isap_url: isapUrl(detail.address),
    change_date: eliDateTimeToIso(detail.changeDate),
    raw: detail,
  };
  if (fetchedAt) row.fetched_at = fetchedAt.toISOString();
  return row;
}

/**
 * `references` → wiersze `act_references` (ref_type = klucz, np. 'Akty zmienione').
 * Deduplikacja po (to_eli, ref_type, art) – tak jak unique w tabeli (nulls not distinct);
 * przy duplikacie zostaje pierwszy wpis z datą.
 */
export function referencesToRows(detail: EliAct): ActReferenceRow[] {
  const rows = new Map<string, ActReferenceRow>();
  for (const [refType, refs] of Object.entries(detail.references ?? {})) {
    if (!refs) continue;
    for (const ref of refs) {
      if (!ref || typeof ref.id !== 'string' || ref.id === '') continue;
      const row: ActReferenceRow = {
        from_eli: detail.ELI,
        to_eli: ref.id,
        ref_type: refType,
        art: emptyToNull(ref.art),
        ref_date: emptyToNull(ref.date),
      };
      const key = `${row.to_eli}\u0000${row.ref_type}\u0000${row.art ?? ''}`;
      const existing = rows.get(key);
      if (!existing || (existing.ref_date === null && row.ref_date !== null)) rows.set(key, row);
    }
  }
  return [...rows.values()];
}

const ELI_PARTS_RE = /^[A-ZĄĘĆŁŃÓŚŻŹ_]{2,3}\/(\d{4})\/(\d+)$/;

/**
 * ELI najnowszego tekstu jednolitego z references['Inf. o tekście jednolitym'].
 * Lista z API NIE jest posortowana – sortujemy po (rok, pozycja) malejąco. Brak → null.
 */
export function latestConsolidatedText(detail: EliAct): string | null {
  const refs = detail.references?.['Inf. o tekście jednolitym'] ?? [];
  let best: { eli: string; year: number; pos: number } | null = null;
  for (const ref of refs) {
    const m = ELI_PARTS_RE.exec(ref.id);
    if (!m) continue;
    const year = Number(m[1]);
    const pos = Number(m[2]);
    if (!best || year > best.year || (year === best.year && pos > best.pos)) best = { eli: ref.id, year, pos };
  }
  return best?.eli ?? null;
}

/** Kolejność preferencji plików tekstu: U (ujednolicony) → T (ISAP) → O (oryginał). */
export const TEXT_TYPE_PREFERENCE: readonly EliTextType[] = ['U', 'T', 'O'];

/** Najlepszy plik do wyciągnięcia tekstu (PDF). H i I pomijamy. Brak → null. */
export function pickBestTextFile(detail: EliAct): TextFileRef | null {
  const texts = detail.texts ?? [];
  for (const type of TEXT_TYPE_PREFERENCE) {
    const file = texts.find((t) => t.type === type && typeof t.fileName === 'string' && t.fileName !== '');
    if (file) return { type: file.type, fileName: file.fileName };
  }
  return null;
}

/**
 * Słowa do dopasowania tematów: `keywords` + `keywordsNames`. Część isap_keywords w seed.sql
 * to nazwy własne (np. 'Inspekcja Pracy', 'Karta Nauczyciela'), które API zwraca w `keywordsNames`.
 */
export function topicKeywords(detail: EliAct): string[] {
  return [...(detail.keywords ?? []), ...(detail.keywordsNames ?? [])];
}

const normalizeKeyword = (s: string): string => s.trim().toLocaleLowerCase('pl');

/**
 * Slugi tematów, których isap_keywords zawiera którekolwiek ze słów (dopasowanie dokładne,
 * bez rozróżniania wielkości liter i białych znaków na brzegach). Kolejność jak w `topics`.
 */
export function assignTopicsByKeywords(keywords: readonly string[], topics: readonly TopicKeywords[]): string[] {
  const wanted = new Set(keywords.map(normalizeKeyword));
  const result: string[] = [];
  for (const topic of topics) {
    if (result.includes(topic.slug)) continue;
    if (topic.isap_keywords.some((k) => wanted.has(normalizeKeyword(k)))) result.push(topic.slug);
  }
  return result;
}
