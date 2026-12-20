// Prawo UE w katalogu „Prawo” (ADR 003, docs/decyzje/003-prawo-ue.md): obowiązujące rozporządzenia i dyrektywy z CELLAR
// → wiersze `law_acts` (eli = 'EU/<CELEX>', np. 'EU/32006R0561'). Decyzje pomijamy – zwykle są skierowane do
// konkretnych państw lub firm. Akty bez polskiego tytułu też (nie mają polskiego tekstu). Bez paczek npm.

import type { LawActRow, LawKind } from '../law/catalog.ts';
import { EU_ALIASES } from './aliases.ts';
import type { CellarClient, SparqlRow } from './client.ts';
import { celexUrl } from './client.ts';

export const EU_PREFIX = 'EU/';

export const EU_TYPES = {
  REG: 'Rozporządzenie UE',
  DIR: 'Dyrektywa UE',
  REG_IMPL: 'Rozporządzenie wykonawcze UE',
  REG_DEL: 'Rozporządzenie delegowane UE',
  DIR_IMPL: 'Dyrektywa wykonawcza UE',
  DIR_DEL: 'Dyrektywa delegowana UE',
} as const;
export type EuResourceType = keyof typeof EU_TYPES;

const RTYPE = 'http://publications.europa.eu/resource/authority/resource-type/';
const POL = 'http://publications.europa.eu/resource/authority/language/POL';
const PREFIXES = 'PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>\n';

/**
 * Stronicowanie po CELEX (OFFSET powyżej ok. 11 500 zwraca HTTP 500). Strony aktów są małe, bo przy obciążonym
 * CELLAR strona 2500 aktów trwa ponad 90 s (limit 60 s), a 500 aktów ok. 12 s (pomiar 2026-12-20).
 */
export const EU_ACTS_PAGE = 500;
export const EU_CONSOLIDATED_PAGE = 9000;

export function euEli(celex: string): string {
  return `${EU_PREFIX}${celex}`;
}

/** 'EU/32006R0561' → '32006R0561'; 'EU/02006R0561-20241231' → '02006R0561-20241231'; inne → null. */
export function celexOf(eli: string): string | null {
  const m = /^EU\/([03]\d{4}[RL]\d{4}(?:-\d{8})?)$/.exec(eli);
  return m ? m[1]! : null;
}

export function isEuEli(eli: string): boolean {
  return celexOf(eli) !== null;
}

// ---------------------------------------------------------------------------
// Zapytania
// ---------------------------------------------------------------------------

const TYPE_FILTER = Object.keys(EU_TYPES).map((t) => `"${RTYPE}${t}"`).join(',');
const ACT_WHERE = `?work cdm:resource_legal_id_celex ?celex ;
        cdm:work_has_resource-type ?rt ;
        cdm:resource_legal_in-force ?f ;
        cdm:work_date_document ?d .
  FILTER(str(?f) IN ("1","true"))
  FILTER(str(?rt) IN (${TYPE_FILTER}))
  FILTER(REGEX(str(?celex), "^3[0-9]{4}[RL][0-9]{4}$"))`;

export function inForceActsQuery(afterCelex: string, beforeCelex = '4', limit = EU_ACTS_PAGE): string {
  return `${PREFIXES}SELECT ?celex (SAMPLE(?rt) AS ?rtype) (SAMPLE(?d) AS ?date) (GROUP_CONCAT(DISTINCT STR(?eif);separator=" ") AS ?eifs)
  (SAMPLE(?t) AS ?title) (GROUP_CONCAT(DISTINCT STR(?dir);separator=" ") AS ?dirs) WHERE {
  ${ACT_WHERE}
  FILTER(str(?celex) > "${afterCelex}" && str(?celex) < "${beforeCelex}")
  OPTIONAL { ?work cdm:resource_legal_date_entry-into-force ?eif }
  OPTIONAL { ?work cdm:resource_legal_is_about_concept_directory-code ?dir }
  OPTIONAL { ?e cdm:expression_belongs_to_work ?work ; cdm:expression_uses_language <${POL}> ; cdm:expression_title ?t }
} GROUP BY ?celex ORDER BY ?celex LIMIT ${limit}`;
}

