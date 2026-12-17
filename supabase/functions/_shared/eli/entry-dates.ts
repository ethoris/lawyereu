// Etapowe wejście w życie: pole `comments` z API ELI zawiera zdania typu
// „art. 1 pkt 3 lit. c oraz pkt 5 wchodzi w życie z dniem 1 stycznia 2027 r.”.
// Wyciągamy z nich konkretne daty, żeby „Weszło” mogło pokazać licznik także dla późniejszych etapów.

export interface StagedEntryDate {
  /** yyyy-mm-dd */
  date: string;
  /** Których przepisów dotyczy (dosłownie z komentarza), np. „art. 2, art. 7 ust. 2” */
  provisions: string;
}

const MONTHS: Readonly<Record<string, number>> = {
  stycznia: 1, lutego: 2, marca: 3, kwietnia: 4, maja: 5, czerwca: 6,
  lipca: 7, sierpnia: 8, września: 9, października: 10, listopada: 11, grudnia: 12,
};

// „<przepisy> wchodzi/wchodzą w życie z dniem <d> <miesiąc> <rrrr> r.”
const ENTRY_RE =
  /^\s*(?:\d+\)\s*)?(.+?)\s+wchodz(?:i|ą)\s+w\s+życie\s+z\s+dniem\s+(\d{1,2})\s+([a-ząćęłńóśźż]+)\s+(\d{4})\s*r\./iu;

/**
 * Zwraca rozpoznane daty (posortowane rosnąco). Zdania w innej formie (np. „po upływie 3 miesięcy”)
 * są pomijane – pełny tekst zostaje w kolumnie entry_into_force_notes.
 */
export function parseStagedEntryDates(comments: string | null | undefined): StagedEntryDate[] {
  if (!comments) return [];
  const result: StagedEntryDate[] = [];
  // Pozycje są w osobnych liniach („1) …;\n2) …”), czasem rozdzielone średnikiem w jednej linii.
  const parts = comments.split(/\n|;(?=\s*\d+\))/u);
  for (const part of parts) {
    const m = ENTRY_RE.exec(part);
    if (!m) continue;
    const [, provisions, day, monthName, year] = m;
    const month = MONTHS[monthName!.toLowerCase()];
    if (!month || !provisions) continue;
    const d = Number(day);
    if (d < 1 || d > 31) continue;
    result.push({
      date: `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      provisions: provisions.trim(),
    });
  }
  return result.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Najbliższa data wejścia w życie nie wcześniejsza niż `today` (yyyy-mm-dd):
 * główna (entry_into_force) albo któryś z etapów. null, gdy wszystko już obowiązuje lub brak dat.
 */
export function nextEntryDate(
  entryIntoForce: string | null,
  staged: readonly StagedEntryDate[],
  today: string,
): string | null {
  const candidates = [entryIntoForce, ...staged.map((s) => s.date)]
    .filter((d): d is string => d !== null && d >= today)
    .sort();
  return candidates[0] ?? null;
}
