// Orzecznictwo do przepisów kodeksu z SAOS → wiersze explanations (kind 'case_law').
//
// Orzeczenia sądów nie są przedmiotem prawa autorskiego (art. 4 pr. aut.) – wolno pokazać fragment.
// Zapisujemy: link do SAOS + sąd, data, sygnatura i krótki fragment uzasadnienia z odwołaniem do artykułu.
// PURE (bez importów npm i I/O poza wstrzykniętym klientem).

import { saosJudgmentUrl, type SaosClient, type SaosJudgment, type SaosJudgmentBase } from './client.ts'

// ---------------------------------------------------------------------------
// referencedRegulations[].text → ścieżki przepisów (jak w code_units.path)
// ---------------------------------------------------------------------------

const TOKEN_RE = /^(art\.|§|ust\.|pkt|lit\.)\s*(\d+[a-z]*|[a-z]{1,2})(?:\(([0-9a-z]+)\))?\s*/i
const TOKEN_KEY: Record<string, string> = { 'art.': 'art', '§': 'par', 'ust.': 'ust', pkt: 'pkt', 'lit.': 'lit' }

/** Jedna pozycja listy, np. 'art. 22 § 1(1) pkt 2' → 'art=22/par=1^1/pkt=2'; nie do sparsowania → null. */
export function parseRegulationItem(item: string): string | null {
  let rest = item.trim()
  const parts: string[] = []
  while (rest.length > 0) {
    const m = TOKEN_RE.exec(rest)
    if (!m) break
    const key = TOKEN_KEY[m[1]!.toLowerCase()]!
    if (parts.length === 0 && key !== 'art') return null
    parts.push(`${key}=${m[2]!.toLowerCase()}${m[3] ? `^${m[3].toLowerCase()}` : ''}`)
    rest = rest.slice(m[0].length)
  }
  return parts.length > 0 ? parts.join('/') : null
}

/**
 * Lista przepisów z pola text, np. „Ustawa … (Dz. U. z 1974 r. Nr 24, poz. 141 - art. 22; art. 22 § 1(1))”
 * → ['art=22', 'art=22/par=1^1']. Bez duplikatów, w kolejności wystąpienia.
 */
export function parseReferencedPaths(text: string): string[] {
  const start = text.search(/\bart\.\s*\d/i)
  if (start < 0) return []
  const list = text.slice(start).replace(/\)\s*$/, '')
  const out: string[] = []
  for (const item of list.split(';')) {
    const p = parseRegulationItem(item)
    if (p && !out.includes(p)) out.push(p)
  }
  return out
}

/** Ścieżki przepisów danego aktu (rok/pozycja Dziennika aktu bazowego) przywołane w orzeczeniu. */
export function referencedPathsFor(judgment: Pick<SaosJudgment, 'referencedRegulations'>, journalEntry: string): string[] {
  const [year, entry] = journalEntry.split('/').map(Number)
  const out: string[] = []
  for (const r of judgment.referencedRegulations) {
    if (r.journalYear !== year || r.journalEntry !== entry) continue
    for (const p of parseReferencedPaths(r.text)) if (!out.includes(p)) out.push(p)
  }
  return out
}

/** Czy orzeczenie przywołuje artykuł (albo jego część): 'art=22' pasuje do 'art=22' i 'art=22/par=1', nie do 'art=22^1'. */
export function refersToArticle(paths: readonly string[], articlePath: string): boolean {
  return paths.some((p) => p === articlePath || p.startsWith(`${articlePath}/`))
}

// ---------------------------------------------------------------------------
// Fragment tekstu
// ---------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', sect: '§' }

/** HTML orzeczenia → zwykły tekst (bez znaczników, encje zdekodowane, spacje zwinięte). */
export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        return Number.isFinite(code) ? String.fromCodePoint(code) : m
      }
      return ENTITIES[e.toLowerCase()] ?? m
    })
    .replace(/\s+/g, ' ')
    .trim()
}

