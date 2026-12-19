// Katalog całego obowiązującego prawa z Dziennika Ustaw (ADR 002, docs/decyzje/002-cale-prawo.md):
// pozycje wyszukiwania API ELI (/eli/acts/search?publisher=DU&type=…&inForce=1) → wiersze `law_acts`.
// Czyste funkcje (bez paczek npm) – działają w Deno i w Node. Fakty o danych: data/sources.md, „Całe prawo”.

import { CODES } from '../codes/catalog.ts';
import type { EliClient } from '../eli/client.ts';
import { assignTopicsByKeywords, eliApiUrl, isapUrl, topicKeywords } from '../eli/map.ts';
import { eliDateTimeToIso } from '../eli/time.ts';
import type { EliAct, TopicKeywords } from '../eli/types.ts';
import { assignTopicsByText } from '../topics.ts';

/** Typy aktów w katalogu (kolejność = kolejność pobierania). Konstytucja to typ 'Ustawa' (DU/1997/483). */
export const LAW_CATALOG_TYPES = [
  'Ustawa',
  'Rozporządzenie',
  'Umowa międzynarodowa',
  'Konwencja',
  'Traktat',
  'Dekret',
  'Orzeczenie',
] as const;
export type LawCatalogType = (typeof LAW_CATALOG_TYPES)[number];

/** Obwieszczenia nie trafiają do katalogu – są tylko źródłem tekstów jednolitych (TJ). */
export const TJ_NOTICE_TYPE = 'Obwieszczenie';

/**
 * Statusy, które pomijamy, choć API zwraca je przy inForce=1: zmiany już wbudowane w tekst jednolity,
 * akty jednorazowe, uchylone, wygasłe (data/sources.md: pola inForce nie wolno używać jako jedynego filtra).
 */
export const EXCLUDED_STATUSES: ReadonlySet<string> = new Set([
  'akt objęty tekstem jednolitym',
  'akt jednorazowy',
  'uchylony',
  'wygaśnięcie aktu',
]);

export const CONSTITUTION_ELI = 'DU/1997/483';

/** Maksymalny `limit` wyszukiwania ELI (większy daje i tak 500). */
export const ELI_SEARCH_PAGE_SIZE = 500;

export type LawKind = 'base' | 'amending' | 'ratification';

// ---------------------------------------------------------------------------
// Przedmiot aktu i rodzaj (kind)
// ---------------------------------------------------------------------------

/** Tytuły z nagłówkiem „<Rodzaj> [organ] z dnia D miesiąca RRRR r. <przedmiot>”. */
const DATED_HEAD_RE =
  /^(?:Ustawa|Ustawa Konstytucyjna|Konstytucja|Rozporządzenie|Dekret|Oświadczenie rządowe|Obwieszczenie|Uchwała|Zarządzenie)\b/u;
// „z dnia 24 września 2010 r.”; zdarza się zdublowana data („z dnia 24 września 24 września 2010 r.”, DU/2010/1442)
const DATE_RE = /\s*z\s+dnia\s+(?:\d{1,2}\s+\p{L}+\s+){1,2}\d{4}\s*r(?:\.|oku\b)?/u;
const LEADING_DASH_RE = /^\s*[-–—]\s*/;

function tidy(s: string): string {
  return s
    .replace(/[\s ]+/g, ' ')
    .trim()
    .replace(/\s*\.$/, '');
}

/**
 * Przedmiot aktu – tytuł bez rodzaju aktu, organu i daty:
 * „Ustawa z dnia 20 czerwca 1997 r. - Prawo o ruchu drogowym.” → „Prawo o ruchu drogowym”,
 * „Rozporządzenie Ministra Zdrowia z dnia … r. w sprawie …” → „w sprawie …” (organ zostaje w `title`),
 * „Konstytucja Rzeczypospolitej Polskiej z dnia 2 kwietnia 1997 r.” → „Konstytucja Rzeczypospolitej Polskiej”.
 * Umowy międzynarodowe i wyroki TK nie mają takiego nagłówka – przedmiotem jest cały tytuł.
 */