export function inForceCountQuery(): string {
  return `${PREFIXES}SELECT (COUNT(DISTINCT ?celex) AS ?n) WHERE { ${ACT_WHERE} }`;
}

export function consolidatedQuery(afterCelex: string, limit = EU_CONSOLIDATED_PAGE): string {
  return `${PREFIXES}SELECT DISTINCT ?celex WHERE { ?w cdm:resource_legal_id_celex ?celex .
  FILTER(REGEX(str(?celex), "^0[0-9]{4}[RL][0-9]{4}-[0-9]{8}$")) FILTER(str(?celex) > "${afterCelex}") } ORDER BY ?celex LIMIT ${limit}`;
}

export interface PagedOptions {
  pauseMs?: number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
}

/** Podział listy na zakresy CELEX pobierane równolegle: każdy zakres [granica, następna granica). */
export async function fetchRanges(
  client: Pick<CellarClient, 'sparql'>,
  query: (after: string, before?: string) => string,
  key: string,
  limit: number,
  bounds: readonly string[],
  options: PagedOptions = {},
): Promise<SparqlRow[]> {
  const parts = await Promise.all(
    bounds.map((from, i) => fetchKeyset(client, (after) => query(after || from, bounds[i + 1]), key, limit, options)),
  );
  return parts.flat();
}

/** Wszystkie strony zapytania stronicowanego po kluczu (`key`), aż do strony krótszej niż `limit`. */
export async function fetchKeyset(
  client: Pick<CellarClient, 'sparql'>,
  query: (after: string, before?: string) => string,
  key: string,
  limit: number,
  options: PagedOptions = {},
): Promise<SparqlRow[]> {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const out: SparqlRow[] = [];
  let after = '';
  for (let page = 1; page < 1000; page++) {
    const rows = await client.sparql(query(after));
    out.push(...rows);
    const last = rows.at(-1)?.[key];
    options.log?.(`strona ${page}: ${out.length}`);
    if (rows.length < limit || !last) return out;
    if (last <= after) throw new Error(`CELLAR: stronicowanie nie postępuje (${last})`);
    after = last;
    if (options.pauseMs) await sleep(options.pauseMs);
  }
  throw new Error('CELLAR: zbyt wiele stron');
}

// ---------------------------------------------------------------------------
// Tytuł → numer, przedmiot, rodzaj
// ---------------------------------------------------------------------------

const tidy = (s: string): string => s.replace(/[\s\u00a0]+/g, ' ').trim();

// „z dnia 15 marca 2006 r.”, „z 17 lipca 2000 r.”, „Z DNIA 27 CZERWCA 1972 R.”, „z dnia 29 maja 1991 w sprawie …”
const DATE_RE = /\sz(?:\s+dnia)?\s+[\dl]{1,2}\.?\s+\p{L}+\s+\d{4}(?:\s*r(?:\.|oku(?=\s)|(?=\s)))?(?=\s|$|\p{L}|[-–—,])/iu;
const EEA_RE = /\s*\(?\s*tekst\s+maj[ąa]cy\s+znaczenie\s+dla\s+(?:EOG|Europejskiego Obszaru Gospodarczego)\s*\.?\s*\)?\.?/giu;
const TAIL_RE = /\s*(?:[-–]\s*Deklaracj[ae]\b.*|\(\s*[*\d]*\s*\))\s*$/iu;

/** Tytuł bez zdublowanych spacji i dopisku o EOG (dopisek nie jest częścią nazwy aktu). */
export function cleanEuTitle(title: string): string {
  return tidy(tidy(title).replace(EEA_RE, ' ').replace(TAIL_RE, '')).replace(/\s*[.;,]$/, '');
}