/** Wzorzec wzmianki o artykule w tekście orzeczenia: 'art=22^1' → „art. 22¹”, „art. 22(1)”, „art. 22 1 ”, „art. 22 ze zn. 1”. */
export function articleMentionRe(articlePath: string): RegExp {
  const m = /^art=(\d+)([a-z]*)(?:\^([0-9a-z]+))?/.exec(articlePath)
  if (!m) throw new RangeError(`Nie artykuł: ${articlePath}`)
  const [, num, letters, sup] = m
  const base = `art\\.?\\s*${num}${letters}`
  if (!sup) return new RegExp(`${base}(?![0-9a-z¹²³⁴⁵⁶⁷⁸⁹⁰(]|\\s+\\d+\\s*(?:§|kp|k\\.p\\.|kc|kk)\\b)`, 'i')
  const supChars: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' }
  const supText = [...sup].map((c) => supChars[c] ?? c).join('')
  return new RegExp(`${base}(?:${supText}|\\(${sup}\\)|\\s+${sup}\\b|\\s*(?:ze\\s+zn\\.?|ze\\s+znakiem|indeks)\\s*${sup}\\b)`, 'i')
}

/** Krótki fragment wokół pierwszej wzmianki o artykule (po słowach, z „…”); brak wzmianki → null. */
export function mentionFragment(text: string, mention: RegExp, maxChars = 400): string | null {
  const m = mention.exec(text)
  if (!m) return null
  const half = Math.floor(maxChars / 2)
  let from = Math.max(0, m.index - half)
  let to = Math.min(text.length, m.index + m[0].length + half)
  if (from > 0) from = text.indexOf(' ', from) + 1 || from
  if (to < text.length) {
    const sp = text.lastIndexOf(' ', to)
    if (sp > m.index + m[0].length) to = sp
  }
  return `${from > 0 ? '…' : ''}${text.slice(from, to).trim()}${to < text.length ? '…' : ''}`
}

// ---------------------------------------------------------------------------
// Wiersze explanations
// ---------------------------------------------------------------------------

const COURT_TYPE_NAMES: Record<string, string> = {
  SUPREME: 'Sąd Najwyższy',
  CONSTITUTIONAL_TRIBUNAL: 'Trybunał Konstytucyjny',
  NATIONAL_APPEAL_CHAMBER: 'Krajowa Izba Odwoławcza',
  ADMINISTRATIVE: 'Sąd administracyjny',
}

const JUDGMENT_TYPE_NAMES: Record<string, string> = {
  SENTENCE: 'Wyrok',
  DECISION: 'Postanowienie',
  RESOLUTION: 'Uchwała',
  REASONS: 'Uzasadnienie',
  REGULATION: 'Zarządzenie',
}

export function courtName(j: Pick<SaosJudgmentBase, 'division' | 'courtType'>): string {
  return j.division?.court?.name ?? COURT_TYPE_NAMES[j.courtType] ?? 'Sąd'
}

export interface CaseLawDetails {
  saos_id: number
  court: string
  court_type: string
  judgment_type: string
  judgment_date: string
  case_numbers: string[]
  /** Przepisy tego kodeksu przywołane w orzeczeniu (ścieżki), np. ['art=22', 'art=22/par=1']. */
  referenced_paths: string[]
  keywords: string[]
}

export interface CaseLawRow {
  code_eli: string
  path: string
  content_hash: string
  kind: 'case_law'
  /** 'Wyrok – Sąd Okręgowy Warszawa-Praga w Warszawie, 2026-11-26, VII Pa 49/26' */
  title: string
  /** Fragment orzeczenia z odwołaniem do artykułu (tekst urzędowy – bez praw autorskich). */
  content: string | null
  source_url: string
  details: CaseLawDetails
}

