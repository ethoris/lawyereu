// Obsługa żądania objaśnienia: walidacja → przepis z bieżącej wersji kodeksu → cache → limit → generacja → zapis.
// Bez I/O – magazyn i generator wstrzykiwane (testy na atrapach, bez prawdziwych wywołań API).

import { findCode } from '../codes/catalog.ts'
import { isContentPath, pathToCitation } from '../codes/path.ts'
import { isapUrl } from '../eli/map.ts'
import {
  AI_LABEL,
  type ExplainInput,
  type ExplanationOutput,
  ExplanationRefusedError,
  type GeneratedExplanation,
  MAX_PROVISION_CHARS,
} from './explain.ts'

/** Domyślne limity nowych generacji na dobę (Europe/Warsaw). Trafienia w cache są bez limitu. */
export const DEFAULT_USER_DAILY_LIMIT = 20
export const DEFAULT_GLOBAL_DAILY_LIMIT = 500

const CONTENT_TYPES = new Set(['art', 'par', 'ust', 'pkt', 'lit', 'tiret'])

export interface StoredUnit {
  id: number
  unit_type: string
  label: string
  path: string
  text: string
  is_repealed: boolean
  variant: 'future' | null
  content_hash: string
}

export interface ProvisionContext {
  unit: StoredUnit
  version: { tj_eli: string; valid_from: string | null }
  /** Przodkowie od najbliższego (np. §, artykuł, rozdział, dział). */
  ancestors: Pick<StoredUnit, 'unit_type' | 'label' | 'text' | 'path'>[]
}

export interface StoredExplanation {
  content: string
  details: ExplanationDetails
  model: string | null
  generated_at: string
}

/** explanations.details dla kind 'ai'. */
export interface ExplanationDetails extends ExplanationOutput {
  citation: string
  tj_eli: string
  valid_from: string | null
  context_truncated: boolean
  usage?: GeneratedExplanation['usage']
}

export interface NewExplanationRow {
  code_eli: string
  path: string
  content_hash: string
  kind: 'ai'
  title: string
  content: string
  details: ExplanationDetails
  source_url: string | null
  model: string
  prompt_version: string
}

export interface ExplainStore {
  /** Jednostka z bieżącej wersji kodeksu (code_versions.is_current) + przodkowie; brak → null. */
  getProvision(codeEli: string, path: string): Promise<ProvisionContext | null>
  findExplanation(codeEli: string, path: string, contentHash: string, promptVersion: string): Promise<StoredExplanation | null>
  /** true = zużyto jednostkę limitu; false = limit użytkownika lub globalny wyczerpany. */
  consumeQuota(userId: string, userLimit: number, globalLimit: number): Promise<boolean>
  refundQuota(userId: string): Promise<void>
  /** Wstawia; gdy równoległe żądanie zdążyło zapisać to samo – zwraca zapisane. */
  saveExplanation(row: NewExplanationRow): Promise<StoredExplanation>
}

export interface ExplainDeps {
  store: ExplainStore
  generate: (input: ExplainInput) => Promise<GeneratedExplanation>
  promptVersion: string
  userDailyLimit?: number
  globalDailyLimit?: number
  log?: (msg: string) => void
}

export interface ExplainRequest {
  code_eli: string
  path: string
}

export interface ExplainResponse {
  code_eli: string
  path: string
  /** 'art. 22¹ § 1' */
  citation: string
  code_name: string
  kind: 'ai'
  /** Etykieta do pokazania przy objaśnieniu – zawsze, w całości. */
  disclaimer: string
  /** Tekst przepisu w ISAP (tekst jednolity, na którym oparto objaśnienie). */
  isap_url: string | null
  content_hash: string
  summary: string
  key_points: string[]
  terms: { term: string; meaning: string }[]
  references: string[]
  source: { tj_eli: string; valid_from: string | null }
  model: string | null
  generated_at: string
  cached: boolean
}

export class ExplainError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'ExplainError'
    this.status = status
    this.code = code
  }
}

/** 'DU/2026/1245' → 'WDU20260001245' (adres ISAP; dla aktów od 2012 r., bez numeru Dziennika). */
export function isapAddressFromEli(eli: string): string | null {
  const m = /^(DU|MP)\/(\d{4})\/(\d{1,4})$/.exec(eli)
  if (!m || Number(m[2]) < 2012) return null
  return `W${m[1]}${m[2]}000${m[3]!.padStart(4, '0')}`
}

/** 'DU/2026/1245' → 'Dz.U. 2026 poz. 1245'. */
export function displayAddress(eli: string): string {
  const m = /^(DU|MP)\/(\d{4})\/(\d+)$/.exec(eli)
  if (!m) return eli
  return `${m[1] === 'DU' ? 'Dz.U.' : 'M.P.'} ${m[2]} poz. ${m[3]}`
}

export function parseExplainRequest(body: unknown): ExplainRequest {
  const b = (body ?? {}) as Record<string, unknown>
  const codeEli = typeof b.code_eli === 'string' ? b.code_eli.trim() : ''
  const path = typeof b.path === 'string' ? b.path.trim() : ''
  const code = findCode(codeEli)
  if (!code || code.codeEli !== codeEli.toUpperCase()) {
    throw new ExplainError(400, 'bad_code', 'Nieznany kodeks (code_eli, np. „DU/1974/141”)')
  }
  if (!isContentPath(path)) {
    throw new ExplainError(400, 'bad_path', 'Nieprawidłowa ścieżka przepisu (path, np. „art=22/par=1”)')
  }
  return { code_eli: code.codeEli, path }
}

