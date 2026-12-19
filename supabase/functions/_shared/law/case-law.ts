// Orzecznictwo do aktu z katalogu „Prawo” (ADR 002) – Edge Function `law-case-law`.
// SAOS: lawJournalEntryCode aktu BAZOWEGO (ROK/POZ; numer TJ daje 0 wyników), sortowanie od najnowszych,
// judgmentDateTo = dziś (bez tego zdarzają się daty z przyszłości), 10 na stronę, cache 24 h.
// Orzeczenia sądów nie są przedmiotem prawa autorskiego (art. 4 pr. aut.) – fragment tekstu wolno pokazać.
// Bez paczek npm.

import { courtName, htmlToText, mentionFragment } from '../saos/case-law.ts';
import { SAOS_BASE_URL, type SaosClient, type SaosJudgmentBase, type SaosSearchParams, saosJudgmentUrl } from '../saos/client.ts';
import { celexOf } from '../eu/catalog.ts';
import { saosCode } from './catalog.ts';

export const CASE_LAW_PAGE_SIZE = 10;
export const CASE_LAW_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
/** SAOS: pageNumber > ~100 daje błąd (data/sources.md). */
export const CASE_LAW_MAX_PAGE = 99;
export const FRAGMENT_MAX_CHARS = 400;
export const CASE_LAW_QUERY_MAX_CHARS = 200;

/** Sądy w SAOS (NSA/WSA nie ma – courtType ADMINISTRATIVE daje 0 wyników). */
export const COURT_TYPES = ['COMMON', 'SUPREME', 'CONSTITUTIONAL_TRIBUNAL', 'NATIONAL_APPEAL_CHAMBER'] as const;
export type CourtType = (typeof COURT_TYPES)[number];

export interface CaseLawQuery {
  eli: string;
  court: CourtType | null;
  q: string | null;
  page: number;
}

export interface CaseLawItem {
  id: number;
  url: string;
  court_type: string;
  court_name: string;
  case_numbers: string[];
  judgment_date: string;
  /** Kod SAOS: SENTENCE (wyrok), DECISION (postanowienie), RESOLUTION (uchwała), REASONS (uzasadnienie), REGULATION. */
  judgment_type: string;
  keywords: string[];
  /** Zwykły tekst ≤ 400 znaków wokół wzmianki o akcie / frazie; null – brak tekstu. */
  fragment: string | null;
}

export interface CaseLawResponse {
  eli: string;
  total: number;
  page: number;
  page_size: number;
  fetched_at: string;
  /** Zapytanie do API SAOS, z którego pochodzi lista. */
  source_url: string;
  items: CaseLawItem[];
}

const DU_ELI_RE = /^DU\/\d{4}\/\d{1,6}$/;

/** Parametry żądania (`?eli=DU/1997/602&court=SUPREME&q=art.%2010&page=0`) → zapytanie albo błąd. */
export function parseCaseLawQuery(params: URLSearchParams | Record<string, unknown>): CaseLawQuery | { error: string } {
  const get = (k: string): string | null => {
    const v = params instanceof URLSearchParams ? params.get(k) : params[k];
    if (v === undefined || v === null) return null;
    const s = String(v).trim();
    return s === '' ? null : s;
  };
  const eli = get('eli');
  if (!eli || !(DU_ELI_RE.test(eli) || celexOf(eli))) return { error: 'Parametr eli: oczekiwano np. DU/1997/602 albo EU/32006R0561' };
  const courtRaw = get('court');
  let court: CourtType | null = null;
  if (courtRaw) {
    const c = courtRaw.toUpperCase();
    if (!(COURT_TYPES as readonly string[]).includes(c)) return { error: `Parametr court: jeden z ${COURT_TYPES.join(', ')}` };
    court = c as CourtType;
  }
  const qRaw = get('q');
  const q = qRaw ? qRaw.replace(/\s+/g, ' ').slice(0, CASE_LAW_QUERY_MAX_CHARS) : null;
  const pageRaw = get('page');
  const pageNum = pageRaw === null ? 0 : Number(pageRaw);
  if (!Number.isInteger(pageNum) || pageNum < 0) return { error: 'Parametr page: liczba całkowita ≥ 0' };
  return { eli, court, q, page: Math.min(pageNum, CASE_LAW_MAX_PAGE) };
}

/** Data dzisiejsza w Polsce (yyyy-mm-dd). */
export function warsawDate(now: Date): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw' }).format(now);
}

/** Fraza dla SAOS `all`: kilka słów bez cudzysłowu → w cudzysłowie (szukanie frazy, nie każdego słowa osobno). */
export function saosPhrase(q: string): string {
  const t = q.trim();
  if (/^".*"$/.test(t) || !/\s/.test(t)) return t;
  return `"${t.replace(/"/g, '')}"`;
}