/** Przedmiot – to, co w tytule po dacie: „w sprawie harmonizacji…”. Brak daty → cały tytuł. */
export function euSubject(title: string): string {
  const t = cleanEuTitle(title);
  const m = DATE_RE.exec(t);
  if (!m) return t;
  const rest = tidy(t.slice(m.index + m[0].length).replace(/^\s*[-–—,.:]\s*/, ''));
  return rest.replace(/[^\p{L}]/gu, '').length >= 4 ? rest : t;
}

const TREATIES: Record<string, string> = { UE: 'UE', WE: 'WE', EWG: 'EWG', EURATOM: 'Euratom', EWWIS: 'EWWiS', WPZIB: 'WPZiB' };
const treaty = (s: string): string =>
  s.split(/\s*,\s*/).map((p) => TREATIES[p.trim().toUpperCase()] ?? p.trim()).join(', ');

/** Numer aktu jak w nazwie: „(WE) nr 561/2006”, „(UE) 2020/1057”, „96/71/WE”. Brak w tytule → z numeru CELEX. */
export function euNumber(title: string, celex: string): string {
  const t = tidy(title);
  const date = DATE_RE.exec(t);
  const head = date ? t.slice(0, date.index) : t.slice(0, 160);
  const paren = /\(([A-Za-z]+(?:\s*,\s*[A-Za-z]+)*)\)\s*(nr\s*)?(\d+\/\d+)/iu.exec(head);
  if (paren) return `(${treaty(paren[1]!)}) ${paren[2] ? 'nr ' : ''}${paren[3]}`;
  const slash = /(\d+\/\d+)\/([A-Za-z]+)/u.exec(head);
  if (slash) return `${slash[1]}/${treaty(slash[2]!)}`;
  const { year, number, letter } = parseCelex(celex);
  const era = year <= 1993 ? 'EWG' : year <= 2009 ? 'WE' : 'UE';
  const yy = year < 2000 ? String(year).slice(2) : String(year);
  return letter === 'L' ? `${yy}/${number}/${era}` : `nr ${number}/${yy}`;
}

export function parseCelex(celex: string): { year: number; letter: string; number: number } {
  const m = /^[03](\d{4})([RL])(\d{4})/.exec(celex);
  if (!m) throw new RangeError(`Nieprawidłowy CELEX aktu: '${celex}'`);
  return { year: Number(m[1]), letter: m[2]!, number: Number(m[3]) };
}

const AMENDING_RE = /^(?:zmieniając[aey]|(?:w sprawie|dotycząc[aey])\s+zmiany\s|po raz \S+ zmieniając|w sprawie sprostowania|prostując|uchylając)/iu;

export function euKind(subject: string): LawKind {
  return AMENDING_RE.test(subject) ? 'amending' : 'base';
}

/** Tytuł angielski w polu polskim (zdarza się przy aktach bez polskiej wersji). */
const FOREIGN_TITLE_RE = /^(?:Commission|Council|Regulation|Directive|Règlement|Verordnung|First|Second)\b/u;

// ---------------------------------------------------------------------------
// Tematy z kodów „Katalogu aktów prawnych UE” (directory code) – klasyfikacja urzędowa
// ---------------------------------------------------------------------------

/** Początek kodu → temat. 02.20.10 i 02.30 (klasyfikacja taryfowa, kontyngenty) pomijamy – to setki aktów o jednym towarze. */
export const EU_TOPIC_CODES: readonly (readonly [prefix: string, topic: string])[] = [
  ['07', 'logistyka'],
  ['0210', 'logistyka'],
  ['022030', 'logistyka'],
  ['0240', 'logistyka'],
  ['0250', 'logistyka'],
  ['0270', 'logistyka'],
  ['0720', 'kierowcy'],
  ['0510', 'praca'],
  ['052020', 'praca'],
  ['052030', 'praca'],
  ['052050', 'praca'],
  ['052040', 'emerytury'],
  ['0910', 'podatki'],
  ['0920', 'podatki'],
  ['0930', 'podatki'],
  ['152010', 'cywilne'],
  ['152040', 'cywilne'],
  ['1530', 'zdrowie'],
  ['1710', 'firma'],
  ['1920', 'cywilne'],
  ['1930', 'karne'],
];
const TARIFF_RE = /nomenklatur\p{L}*\s+(?:taryfow|scalon)|klasyfikacji\s+(?:niektórych\s+)?towarów/iu;

