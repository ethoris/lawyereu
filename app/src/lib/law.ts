// „Prawo”: filtry wyszukiwarki, etykiety statusów i sądów, parametry funkcji law-case-law, wyszukiwanie w tekście
// aktu i „Przejdź do art. N”. Bez React Native – testowane w Vitest.

import type { LawAmendmentAfterTj, LawCaseLawQuery, LawKind, LawText, LawTextResult, SaosCourtType } from '../data/types';
import type { ActLine } from './actText';
import { entryCountdown } from './countdown';
import { formatDatePl, type IsoDate } from './dates';
import { eliDisplay, isEuEli } from './eli';
import { EU_LAW_TYPES, euTextSourceLabel } from './euLaw';
import { fromSuperscript, toSuperscript, SUP_CHARS } from './provisions';

/** Konstytucja RP – osobna pozycja na górze zakładki „Prawo”. */
export const CONSTITUTION_ELI = 'DU/1997/483';

/** Ścieżka ekranu aktu w „Prawie”. */
export function lawActPath(eli: string): `/prawo/${string}` {
  return `/prawo/${eli}`;
}

// ---------------------------------------------------------------------------
// Filtry wyszukiwarki
// ---------------------------------------------------------------------------

export interface LawTypeFilter {
  key: 'all' | 'ustawy' | 'rozporzadzenia' | 'ue' | 'umowy' | 'orzeczenia';
  label: string;
  /** law_acts.type; null – wszystkie typy katalogu. */
  types: readonly string[] | null;
}

export const LAW_TYPE_FILTERS: readonly LawTypeFilter[] = [
  { key: 'all', label: 'Wszystko', types: null },
  { key: 'ustawy', label: 'Ustawy', types: ['Ustawa'] },
  { key: 'rozporzadzenia', label: 'Rozporządzenia', types: ['Rozporządzenie'] },
  { key: 'ue', label: 'Prawo UE', types: EU_LAW_TYPES },
  { key: 'umowy', label: 'Umowy międzynarodowe', types: ['Umowa międzynarodowa', 'Konwencja', 'Traktat'] },
  { key: 'orzeczenia', label: 'Orzeczenia', types: ['Orzeczenie'] },
];

/** Rodzaje aktów w wynikach: domyślnie tylko bazowe; przełącznik dokłada zmieniające i ratyfikacyjne. */
export function lawKindsFor(includeAmending: boolean): LawKind[] {
  return includeAmending ? ['base', 'amending', 'ratification'] : ['base'];
}

/** Zapytanie po przycięciu; krótsze niż 2 znaki = brak zapytania (lista domyślna). */
export function normalizeLawQuery(query: string): string | null {
  const q = query.replace(/\s+/g, ' ').trim();
  return q.length >= 2 ? q : null;
}

// ---------------------------------------------------------------------------
// Etykiety
// ---------------------------------------------------------------------------

/** Status ISAP w języku listy: „obowiązuje”, „obowiązuje (ma tekst jednolity)”, inne bez zmian. */
export function lawStatusLabel(status: string | null | undefined): string | null {
  if (!status) return null;
  if (status === 'obowiązujący') return 'obowiązuje';
  if (status === 'akt posiada tekst jednolity') return 'obowiązuje (ma tekst jednolity)';
  return status;
}

/** Wiersz pod tytułem na liście: „Ustawa · Dz.U. 1997 nr 98 poz. 602 · obowiązuje (ma tekst jednolity)”. */
export function lawListMeta(item: { type: string; display_address: string | null; eli: string; status: string | null }): string {
  return [item.type, item.display_address ?? eliDisplay(item.eli), lawStatusLabel(item.status)].filter(Boolean).join(' · ');
}

const KIND_LABELS: Record<LawKind, string | null> = {
  base: null,
  amending: 'akt zmieniający',
  ratification: 'ustawa o ratyfikacji',
};

export function lawKindLabel(kind: LawKind): string | null {
  return KIND_LABELS[kind] ?? null;
}

/**
 * Skąd pochodzi tekst: „tekst jednolity Dz.U. 2024 poz. 1251 z 21 czerwca 2024 r.” albo „tekst aktu (Dz.U. 1997 poz. 483)”.
 * tjDate – data obwieszczenia (law_acts.tj_announcement_date), tylko gdy źródłem jest najnowszy TJ.
 */