export function actSubject(title: string): string {
  const t = title.replace(/[\s ]+/g, ' ').trim();
  if (DATED_HEAD_RE.test(t)) {
    const m = DATE_RE.exec(t);
    if (m) {
      const rest = tidy(t.slice(m.index + m[0].length).replace(LEADING_DASH_RE, ''));
      if (rest) return rest;
      const head = tidy(t.slice(0, m.index));
      if (head) return head;
    } else {
      // „Dekret w przedmiocie amnestji …” – brak daty w tytule
      const rest = tidy(t.replace(/^Dekret\s+/u, ''));
      if (rest) return rest;
    }
  }
  return tidy(t);
}

const AMENDING_RE = /^(?:o zmianie\b|zmieniając[aey]\b|w sprawie zmiany rozporządze)/iu;
const RATIFICATION_RE = /^o ratyfikacji\b/iu;

/**
 * Rodzaj aktu z przedmiotu (ADR 002): „o zmianie …”, „zmieniająca/-e/-y …” → amending;
 * „o ratyfikacji …” → ratification; reszta → base. Dodatkowo „w sprawie zmiany rozporządzenia …”
 * (rozporządzenia zmieniające starego typu) → amending.
 */
export function classifyKind(subject: string): LawKind {
  const s = subject.trim();
  if (AMENDING_RE.test(s)) return 'amending';
  if (RATIFICATION_RE.test(s)) return 'ratification';
  return 'base';
}

/** Czy pozycja wyszukiwania należy do katalogu (typ z listy, Dziennik Ustaw, status nie wykluczony). */
export function isCatalogAct(item: Pick<EliAct, 'publisher' | 'type' | 'status'>): boolean {
  return (
    item.publisher === 'DU' &&
    (LAW_CATALOG_TYPES as readonly string[]).includes(item.type) &&
    !EXCLUDED_STATUSES.has(item.status ?? '')
  );
}

// ---------------------------------------------------------------------------
// Teksty jednolite z obwieszczeń
// ---------------------------------------------------------------------------

export interface LawReference {
  eli: string;
  date: string | null;
}

export interface TjInfo {
  eli: string;
  display: string | null;
  announcement_date: string | null;
  has_html: boolean;
  /** „Nowelizacje po tekście jednolitym” tego obwieszczenia – zmiany, których TJ jeszcze nie zawiera. */
  amendments_after: LawReference[];
}

const emptyToNull = (v: string | null | undefined): string | null => (v === undefined || v === null || v === '' ? null : v);

