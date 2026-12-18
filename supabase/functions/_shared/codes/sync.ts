/**
 * Synchronizacja jednego kodeksu (warstwy 1–3 z decyzji 001), uruchamiana OFFLINE (scripts/codes-sync.ts):
 *
 *   akt bazowy → najnowszy tekst jednolity → plik PDF (Storage + source_files)
 *   → tekst (source_texts) → struktura (code_versions + code_units, przełączenie is_current).
 *
 * Nie w Edge Function: PDF kodeksu (100–600 stron) przekracza limit 2 s CPU.
 * Logika bez I/O – magazyn, klient ELI, ekstraktor i hash wstrzykiwane (testy na fałszywkach).
 *
 * Idempotencja: ten sam plik (sha256) + ta sama wersja ekstraktora/czyszczenia + ta sama PARSER_VERSION
 * → nic się nie dzieje (status 'unchanged'). Nowa wersja parsera → nowe code_version z tego samego tekstu.
 */

import type { EliClient } from '../eli/client.ts'
import { latestConsolidatedText } from '../eli/map.ts'
import type { EliAct, EliTextType, TextFileRef } from '../eli/types.ts'
import { CLEANER_VERSION, cleanActText, type Footnote, type PageOffset } from '../text/clean.ts'
import { EXTRACTOR, extractPages, type ExtractTextFn, joinRawPages } from '../text/extract.ts'
import type { SourceFileInput, SourceTextInput } from '../queue/process.ts'
import type { CodeCatalogEntry } from './catalog.ts'
import { type CodeUnit, PARSER_VERSION, parseCodeText, type ParseStats } from './parse.ts'
import { PRECLEAN_VERSION, removeIsapStamps } from './preclean.ts'

/**
 * Kolejność plików dla kodeksów: O → T → U (inaczej niż pickBestTextFile w eli/map.ts, która woli U).
 * O to tekst z Dziennika Ustaw (urzędowy), czyszczenie tekstu jest pod niego strojone i zachowuje indeksy
 * górne („22[1]” → 22¹). U (ujednolicony ISAP) gubi indeksy górne („Art. 183c” = 18³ᶜ) i nie jest
 * tekstem urzędowym; T to kopia O ze stemplami ISAP na każdej stronie.
 */
export const CODE_TEXT_TYPE_PREFERENCE: readonly EliTextType[] = ['O', 'T', 'U']

export function pickCodeTextFile(detail: EliAct): TextFileRef | null {
  for (const type of CODE_TEXT_TYPE_PREFERENCE) {
    const file = (detail.texts ?? []).find(
      (t) => t.type === type && typeof t.fileName === 'string' && t.fileName.toLowerCase().endsWith('.pdf'),
    )
    if (file) return { type: file.type, fileName: file.fileName }
  }
  return null
}

/** Wersja czyszczenia zapisywana w source_texts: pliki ISAP (T, U) przechodzą dodatkowo removeIsapStamps. */
export function cleanerVersionFor(type: EliTextType): string {
  return type === 'O' ? CLEANER_VERSION : `${CLEANER_VERSION}+${PRECLEAN_VERSION}`
}

/** Offset linii „Załącznik do obwieszczenia…” w clean_text (jak annexStart z cleanActText). */
export function findAnnexStart(cleanText: string): number | null {
  const m = /(?:^|\n)(Załącznik do obwieszczenia)/.exec(cleanText)
  return m ? m.index + m[0].length - m[1]!.length : null
}

export function eliTextUrl(eli: string, file: TextFileRef): string {
  return `https://api.sejm.gov.pl/eli/acts/${eli}/text/${file.type}/${file.fileName}`
}

// ---------------------------------------------------------------------------

export interface StoredSourceText {
  id: number
  clean_text: string
  page_offsets: PageOffset[] | null
  footnotes: Footnote[]
}

export interface CodeVersionInput {
  code_eli: string
  tj_eli: string
  source_text_id: number
  parser_version: string
  valid_from: string | null
  stats: CodeVersionStats
}

export interface CodeUnitRow {
  ordinal: number
  parent_ordinal: number | null
  unit_type: string
  label: string
  path: string
  text: string
  is_repealed: boolean
  variant: 'future' | null
  content_hash: string
  page_from: number | null
  page_to: number | null
}

export interface CodeVersionStats {
  parse: ParseStats
  /** Ostrzeżenia parsera (do przeglądu), obcięte do 200. */
  warnings: string[]
  warningsTotal: number
  file: { type: EliTextType; fileName: string; sha256: string; sizeBytes: number }
  cleanerVersion: string
  extractor: string
}

export interface CodeSyncStore {
  saveSourceFile(file: SourceFileInput): Promise<number>
  findSourceText(sourceFileId: number, extractor: string, cleanerVersion: string): Promise<StoredSourceText | null>
  /** Zwraca id wiersza source_texts (istniejącego, jeśli ten sam klucz). */
  saveSourceText(text: SourceTextInput): Promise<number>
  findCodeVersion(sourceTextId: number, parserVersion: string): Promise<{ id: number; is_current: boolean } | null>
  /** Atomowo: wersja + jednostki + is_current (RPC save_code_version). Zwraca id wersji. */
  saveCodeVersion(version: CodeVersionInput, units: CodeUnitRow[]): Promise<number>
}

export interface CodeSyncDeps {
  store: CodeSyncStore
  eli: Pick<EliClient, 'getAct' | 'downloadText'>
  extractText: ExtractTextFn
  /** sha256 hex bajtów pliku. */
  sha256: (bytes: Uint8Array) => Promise<string>
  log?: (msg: string) => void
}

export type CodeSyncStatus = 'created' | 'unchanged' | 'made-current'