export function lawTextSourceLabel(
  source: { source_kind: 'tj' | 'act'; source_eli: string; source_url?: string | null },
  tjDate?: string | null,
): string {
  if (isEuEli(source.source_eli)) return euTextSourceLabel(source);
  // Plik typu U (…Lj.pdf) – tekst ujednolicony przygotowany przez Kancelarię Sejmu (ISAP), ze zmianami.
  if (source.source_url && /\/text\/U\/[^/]*Lj\.pdf$/i.test(source.source_url)) {
    return `tekst ujednolicony ISAP (Kancelaria Sejmu) – ${eliDisplay(source.source_eli)} ze zmianami; nie jest to tekst urzędowy`;
  }
  if (source.source_kind === 'tj') {
    const date = tjDate ? ` z ${formatDatePl(tjDate)} r.` : '';
    return `tekst jednolity ${eliDisplay(source.source_eli)}${date}`;
  }
  return `tekst aktu (${eliDisplay(source.source_eli)})`;
}

/** „W życie od 17 października 1997 r.” albo (data w przyszłości / dziś) zdanie z licznikiem; brak daty → null. */
export function lawEntryLabel(date: IsoDate | null | undefined, today: IsoDate): string | null {
  const c = entryCountdown(date, today);
  if (c.state === 'unknown') return null;
  return c.state === 'past' ? `W życie od ${formatDatePl(date)} r.` : c.sentence;
}

/** Zmiany po tekście jednolitym od najnowszych (bez daty – na końcu). */
export function sortAmendmentsAfterTj(list: readonly LawAmendmentAfterTj[]): LawAmendmentAfterTj[] {
  return [...list].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || b.eli.localeCompare(a.eli));
}

/** 10175 → „10 175” (spacja niełamliwa jako separator tysięcy). */
export function formatCount(n: number): string {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

const plural = (n: number, one: string, few: string, many: string): string => {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (n === 1) return one;
  return mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? few : many;
};

/** 1 orzeczenie, 3 orzeczenia, 5 orzeczeń, 10 175 orzeczeń. */
export function judgmentsCountLabel(n: number): string {
  return `${formatCount(n)} ${plural(n, 'orzeczenie', 'orzeczenia', 'orzeczeń')}`;
}

/** 1 akt, 2 akty, 5 aktów. */
export function actsCountLabel(n: number): string {
  return `${formatCount(n)} ${plural(n, 'akt', 'akty', 'aktów')}`;
}

// ---------------------------------------------------------------------------
// Orzecznictwo (SAOS)
// ---------------------------------------------------------------------------

export interface CourtFilter {
  court: SaosCourtType | null;
  label: string;
}

export const COURT_FILTERS: readonly CourtFilter[] = [
  { court: null, label: 'Wszystkie' },
  { court: 'SUPREME', label: 'Sąd Najwyższy' },
  { court: 'CONSTITUTIONAL_TRIBUNAL', label: 'Trybunał Konstytucyjny' },
  { court: 'COMMON', label: 'Sądy powszechne' },
  { court: 'NATIONAL_APPEAL_CHAMBER', label: 'KIO' },
];

const COURT_TYPE_LABELS: Record<string, string> = {
  COMMON: 'Sąd powszechny',
  SUPREME: 'Sąd Najwyższy',
  CONSTITUTIONAL_TRIBUNAL: 'Trybunał Konstytucyjny',
  NATIONAL_APPEAL_CHAMBER: 'Krajowa Izba Odwoławcza',
};

export function courtTypeLabel(courtType: string): string {
  return COURT_TYPE_LABELS[courtType] ?? 'Sąd';
}

const JUDGMENT_TYPE_LABELS: Record<string, string> = {
  SENTENCE: 'Wyrok',
  DECISION: 'Postanowienie',
  RESOLUTION: 'Uchwała',
  REASONS: 'Uzasadnienie',
  REGULATION: 'Zarządzenie',
};

export function judgmentTypeLabel(judgmentType: string): string {
  return JUDGMENT_TYPE_LABELS[judgmentType] ?? 'Orzeczenie';
}

/** Zapytanie funkcji law-case-law: 'eli=DU%2F1997%2F602&court=SUPREME&q=art.%2010&page=0'. */
export function caseLawSearchParams(eli: string, query: LawCaseLawQuery = {}): string {
  const params: [string, string][] = [['eli', eli]];
  if (query.court) params.push(['court', query.court]);
  const q = query.q?.replace(/\s+/g, ' ').trim();
  if (q) params.push(['q', q]);
  params.push(['page', String(Math.max(0, Math.trunc(query.page ?? 0)))]);
  return params.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
}

/**
 * Odpowiedź funkcji law-text → LawTextResult. Nieznany kształt → null (błąd po stronie serwera).
 * Gdy funkcja nie poda pdf_url, link do PDF liczymy z ELI (fallbackPdf).
 */
export function toLawTextResult(data: unknown, fallbackPdf: string | null): LawTextResult | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as { status?: unknown; text?: unknown; pdf_url?: unknown; reason?: unknown };
  const pdf = typeof d.pdf_url === 'string' && d.pdf_url ? d.pdf_url : fallbackPdf;
  switch (d.status) {
    case 'ready': {
      const t = d.text as Partial<LawText> | null | undefined;
      if (!t || typeof t.clean_text !== 'string') return null;
      return { status: 'ready', text: { ...(t as LawText), footnotes: Array.isArray(t.footnotes) ? t.footnotes : [] } };
    }
    case 'deferred':
      return { status: 'deferred', pdf_url: pdf };
    case 'unavailable':
      return { status: 'unavailable', reason: typeof d.reason === 'string' ? d.reason : null, pdf_url: pdf };
    default:
      return null;
  }
}

