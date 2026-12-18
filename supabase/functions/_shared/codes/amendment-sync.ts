/**
 * Synchronizacja „Nowelizacji po tekście jednolitym” kodeksu → public.code_amendments.
 *
 * Dla bieżącego tekstu jednolitego (code_versions.is_current) czyta z API ELI listę aktów zmieniających,
 * które nie są jeszcze w tekście jednolitym (references['Nowelizacje po tekście jednolitym']), pobiera ich
 * tekst (ta sama ścieżka PDF → Storage → source_texts co kolejka) i rozpoznaje zmieniane artykuły
 * (amendments.ts). Bez AI. Uruchamiane offline: `npm run codes:amendments`.
 */

import type { EliClient } from '../eli/client.ts'
import type { EliAct } from '../eli/types.ts'
import { loadActText, type QueueDeps } from '../queue/process.ts'
import { type AmendmentOp, parseCodeAmendments, resolveArticles } from './amendments.ts'
import type { CodeCatalogEntry } from './catalog.ts'

/** Zmiana parsera = ponowne przetworzenie zapisanych wierszy. */
export const AMENDMENT_PARSER_VERSION = 'amend@1'

export interface CurrentCodeVersion {
  tj_eli: string
  /** Numer artykułu (jak w ścieżce po 'art=') → bieżąca treść. */
  articles: Map<string, string>
}

export interface CodeAmendmentRow {
  code_eli: string
  tj_eli: string
  act_eli: string
  act_title: string
  act_date: string | null
  announcement_date: string | null
  entry_into_force: string | null
  articles: { article: string; op: AmendmentOp; resolved: boolean }[]
  status: 'parsed' | 'not_found' | 'no_text'
  parser_version: string
  source_url: string
}

export interface AmendmentStore {
  currentVersion(codeEli: string): Promise<CurrentCodeVersion | null>
  /** Zapisane wiersze kodeksu: act_eli → (tj_eli, parser_version, status). */
  existing(codeEli: string): Promise<Map<string, { tj_eli: string; parser_version: string; status: string }>>
  upsert(row: CodeAmendmentRow): Promise<void>
}

export interface AmendmentSyncDeps {
  store: AmendmentStore
  eli: Pick<EliClient, 'getAct'>
  /** Do pobrania i wyciągnięcia tekstu aktu zmieniającego (bez limitu rozmiaru PDF – skrypt offline). */
  queue: QueueDeps
  log?: (msg: string) => void
}

export interface AmendmentSyncResult {
  code: string
  tjEli: string | null
  listed: number
  processed: number
  skipped: number
  failed: number
}

const NOVELISATIONS = 'Nowelizacje po tekście jednolitym'

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e))

export async function syncCodeAmendments(
  code: CodeCatalogEntry,
  deps: AmendmentSyncDeps,
  opts: { force?: boolean } = {},
): Promise<AmendmentSyncResult> {
  const log = deps.log ?? (() => {})
  const result: AmendmentSyncResult = { code: code.shortName, tjEli: null, listed: 0, processed: 0, skipped: 0, failed: 0 }
  const version = await deps.store.currentVersion(code.codeEli)
  if (!version) {
    log(`${code.shortName}: brak bieżącej wersji kodeksu w bazie (najpierw codes:sync)`)
    return result
  }
  result.tjEli = version.tj_eli

  const tj = await deps.eli.getAct(version.tj_eli)
  const list = tj.references?.[NOVELISATIONS] ?? []
  result.listed = list.length
  const saved = await deps.store.existing(code.codeEli)

  for (const ref of list) {
    const prev = saved.get(ref.id)
    if (
      !opts.force &&
      prev &&
      prev.tj_eli === version.tj_eli &&
      prev.parser_version === AMENDMENT_PARSER_VERSION &&
      prev.status !== 'no_text'
    ) {
      result.skipped++
      continue
    }
    try {
      const act: EliAct = await deps.eli.getAct(ref.id)
      const text = await loadActText({ eli: ref.id, title: act.title ?? '', raw: act }, deps.queue)
      const row: CodeAmendmentRow = {
        code_eli: code.codeEli,
        tj_eli: version.tj_eli,
        act_eli: ref.id,
        act_title: act.title ?? ref.id,
        act_date: ref.date ?? null,
        announcement_date: act.announcementDate ?? null,
        entry_into_force: act.entryIntoForce ?? null,
        articles: [],
        status: 'no_text',
        parser_version: AMENDMENT_PARSER_VERSION,
        source_url: `https://api.sejm.gov.pl/eli/acts/${ref.id}`,
      }
      if (typeof text === 'string') {
        const parsed = parseCodeAmendments(text, code.name)
        row.status = parsed.found ? 'parsed' : 'not_found'
        row.articles = resolveArticles(parsed.articles, version.articles)
      }
      await deps.store.upsert(row)
      result.processed++
      const arts = row.articles.map((a) => `${a.op === 'change' ? '' : `${a.op}:`}${a.article}${a.resolved ? '' : '?'}`)
      log(`  ${ref.id} [${row.status}] ${row.entry_into_force ?? '—'}: ${arts.join(', ') || '—'}`)
    } catch (e) {
      result.failed++
      log(`  ${ref.id}: BŁĄD ${errorMessage(e)}`)
    }
  }
  return result
}