/**
 * Numer aktu UE tak, jak cytują go polskie sądy: „(WE) nr 561/2006” → 561/2006, „96/71/WE” → 96/71/WE.
 * SAOS nie wiąże orzeczeń z aktami UE, więc szukamy numeru w treści.
 */
export function euCitation(displayAddress: string | null | undefined): string | null {
  return /\d+\/\d+(?:\/\p{L}+)?/u.exec(displayAddress ?? '')?.[0] ?? null;
}

/** Wskazanie aktu w SAOS: kod Dziennika Ustaw albo numer aktu UE szukany w treści. */
export type SaosActRef = { journalEntry: string } | { citation: string };

export function saosSearchParams(query: CaseLawQuery, ref: SaosActRef, today: string): SaosSearchParams {
  const p: SaosSearchParams = {
    ...('journalEntry' in ref ? { lawJournalEntryCode: ref.journalEntry } : {}),
    sortingField: 'JUDGMENT_DATE',
    sortingDirection: 'DESC',
    judgmentDateTo: today,
    pageSize: CASE_LAW_PAGE_SIZE,
    pageNumber: query.page,
  };
  if (query.court) p.courtType = query.court;
  const phrases = ['citation' in ref ? `"${ref.citation}"` : null, query.q ? saosPhrase(query.q) : null].filter(Boolean);
  if (phrases.length > 0) p.all = phrases.join(' ');
  return p;
}

export function saosSearchUrl(params: SaosSearchParams): string {
  const url = new URL(`${SAOS_BASE_URL}/search/judgments`);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v));
  return url.toString();
}

/** Klucz cache: ten sam akt, sąd, fraza i strona (dzień jest w TTL, nie w kluczu). */
export function cacheKey(query: CaseLawQuery): string {
  return ['v1', query.eli, query.court ?? '', (query.q ?? '').toLowerCase(), query.page].join('|');
}

// ---------------------------------------------------------------------------
// Fragment orzeczenia
// ---------------------------------------------------------------------------

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Słowo → wzorzec odporny na odmianę (jak search_code: ≥ 7 liter bez 2 ostatnich, 5–6 bez 1). */
function stemPattern(word: string): string {
  const w = word.toLowerCase();
  if (!/^\p{L}+$/u.test(w)) return escapeRe(w);
  const stem = w.length >= 7 ? w.slice(0, -2) : w.length >= 5 ? w.slice(0, -1) : w;
  return stem.length < w.length ? `${escapeRe(stem)}\\p{L}*` : `${escapeRe(stem)}(?!\\p{L})`;
}

/** Wzmianki o akcie: „poz. 602” i przedmiot aktu („Prawo o ruchu drogowym”, „o podatku dochodowym…”). */
export function actMentionPatterns(act: { eli: string; subject?: string | null; citation?: string | null }): RegExp[] {
  const out: RegExp[] = [];
  if (act.citation) out.push(new RegExp(`(?<!\\d)${escapeRe(act.citation)}(?!\\d)`, 'iu'));
  const m = /^DU\/\d{4}\/(\d+)$/.exec(act.eli);
  if (m) out.push(new RegExp(`poz\\.\\s*${m[1]}(?!\\d)`, 'iu'));
  const words = (act.subject ?? '').split(/\s+/).filter(Boolean).slice(0, 6);
  if (words.length >= 2) out.push(new RegExp(words.map(stemPattern).join('\\s+'), 'iu'));
  return out;
}