/**
 * Krótki fragment tekstu wokół pierwszego wystąpienia `needle` (bez wielkości liter i polskich znaków), po słowach,
 * z „…”. Brak wystąpienia (albo brak needle) → początek tekstu; pusty tekst → null.
 */
export function fragmentAround(text: string, needle: string | null | undefined, maxChars = 400): string | null {
  const plain = text.replace(/\s+/g, ' ').trim();
  if (!plain) return null;
  const at = needle ? foldPl(plain).indexOf(foldPl(needle.trim())) : -1;
  if (at < 0) {
    if (plain.length <= maxChars) return plain;
    const cut = plain.lastIndexOf(' ', maxChars - 1);
    return `${plain.slice(0, cut > maxChars / 2 ? cut : maxChars - 1).trim()}…`;
  }
  const half = Math.floor((maxChars - needle!.length) / 2);
  let from = Math.max(0, at - half);
  let to = Math.min(plain.length, at + needle!.length + half);
  if (from > 0) from = plain.indexOf(' ', from) + 1 || from;
  if (to < plain.length) {
    const sp = plain.lastIndexOf(' ', to);
    if (sp > at + needle!.length) to = sp;
  }
  return `${from > 0 ? '…' : ''}${plain.slice(from, to).trim()}${to < plain.length ? '…' : ''}`;
}

// ---------------------------------------------------------------------------
// Szukaj w tekście aktu
// ---------------------------------------------------------------------------

const FOLD: Record<string, string> = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z' };

/** Małe litery bez polskich znaków – znak w znak (ta sama długość, więc indeksy pasują do oryginału). */
export function foldPl(s: string): string {
  let out = '';
  for (const ch of s.toLowerCase()) out += FOLD[ch] ?? ch;
  return out.length === s.length ? out : s.toLowerCase();
}

/** Tekst wiersza tak, jak jest wyświetlany (oznaczenie + treść). */
export function lineText(line: Pick<ActLine, 'lead' | 'text'>): string {
  return line.lead && line.text ? `${line.lead} ${line.text}` : line.lead || line.text;
}

/** Fraza do wyszukania; < 2 znaków – brak wyszukiwania. */
export function textSearchNeedle(query: string): string | null {
  const q = foldPl(query.replace(/\s+/g, ' ').trim());
  return q.length >= 2 ? q : null;
}

/** Wiersze do wyszukiwania (liczone raz na tekst – długie akty mają kilkanaście tysięcy wierszy). */
export function foldLines(lines: readonly Pick<ActLine, 'lead' | 'text'>[]): string[] {
  return lines.map((l) => foldPl(lineText(l)));
}

