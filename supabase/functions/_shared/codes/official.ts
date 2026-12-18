/**
 * Oficjalne objaśnienia przepisów (warstwa „Oficjalne objaśnienia” pod artykułem kodeksu).
 *
 * Źródło: ręcznie zweryfikowana lista linków do materiałów URZĘDOWYCH (data/official/explanations.json) –
 * strony urzędów nie mają API. CLAUDE.md: link + tytuł + krótki opis; materiały urzędowe nie są chronione
 * prawem autorskim (art. 4 pr. aut.), więc opis to dosłowny lead ze strony urzędu. Komentarzy z LEX/Legalis,
 * kancelarii ani prasy tu nie ma – walidacja przepuszcza tylko domeny urzędowe.
 *
 * PURE module.
 */

import { findCode } from './catalog.ts'

export interface OfficialEntry {
  /** Slug kodeksu: 'kp', 'kc', … */
  code: string
  /** Numer artykułu jak w ścieżce po 'art=': '152', '94^3', '182^1a'. */
  article: string
  title: string
  publisher: string
  url: string
  /** Dosłowny lead ze strony urzędu (≤ 300 znaków) albo null. */
  lead: string | null
  checked_at: string
}

export interface OfficialRow {
  code_eli: string
  path: string
  content_hash: string
  kind: 'official'
  title: string
  content: string | null
  source_url: string
  details: { publisher: string; checked_at: string }
}

const OFFICIAL_HOSTS = new Set(['zus.pl', 'www.zus.pl', 'sn.pl', 'www.sn.pl'])

/** Domeny urzędowe: *.gov.pl (ministerstwa, PIP, RPO, UOKiK, biznes.gov.pl…), ZUS, Sąd Najwyższy. */
export function isOfficialUrl(url: string): boolean {
  let host: string
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:') return false
    host = u.hostname.toLowerCase()
  } catch {
    return false
  }
  return host === 'gov.pl' || host.endsWith('.gov.pl') || OFFICIAL_HOSTS.has(host)
}

/** Sprawdza wpis; zwraca listę problemów (pusta = poprawny). */
export function validateEntry(e: Partial<OfficialEntry>): string[] {
  const problems: string[] = []
  if (!e.code || !findCode(e.code)) problems.push(`nieznany kodeks '${e.code}'`)
  if (!e.article || !/^\d+[a-z]{0,3}(?:\^\d+[a-z]{0,3})?$/.test(e.article)) problems.push(`zły numer artykułu '${e.article}'`)
  if (!e.title?.trim()) problems.push('brak tytułu')
  if (!e.publisher?.trim()) problems.push('brak wydawcy')
  if (!e.url || !isOfficialUrl(e.url)) problems.push(`adres spoza domen urzędowych: ${e.url}`)
  if (e.lead != null && e.lead.length > 300) problems.push('lead dłuższy niż 300 znaków')
  return problems
}

/**
 * Wpisy → wiersze explanations. `articleHash(codeEli, path)` zwraca content_hash artykułu bieżącej wersji
 * kodeksu albo null, gdy artykułu nie ma (wpis jest wtedy pomijany i zgłaszany).
 */
export function toOfficialRows(
  entries: readonly OfficialEntry[],
  articleHash: (codeEli: string, path: string) => string | null,
): { rows: OfficialRow[]; skipped: { entry: OfficialEntry; reason: string }[] } {
  const rows: OfficialRow[] = []
  const skipped: { entry: OfficialEntry; reason: string }[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    const problems = validateEntry(entry)
    if (problems.length > 0) {
      skipped.push({ entry, reason: problems.join('; ') })
      continue
    }
    const code = findCode(entry.code)!
    const path = `art=${entry.article}`
    const hash = articleHash(code.codeEli, path)
    if (hash === null) {
      skipped.push({ entry, reason: `brak ${path} w bieżącej wersji ${code.shortName}` })
      continue
    }
    const key = `${code.codeEli}|${path}|${entry.url}`
    if (seen.has(key)) continue
    seen.add(key)
    rows.push({
      code_eli: code.codeEli,
      path,
      content_hash: hash,
      kind: 'official',
      title: entry.title.trim(),
      content: entry.lead?.trim() || null,
      source_url: entry.url,
      details: { publisher: entry.publisher.trim(), checked_at: entry.checked_at },
    })
  }
  return { rows, skipped }
}