function toResponse(
  req: ExplainRequest,
  codeName: string,
  ctx: ProvisionContext,
  stored: StoredExplanation,
  cached: boolean,
): ExplainResponse {
  const d = stored.details
  return {
    code_eli: req.code_eli,
    path: req.path,
    citation: pathToCitation(req.path),
    code_name: codeName,
    kind: 'ai',
    disclaimer: AI_LABEL,
    isap_url: isapUrl(isapAddressFromEli(ctx.version.tj_eli)),
    content_hash: ctx.unit.content_hash,
    summary: d.summary ?? stored.content,
    key_points: d.key_points ?? [],
    terms: d.terms ?? [],
    references: d.references ?? [],
    source: { tj_eli: d.tj_eli ?? ctx.version.tj_eli, valid_from: d.valid_from ?? ctx.version.valid_from },
    model: stored.model,
    generated_at: stored.generated_at,
    cached,
  }
}

export function buildExplainInput(codeName: string, codeEli: string, ctx: ProvisionContext): ExplainInput {
  const headings = ctx.ancestors
    .filter((a) => !CONTENT_TYPES.has(a.unit_type))
    .map((a) => `${a.label}${a.text ? ` ${a.text}` : ''}`)
    .reverse()
  const article = ctx.unit.unit_type === 'art' ? null : ctx.ancestors.find((a) => a.unit_type === 'art') ?? null
  return {
    codeName,
    codeEli,
    tjEli: ctx.version.tj_eli,
    tjDisplay: displayAddress(ctx.version.tj_eli),
    validFrom: ctx.version.valid_from,
    citation: pathToCitation(ctx.unit.path),
    text: ctx.unit.text,
    headings,
    articleText: article?.text ?? null,
    isFutureVersion: ctx.unit.path.includes('@future'),
  }
}

export async function explainProvision(userId: string, req: ExplainRequest, deps: ExplainDeps): Promise<ExplainResponse> {
  const code = findCode(req.code_eli)
  if (!code) throw new ExplainError(400, 'bad_code', 'Nieznany kodeks')

  const ctx = await deps.store.getProvision(req.code_eli, req.path)
  if (!ctx) throw new ExplainError(404, 'not_found', `Brak przepisu ${pathToCitation(req.path)} w bieżącym tekście kodeksu`)
  if (!CONTENT_TYPES.has(ctx.unit.unit_type)) {
    throw new ExplainError(400, 'bad_path', 'Objaśniamy artykuły i ich części, nie tytuły działów')
  }
  if (ctx.unit.is_repealed) throw new ExplainError(422, 'repealed', 'Przepis jest uchylony – nie ma czego objaśniać')
  if (ctx.unit.text.length > MAX_PROVISION_CHARS) {
    throw new ExplainError(422, 'too_long', 'Przepis jest zbyt długi na objaśnienie w całości – wybierz jego część')
  }

  const cached = await deps.store.findExplanation(req.code_eli, req.path, ctx.unit.content_hash, deps.promptVersion)
  if (cached) return toResponse(req, code.name, ctx, cached, true)

  const allowed = await deps.store.consumeQuota(
    userId,
    deps.userDailyLimit ?? DEFAULT_USER_DAILY_LIMIT,
    deps.globalDailyLimit ?? DEFAULT_GLOBAL_DAILY_LIMIT,
  )
  if (!allowed) {
    throw new ExplainError(429, 'daily_limit', 'Dzienny limit nowych objaśnień został wyczerpany – spróbuj jutro')
  }

  const input = buildExplainInput(code.name, code.codeEli, ctx)
  let generated: GeneratedExplanation
  try {
    generated = await deps.generate(input)
  } catch (e) {
    await deps.store.refundQuota(userId).catch(() => {})
    if (e instanceof ExplanationRefusedError) {
      throw new ExplainError(422, 'refused', 'Nie udało się przygotować objaśnienia tego przepisu')
    }
    throw e
  }

  const { model, promptVersion, contextTruncated, usage, summary, key_points, terms, references } = generated
  const stored = await deps.store.saveExplanation({
    code_eli: req.code_eli,
    path: req.path,
    content_hash: ctx.unit.content_hash,
    kind: 'ai',
    title: `${input.citation} – ${code.name}`,
    content: summary,
    details: {
      summary,
      key_points,
      terms,
      references,
      citation: input.citation,
      tj_eli: ctx.version.tj_eli,
      valid_from: ctx.version.valid_from,
      context_truncated: contextTruncated,
      usage,
    },
    source_url: isapUrl(isapAddressFromEli(ctx.version.tj_eli)),
    model,
    prompt_version: promptVersion,
  })
  deps.log?.(`explain ${req.code_eli} ${req.path}: ${model}, in ${usage.inputTokens} out ${usage.outputTokens}`)
  return toResponse(req, code.name, ctx, stored, false)
}