/** Indeksy wierszy (po foldLines) zawierających frazę. */
export function matchFolded(folded: readonly string[], query: string): number[] {
  const needle = textSearchNeedle(query);
  if (!needle) return [];
  const out: number[] = [];
  folded.forEach((line, i) => {
    if (line.includes(needle)) out.push(i);
  });
  return out;
}

/** Indeksy wierszy zawierających frazę (bez wielkości liter i polskich znaków). */
export function findTextMatches(lines: readonly Pick<ActLine, 'lead' | 'text'>[], query: string): number[] {
  return matchFolded(foldLines(lines), query);
}

export interface LineSegment {
  text: string;
  /** Oznaczenie przepisu („Art. 1.”, „§ 2.”, „1)”). */
  lead: boolean;
  /** Fragment pasujący do wyszukiwanej frazy. */
  hit: boolean;
}

/** Wiersz („oznaczenie treść”) pocięty na kawałki do wyświetlenia: pogrubione oznaczenie i podświetlone trafienia. */
export function lineSegments(line: Pick<ActLine, 'lead' | 'text'>, query: string): LineSegment[] {
  const full = lineText(line);
  const leadEnd = line.lead ? line.lead.length + 1 : 0; // z odstępem po oznaczeniu
  const cuts = new Set<number>([0, full.length, leadEnd]);
  const ranges = highlightRanges(full, query);
  for (const [a, b] of ranges) {
    cuts.add(a);
    cuts.add(b);
  }
  const points = [...cuts].filter((n) => n >= 0 && n <= full.length).sort((a, b) => a - b);
  const out: LineSegment[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const [a, b] = [points[i]!, points[i + 1]!];
    if (a === b) continue;
    const seg = { text: full.slice(a, b), lead: a < leadEnd, hit: ranges.some(([x, y]) => a >= x && b <= y) };
    const prev = out[out.length - 1];
    if (prev && prev.lead === seg.lead && prev.hit === seg.hit) prev.text += seg.text;
    else out.push(seg);
  }
  return out;
}

/** Zakresy [start, end) wystąpień frazy w napisie – do podświetlenia. */
export function highlightRanges(text: string, query: string): [number, number][] {
  const needle = textSearchNeedle(query);
  if (!needle) return [];
  const hay = foldPl(text);
  const out: [number, number][] = [];
  let at = hay.indexOf(needle);
  while (at >= 0) {
    out.push([at, at + needle.length]);
    at = hay.indexOf(needle, at + needle.length);
  }
  return out;
}

const ART_INPUT_RE = new RegExp(
  `^(?:art(?:ykuł|ykul)?\\.?\\s*)?(\\d+)([a-z]{0,3})(?:([${SUP_CHARS}]+)|\\^([0-9a-z]+)|\\(([0-9a-z]+)\\))?\\.?$`,
  'i',
);

/**
 * Numer artykułu wpisany przez użytkownika → oznaczenie jak w tekście: '10' → '10', 'art. 10a' → '10a',
 * '22^1', '22(1)', '22¹' → '22¹'. Niepoprawny → null.
 */
export function parseArticleInput(input: string): string | null {
  const m = ART_INPUT_RE.exec(input.replace(/\s+/g, ' ').trim());
  if (!m) return null;
  const sup = m[3] ? fromSuperscript(m[3]) : (m[4] ?? m[5] ?? '');
  return `${m[1]}${m[2]!.toLowerCase()}${sup ? toSuperscript(sup.toLowerCase()) : ''}`;
}

const ART_LEAD_RE = new RegExp(`^(?:Art\\.\\s*(\\d+[a-z]*[${SUP_CHARS}]*)\\.|Artykuł\\s+(\\d+[a-z]*)$)`);

/** Indeks wiersza „Art. N.” albo „Artykuł N” (akty UE) (poza cytowanymi przepisami nowelizacji); brak → -1. */
export function findArticleLine(lines: readonly ActLine[], input: string): number {
  const wanted = parseArticleInput(input);
  if (!wanted) return -1;
  return lines.findIndex((l) => {
    if (l.kind !== 'article' || l.quoted) return false;
    const m = ART_LEAD_RE.exec(l.lead);
    return (m?.[1] ?? m?.[2]) === wanted;
  });
}