/** Porównanie ELI po (wydawca, rok, pozycja) liczbowo: DU/1999/431 < DU/1999/1216. */
export function compareEli(a: string, b: string): number {
  const pa = /^([^/]+)\/(\d+)\/(\d+)$/.exec(a);
  const pb = /^([^/]+)\/(\d+)\/(\d+)$/.exec(b);
  if (pa && pb) {
    if (pa[1] !== pb[1]) return pa[1]! < pb[1]! ? -1 : 1;
    return Number(pa[2]) - Number(pb[2]) || Number(pa[3]) - Number(pb[3]);
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

function byDateThenEli(a: LawReference, b: LawReference): number {
  if (a.date !== b.date) {
    if (a.date === null) return 1;
    if (b.date === null) return -1;
    return a.date < b.date ? -1 : 1;
  }
  return compareEli(a.eli, b.eli);
}

/** Lista referencji → [{eli, date}] bez powtórzeń (pierwsza z datą wygrywa), posortowana po dacie. */
export function referenceList(refs: readonly { id: string; date?: string }[] | undefined): LawReference[] {
  const byEli = new Map<string, LawReference>();
  for (const r of refs ?? []) {
    if (!r || typeof r.id !== 'string' || r.id === '') continue;
    const existing = byEli.get(r.id);
    const date = emptyToNull(r.date);
    if (!existing || (existing.date === null && date !== null)) byEli.set(r.id, { eli: r.id, date });
  }
  return [...byEli.values()].sort(byDateThenEli);
}

/**
 * Mapa akt bazowy → najnowszy tekst jednolity: obwieszczenie z references['Tekst jednolity dla aktu'] (jedyny
 * wiarygodny łącznik), przy kilku obwieszczeniach – największe (rok, pozycja).
 */
export function buildTjMap(notices: readonly EliAct[]): Map<string, TjInfo> {
  const best = new Map<string, EliAct>();
  for (const n of notices) {
    for (const ref of n.references?.['Tekst jednolity dla aktu'] ?? []) {
      if (!ref?.id) continue;
      const cur = best.get(ref.id);
      if (!cur || n.year > cur.year || (n.year === cur.year && n.pos > cur.pos)) best.set(ref.id, n);
    }
  }
  const out = new Map<string, TjInfo>();
  for (const [base, n] of best) {
    out.set(base, {
      eli: n.ELI,
      display: emptyToNull(n.displayAddress),
      announcement_date: emptyToNull(n.announcementDate),
      has_html: n.textHTML === true,
      amendments_after: referenceList(n.references?.['Nowelizacje po tekście jednolitym']),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Wiersz law_acts
// ---------------------------------------------------------------------------

export interface LawActRow {
  eli: string;
  publisher: string;
  year: number;
  position: number;
  title: string;
  subject: string;
  type: string;
  status: string | null;
  in_force: string | null;
  kind: LawKind;
  announcement_date: string | null;
  promulgation_date: string | null;
  entry_into_force: string | null;
  display_address: string | null;
  keywords: string[];
  topics: string[];
  has_html: boolean;
  tj_eli: string | null;
  tj_display: string | null;
  tj_announcement_date: string | null;
  tj_has_html: boolean | null;
  amendments_after_tj: LawReference[];
  amending_count: number;
  tk_rulings: { eli: string }[];
  executive_count: number;
  code_slug: string | null;
  saos_code: string | null;
  source_url: string;
  isap_url: string | null;
  change_date: string | null;
  fetched_at: string;
}

const CODE_SLUG_BY_ELI = new Map(CODES.map((c) => [c.codeEli, c.slug]));

const distinctCount = (refs: readonly { id: string }[] | undefined): number =>
  new Set((refs ?? []).map((r) => r?.id).filter(Boolean)).size;

/** SAOS `lawJournalEntryCode` (ROK/POZ) – tylko Dziennik Ustaw; sądy cytują akt bazowy, nie TJ. */
export function saosCode(eli: string): string | null {
  const m = /^DU\/(\d{4})\/(\d+)$/.exec(eli);
  return m ? `${m[1]}/${m[2]}` : null;
}

/**
 * Pozycja wyszukiwania ELI → wiersz `law_acts`. Tematy: słowa kluczowe ISAP (`topics.isap_keywords`),
 * a gdy nic nie dały – wzorce w tytule (`topics.title_patterns`), tak jak dla `acts` (_shared/sync/metadata.ts).
 */
export function lawActRow(
  item: EliAct,
  tjMap: ReadonlyMap<string, TjInfo>,
  topics: readonly TopicKeywords[],
  fetchedAt: Date,
): LawActRow {
  const subject = actSubject(item.title);
  const tj = tjMap.get(item.ELI) ?? null;
  const byKeywords = assignTopicsByKeywords(topicKeywords(item), topics);
  const assigned =
    byKeywords.length > 0
      ? byKeywords
      : assignTopicsByText(
          item.title,
          topics.map((t) => ({ slug: t.slug, title_patterns: t.title_patterns ?? [] })),
        );
  return {
    eli: item.ELI,
    publisher: item.publisher,
    year: item.year,
    position: item.pos,
    title: item.title,
    subject,
    type: item.type,
    status: emptyToNull(item.status),
    in_force: emptyToNull(item.inForce),
    kind: classifyKind(subject),
    announcement_date: emptyToNull(item.announcementDate),
    promulgation_date: emptyToNull(item.promulgation),
    entry_into_force: emptyToNull(item.entryIntoForce),
    display_address: emptyToNull(item.displayAddress),
    keywords: [...(item.keywords ?? [])],
    topics: assigned,
    has_html: item.textHTML === true,
    tj_eli: tj?.eli ?? null,
    tj_display: tj?.display ?? null,
    tj_announcement_date: tj?.announcement_date ?? null,
    tj_has_html: tj ? tj.has_html : null,
    amendments_after_tj: tj?.amendments_after ?? [],
    amending_count: distinctCount(item.references?.['Akty zmieniające']),
    tk_rulings: referenceList(item.references?.['Orzeczenie TK']).map((r) => ({ eli: r.eli })),
    executive_count: distinctCount(item.references?.['Akty wykonawcze']),
    code_slug: CODE_SLUG_BY_ELI.get(item.ELI) ?? null,
    saos_code: saosCode(item.ELI),
    source_url: eliApiUrl(item.ELI),
    isap_url: isapUrl(item.address),
    change_date: eliDateTimeToIso(item.changeDate),
    fetched_at: fetchedAt.toISOString(),
  };
}

/** Pozycje wszystkich typów + obwieszczenia → wiersze katalogu (bez powtórzeń ELI, tylko akty z katalogu). */
export function buildCatalog(
  items: readonly EliAct[],
  notices: readonly EliAct[],
  topics: readonly TopicKeywords[],
  fetchedAt: Date,
): LawActRow[] {
  const tjMap = buildTjMap(notices);
  const rows = new Map<string, LawActRow>();
  for (const item of items) {
    if (!isCatalogAct(item)) continue;
    rows.set(item.ELI, lawActRow(item, tjMap, topics, fetchedAt));
  }
  return [...rows.values()];
}

// ---------------------------------------------------------------------------
// Pobieranie pełnej listy obowiązujących aktów jednego typu
// ---------------------------------------------------------------------------

export interface InForceList {
  type: string;
  items: EliAct[];
  /** totalCount z ostatniej strony. */
  totalCount: number;
  pages: number;
  /** Zebrano tyle unikalnych pozycji, ile podało API (lista jest pełna – można usuwać akty spoza niej). */
  complete: boolean;
}

export interface FetchListOptions {
  pageSize?: number;
  /** Przerwa między stronami (ms). */
  pauseMs?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
}

/**
 * Wszystkie obowiązujące akty typu `type` z Dziennika Ustaw: kolejne strony `limit=500&offset=…`, aż do
 * totalCount albo pustej strony. Duplikaty (rekord zmieniony w trakcie stronicowania) – zostaje późniejszy.
 * Błąd HTTP przerywa (rzuca) – wołający nie może wtedy usuwać aktów z katalogu.
 */
export async function fetchInForceList(
  client: Pick<EliClient, 'search'>,
  type: string,
  options: FetchListOptions = {},
): Promise<InForceList> {
  const pageSize = options.pageSize ?? ELI_SEARCH_PAGE_SIZE;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const byEli = new Map<string, EliAct>();
  let offset = 0;
  let totalCount = 0;
  let pages = 0;
  for (let guard = 0; guard < 1000; guard++) {
    if (pages > 0 && options.pauseMs) await sleep(options.pauseMs);
    const page = await client.search({ publisher: 'DU', type, inForce: true, limit: pageSize, offset });
    pages++;
    totalCount = page.totalCount;
    for (const item of page.items) {
      byEli.delete(item.ELI);
      byEli.set(item.ELI, item);
    }
    offset += page.items.length;
    options.log?.(`${type}: strona ${pages}, ${offset}/${totalCount}`);
    if (page.items.length === 0 || offset >= totalCount) break;
  }
  return { type, items: [...byEli.values()], totalCount, pages, complete: offset >= totalCount };
}

// ---------------------------------------------------------------------------
// Usuwanie aktów, które wypadły z listy obowiązujących
// ---------------------------------------------------------------------------

/** ELI z bazy, których nie ma w nowym katalogu. Pusty wynik, gdy któraś lista była niepełna. */
export function staleElis(existing: readonly string[], fresh: readonly LawActRow[], allComplete: boolean): string[] {
  if (!allComplete) return [];
  const keep = new Set(fresh.map((r) => r.eli));
  return existing.filter((e) => !keep.has(e));
}

/** Liczby wierszy wg typu i rodzaju – do raportu skryptu. */
export function catalogStats(rows: readonly LawActRow[]): Record<string, Record<LawKind, number>> {
  const out: Record<string, Record<LawKind, number>> = {};
  for (const r of rows) {
    const t = (out[r.type] ??= { base: 0, amending: 0, ratification: 0 });
    t[r.kind]++;
  }
  return out;
}