export function euTopics(dirCodes: readonly string[], subject: string): string[] {
  const found = new Set<string>();
  for (const code of dirCodes) {
    for (const [prefix, topic] of EU_TOPIC_CODES) {
      if (!code.startsWith(prefix)) continue;
      if (prefix.startsWith('02') && TARIFF_RE.test(subject)) continue;
      found.add(topic);
    }
  }
  return [...found].sort();
}

// ---------------------------------------------------------------------------
// Wiersze law_acts
// ---------------------------------------------------------------------------

export interface EuActRow extends LawActRow {
  search_alias: string | null;
}

/** Najnowsza wersja skonsolidowana każdego aktu: baza '32006R0561' → '02006R0561-20241231'. Przyszłe pomijamy. */
export function latestConsolidated(celexes: readonly string[], today: string): Map<string, string> {
  const limit = today.replace(/-/g, '');
  const out = new Map<string, string>();
  for (const c of celexes) {
    const m = /^0(\d{4}[RL]\d{4})-(\d{8})$/.exec(c);
    if (!m || m[2]! > limit) continue;
    const base = `3${m[1]}`;
    const cur = out.get(base);
    if (!cur || c > cur) out.set(base, c);
  }
  return out;
}

export function consolidatedDate(celex: string): string | null {
  const m = /-(\d{4})(\d{2})(\d{2})$/.exec(celex);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

const isoDate = (s: string | undefined): string | null => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);

/** Wiersz SPARQL → wiersz katalogu; null = akt bez polskiego tytułu albo nieznanego typu. */
export function euActRow(row: SparqlRow, consolidated: ReadonlyMap<string, string>, fetchedAt: Date): EuActRow | null {
  const celex = row.celex ?? '';
  const type = EU_TYPES[(row.rtype ?? '').replace(RTYPE, '') as EuResourceType];
  if (!/^3\d{4}[RL]\d{4}$/.test(celex) || !type) return null;
  const title = cleanEuTitle(row.title ?? '');
  if (!title || FOREIGN_TITLE_RE.test(title)) return null;
  const { year, number } = parseCelex(celex);
  const subject = euSubject(title);
  const cons = consolidated.get(celex) ?? null;
  const consDate = cons ? consolidatedDate(cons) : null;
  const date = isoDate(row.date);
  // 9999-12-31 to zaślepka; daty sprzed wydania aktu (stosowanie wsteczne, błędy w metadanych) tylko, gdy nie ma innych
  const entry = (row.eifs ?? '').split(' ').map(isoDate).filter((d): d is string => d !== null && d < '2100').sort();
  const dirs = (row.dirs ?? '').split(' ').map((d) => d.split('/').pop() ?? '').filter(Boolean);
  return {
    eli: euEli(celex),
    publisher: 'EU',
    year,
    position: number,
    title,
    subject,
    type,
    status: 'obowiązujący',
    in_force: 'IN_FORCE',
    kind: euKind(subject),
    announcement_date: date,
    promulgation_date: null,
    entry_into_force: entry.find((d) => date === null || d >= date) ?? entry[0] ?? null,
    display_address: euNumber(title, celex),
    keywords: [],
    topics: euTopics(dirs, subject),
    has_html: true,
    tj_eli: cons ? euEli(cons) : null,
    tj_display: consDate ? `wersja skonsolidowana z ${consDate.split('-').reverse().join('.')}` : null,
    tj_announcement_date: consDate,
    tj_has_html: cons ? true : null,
    amendments_after_tj: [],
    amending_count: 0,
    tk_rulings: [],
    executive_count: 0,
    code_slug: null,
    saos_code: null,
    source_url: celexUrl(celex),
    isap_url: null,
    change_date: null,
    fetched_at: fetchedAt.toISOString(),
    search_alias: EU_ALIASES[celex] ?? null,
  };
}