/** Wzmianka o szukanej frazie (bez cudzysłowów; „art. 10” nie łapie „art. 100”). */
export function queryMentionPattern(q: string | null): RegExp | null {
  const t = (q ?? '').replace(/"/g, ' ').trim();
  if (!t) return null;
  // SAOS w wynikach z frazą zwraca podświetlone fragmenty, w których bywa „art . 135” – spacja przed kropką
  const body = t
    .split(/\s+/)
    .map((w) => escapeRe(w).replace(/\\([.,;:])/g, '\\s*\\$1'))
    .join('\\s*');
  return new RegExp(`${body}${/\d$/.test(t) ? '(?!\\d)' : ''}`, 'iu');
}

function earliest(text: string, patterns: readonly RegExp[]): RegExp | null {
  let best: { re: RegExp; index: number } | null = null;
  for (const re of patterns) {
    const m = re.exec(text);
    if (m && (!best || m.index < best.index)) best = { re, index: m.index };
  }
  return best?.re ?? null;
}

/** Początek tekstu od „UZASADNIENIE” (albo od początku) – do `maxChars`, uciętego na granicy słowa. */
export function leadFragment(text: string, maxChars = FRAGMENT_MAX_CHARS): string | null {
  const t = text.trim();
  if (!t) return null;
  const u = /uzasadnienie/i.exec(t);
  const from = u ? u.index : 0;
  const rest = t.slice(from);
  const lead = from > 0 ? '…' : '';
  if (lead.length + rest.length <= maxChars) return `${lead}${rest}`;
  const budget = maxChars - lead.length - 1; // miejsce na „…” na końcu
  let to = rest.lastIndexOf(' ', budget);
  if (to < budget / 2) to = budget;
  return `${lead}${rest.slice(0, to).trim()}…`;
}

/**
 * Fragment ≤ 400 znaków: wokół pierwszej wzmianki o frazie `q` (gdy podana), inaczej o akcie („poz. 602”,
 * przedmiot); brak wzmianki → początek uzasadnienia; brak tekstu → null.
 */
export function judgmentFragment(
  textContent: string | null | undefined,
  mentions: { query: RegExp | null; act: readonly RegExp[] },
  maxChars = FRAGMENT_MAX_CHARS,
): string | null {
  const text = htmlToText(textContent ?? '');
  if (!text) return null;
  // mentionFragment bierze `budget` znaków wokół wzmianki + samą wzmiankę + „…” – przycinamy do maxChars
  const around = (re: RegExp): string | null => {
    let f = mentionFragment(text, re, maxChars - 2);
    if (f && f.length > maxChars) f = mentionFragment(text, re, Math.max(40, maxChars - 2 - (f.length - maxChars)));
    if (f && f.length > maxChars) f = `${f.slice(0, maxChars - 1).trimEnd()}…`;
    return f;
  };
  if (mentions.query) {
    const f = around(mentions.query);
    if (f) return f;
  }
  const re = earliest(text, mentions.act);
  if (re) {
    const f = around(re);
    if (f) return f;
  }
  return leadFragment(text, maxChars);
}

export function toCaseLawItem(j: SaosJudgmentBase, mentions: { query: RegExp | null; act: readonly RegExp[] }): CaseLawItem {
  return {
    id: j.id,
    url: saosJudgmentUrl(j.id),
    court_type: j.courtType,
    court_name: courtName(j),
    case_numbers: (j.courtCases ?? []).map((c) => c.caseNumber).filter(Boolean),
    judgment_date: j.judgmentDate,
    judgment_type: j.judgmentType,
    keywords: j.keywords ?? [],
    fragment: judgmentFragment(j.textContent, mentions),
  };
}

// ---------------------------------------------------------------------------
// Pobranie z cache albo z SAOS
// ---------------------------------------------------------------------------

export interface CaseLawCache {
  get(key: string): Promise<{ payload: CaseLawResponse; fetched_at: string } | null>;
  set(key: string, payload: CaseLawResponse): Promise<void>;
}

export interface CaseLawDeps {
  saos: Pick<SaosClient, 'search'>;
  cache?: CaseLawCache;
  now?: () => Date;
}

/** Odpowiedź `law-case-law`. `act` – wiersz katalogu (przedmiot do fragmentów), gdy jest. */
export async function getCaseLaw(
  query: CaseLawQuery,
  act: { saos_code?: string | null; subject?: string | null; display_address?: string | null } | null,
  deps: CaseLawDeps,
): Promise<CaseLawResponse> {
  const now = deps.now ?? (() => new Date());
  const key = cacheKey(query);
  if (deps.cache) {
    const hit = await deps.cache.get(key);
    if (hit && now().getTime() - Date.parse(hit.fetched_at) < CASE_LAW_CACHE_TTL_MS) return hit.payload;
  }
  const citation = celexOf(query.eli) ? euCitation(act?.display_address) : null;
  const journalEntry = act?.saos_code ?? saosCode(query.eli);
  if (!journalEntry && !citation) throw new RangeError(`Brak kodu SAOS dla ${query.eli}`);
  const today = warsawDate(now());
  const params = saosSearchParams(query, citation ? { citation } : { journalEntry: journalEntry! }, today);
  const result = await deps.saos.search(params);
  const mentions = {
    query: queryMentionPattern(query.q),
    act: actMentionPatterns({ eli: query.eli, subject: act?.subject ?? null, citation }),
  };
  const payload: CaseLawResponse = {
    eli: query.eli,
    total: result.info.totalResults,
    page: query.page,
    page_size: CASE_LAW_PAGE_SIZE,
    fetched_at: now().toISOString(),
    source_url: saosSearchUrl(params),
    // judgmentDateTo odcina daty z przyszłości; filtr zostaje na wszelki wypadek
    items: result.items.filter((j) => !j.judgmentDate || j.judgmentDate <= today).map((j) => toCaseLawItem(j, mentions)),
  };
  if (deps.cache) await deps.cache.set(key, payload);
  return payload;
}