export interface CodeSyncResult {
  codeEli: string
  tjEli: string
  status: CodeSyncStatus
  codeVersionId: number
  file: TextFileRef
  stats?: ParseStats
  warnings?: number
}

export class CodeSyncError extends Error {}

export function toUnitRow(u: CodeUnit): CodeUnitRow {
  return {
    ordinal: u.ordinal,
    parent_ordinal: u.parentOrdinal,
    unit_type: u.unitType,
    label: u.label,
    path: u.path,
    text: u.text,
    is_repealed: u.isRepealed,
    variant: u.variant,
    content_hash: u.contentHash,
    page_from: u.pageFrom,
    page_to: u.pageTo,
  }
}

/** Data, od której obowiązuje stan prawny tekstu jednolitego. */
export function tjValidFrom(tj: EliAct): string | null {
  return tj.validFrom ?? tj.announcementDate ?? tj.promulgation ?? null
}

export async function syncCode(code: CodeCatalogEntry, deps: CodeSyncDeps): Promise<CodeSyncResult> {
  const log = deps.log ?? (() => {})
  const base = await deps.eli.getAct(code.codeEli)
  const tjEli = latestConsolidatedText(base)
  if (!tjEli) throw new CodeSyncError(`${code.codeEli}: brak „Inf. o tekście jednolitym”`)
  const tj = await deps.eli.getAct(tjEli)
  const file = pickCodeTextFile(tj)
  if (!file) throw new CodeSyncError(`${tjEli}: brak pliku PDF (O/T/U)`)
  log(`${code.shortName}: ${tjEli} plik ${file.type}/${file.fileName}`)

  const bytes = await deps.eli.downloadText(tjEli, file.type, file.fileName)
  const sha256 = await deps.sha256(bytes)
  const sourceFileId = await deps.store.saveSourceFile({
    eli: tjEli,
    text_type: file.type,
    file_name: file.fileName,
    sha256,
    size_bytes: bytes.length,
    content_type: 'application/pdf',
    source_url: eliTextUrl(tjEli, file),
    bytes,
  })

  const cleanerVersion = cleanerVersionFor(file.type)
  let text = await deps.store.findSourceText(sourceFileId, EXTRACTOR, cleanerVersion)
  let annexStart: number | null
  if (text) {
    const existing = await deps.store.findCodeVersion(text.id, PARSER_VERSION)
    if (existing) {
      if (existing.is_current) {
        return { codeEli: code.codeEli, tjEli, status: 'unchanged', codeVersionId: existing.id, file }
      }
      // ta sama treść i parser, ale bieżąca jest inna wersja (np. po ręcznej zmianie) – tylko przełącz
      const id = await deps.store.saveCodeVersion(
        versionInput(code, tjEli, tj, text.id, null, file, sha256, bytes.length, cleanerVersion),
        [],
      )
      return { codeEli: code.codeEli, tjEli, status: 'made-current', codeVersionId: id, file }
    }
    annexStart = findAnnexStart(text.clean_text)
  } else {
    const { pages } = await extractPages(bytes, deps.extractText)
    const input = file.type === 'O' ? pages : removeIsapStamps(pages).pages
    const cleaned = cleanActText(input)
    const id = await deps.store.saveSourceText({
      source_file_id: sourceFileId,
      extractor: EXTRACTOR,
      cleaner_version: cleanerVersion,
      raw_text: joinRawPages(pages),
      clean_text: cleaned.cleanText,
      page_offsets: cleaned.pageOffsets,
      footnotes: cleaned.footnotes,
      warnings: cleaned.warnings,
    })
    text = { id, clean_text: cleaned.cleanText, page_offsets: cleaned.pageOffsets, footnotes: cleaned.footnotes }
    annexStart = cleaned.annexStart
  }

  const parsed = await parseCodeText(text.clean_text, {
    start: annexStart,
    footnotes: text.footnotes,
    pageOffsets: text.page_offsets ?? undefined,
  })
  if (parsed.stats.distinctArticles === 0) {
    throw new CodeSyncError(`${tjEli}: parser nie znalazł artykułów`)
  }
  log(
    `${code.shortName}: ${parsed.stats.distinctArticles} art., ${parsed.units.length} jednostek, ` +
      `${parsed.warnings.length} ostrzeżeń`,
  )

  const id = await deps.store.saveCodeVersion(
    versionInput(code, tjEli, tj, text.id, parsed, file, sha256, bytes.length, cleanerVersion),
    parsed.units.map(toUnitRow),
  )
  return {
    codeEli: code.codeEli,
    tjEli,
    status: 'created',
    codeVersionId: id,
    file,
    stats: parsed.stats,
    warnings: parsed.warnings.length,
  }
}

function versionInput(
  code: CodeCatalogEntry,
  tjEli: string,
  tj: EliAct,
  sourceTextId: number,
  parsed: { stats: ParseStats; warnings: string[] } | null,
  file: TextFileRef,
  sha256: string,
  sizeBytes: number,
  cleanerVersion: string,
): CodeVersionInput {
  return {
    code_eli: code.codeEli,
    tj_eli: tjEli,
    source_text_id: sourceTextId,
    parser_version: PARSER_VERSION,
    valid_from: tjValidFrom(tj),
    stats: {
      // przy samym przełączeniu is_current RPC nie nadpisuje statystyk – wartości tylko formalne
      parse: parsed?.stats ?? ({} as ParseStats),
      warnings: (parsed?.warnings ?? []).slice(0, 200),
      warningsTotal: parsed?.warnings.length ?? 0,
      file: { type: file.type, fileName: file.fileName, sha256, sizeBytes },
      cleanerVersion,
      extractor: EXTRACTOR,
    },
  }
}