export function toCaseLawRow(
  target: { codeEli: string; articlePath: string; contentHash: string },
  j: SaosJudgment,
  referencedPaths: string[],
  fragment: string | null,
): CaseLawRow {
  const court = courtName(j)
  const cases = j.courtCases.map((c) => c.caseNumber)
  const type = JUDGMENT_TYPE_NAMES[j.judgmentType] ?? 'Orzeczenie'
  return {
    code_eli: target.codeEli,
    path: target.articlePath,
    content_hash: target.contentHash,
    kind: 'case_law',
    title: [`${type} – ${court}`, j.judgmentDate, cases.join(', ')].filter(Boolean).join(', '),
    content: fragment,
    source_url: saosJudgmentUrl(j.id),
    details: {
      saos_id: j.id,
      court,
      court_type: j.courtType,
      judgment_type: j.judgmentType,
      judgment_date: j.judgmentDate,
      case_numbers: cases,
      referenced_paths: referencedPaths.filter((p) => refersToArticle([p], target.articlePath)),
      keywords: j.keywords ?? [],
    },
  }
}

// ---------------------------------------------------------------------------
// Wyszukanie orzeczeń dla artykułu
// ---------------------------------------------------------------------------

export interface FindCaseLawOptions {
  codeEli: string
  /** SAOS lawJournalEntryCode aktu bazowego, np. '1974/141'. */
  journalEntry: string
  /** 'art=22' albo 'art=22^1' (orzeczenia wiążemy z artykułem, nie z §). */
  articlePath: string
  contentHash: string
  /** Ile orzeczeń zapisać (najnowsze najpierw). */
  limit: number
  /** Ile szczegółów orzeczeń najwyżej pobrać (każde = 1 zapytanie). Domyślnie 4 × limit. */
  maxDetails?: number
  /** Pomijane URL-e (już zapisane). */
  skipUrls?: ReadonlySet<string>
  /** Dzisiejsza data yyyy-mm-dd – odrzucamy daty z przyszłości (błędy w danych SAOS). */
  today: string
  /** Przerwa między zapytaniami (grzeczność wobec SAOS). */
  delay?: () => Promise<void>
}

export async function findCaseLaw(client: Pick<SaosClient, 'search' | 'getJudgment'>, o: FindCaseLawOptions): Promise<CaseLawRow[]> {
  const m = /^art=(\d+[a-z]*)/.exec(o.articlePath)
  if (!m || o.articlePath.includes('/') || o.articlePath.includes('@')) {
    throw new RangeError(`Orzecznictwo wiążemy z artykułem: ${o.articlePath}`)
  }
  const maxDetails = o.maxDetails ?? o.limit * 4
  const mention = articleMentionRe(o.articlePath)
  const rows: CaseLawRow[] = []
  let fetched = 0

  for (let page = 0; rows.length < o.limit && fetched < maxDetails && page < 5; page++) {
    await o.delay?.()
    const result = await client.search(searchParams(o.journalEntry, m[1]!, page))
    if (result.items.length === 0) break
    for (const item of result.items) {
      if (rows.length >= o.limit || fetched >= maxDetails) break
      if (!item.judgmentDate || item.judgmentDate > o.today) continue
      if (o.skipUrls?.has(saosJudgmentUrl(item.id))) continue
      await o.delay?.()
      const j = await client.getJudgment(item.id)
      fetched++
      const paths = referencedPathsFor(j, o.journalEntry)
      if (!refersToArticle(paths, o.articlePath)) continue
      const fragment = mentionFragment(htmlToText(j.textContent ?? ''), mention)
      rows.push(toCaseLawRow(o, j, paths, fragment))
    }
  }
  return rows
}

function searchParams(journalEntry: string, articleNumber: string, page: number) {
  return {
    lawJournalEntryCode: journalEntry,
    // fraza z numerem bazowym (bez indeksu górnego) – zapis indeksów w orzeczeniach jest różny;
    // właściwe dopasowanie robi referencedRegulations w szczegółach
    all: `"art. ${articleNumber}"`,
    pageSize: 20,
    pageNumber: page,
    sortingField: 'JUDGMENT_DATE' as const,
    sortingDirection: 'DESC' as const,
  }
}
