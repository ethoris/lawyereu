/**
 * Parser of consolidated texts of codes (warstwa 3 z decyzji 001): `clean_text` -> flat list of units.
 *
 * PURE module: no npm imports, no Node/Deno APIs except the Web Crypto default for hashing
 * (globalThis.crypto.subtle – available in Deno and Node ≥ 19). Same input + same PARSER_VERSION =
 * same output. Bump PARSER_VERSION whenever the output for any input can change (it is part of the
 * unique key of `code_versions`).
 *
 * Input: `cleanText` from `cleanActText` (one paragraph / unit per line) – for a tekst jednolity the
 * part from `annexStart` ("Załącznik do obwieszczenia…") is parsed; the announcement itself is skipped.
 *
 * Output (one row per unit, parents before children, `ordinal` = position in the list):
 *  - headings: czesc, ksiega, tytul, dzial, rozdzial, oddzial – label "DZIAŁ DRUGI", text = title,
 *    path = chain of headings, e.g. "dzial=DRUGI/rozdzial=I" (headings repeat across the code),
 *  - content: art, par (§), ust, pkt, lit, tiret – path from the article down, e.g. "art=22^1/par=1/pkt=2"
 *    (superscript index as "^"; articles are unique in a code, so headings are not part of the path).
 *
 * Text of a content unit = its FULL text including all descendants (lines joined with "\n"), starting
 * with its own label ("Art. 22. § 1. Przez…", "§ 1. Przez…", "2) …"). An article row therefore holds
 * the whole article – what the app shows and what the AI explanation is generated from.
 *
 * content_hash = sha256 (hex) of the unit text after removing footnote references ("¹⁴⁾") and
 * collapsing whitespace. Footnote numbers change in every new tekst jednolity, the wording does not –
 * so the hash changes only when the wording of the unit (or of any of its descendants) changes, and an
 * explanation keyed by (code_eli, path, content_hash) survives a new consolidated text.
 * Headings: hash of "label\ntitle".
 *
 * Special cases:
 *  - provisions printed in two versions (KP 2026: art. 18³ᵈ, 18³ᵉ, 94³ – current + future): the first
 *    occurrence keeps the plain path, the next one gets the suffix "@future" (e.g. "art=94^3@future")
 *    and `variant: 'future'`; the footnote "W tym brzmieniu obowiązuje do wejścia w życie zmiany…" of
 *    the first one confirms the order (warning when it is missing),
 *  - ranges "Art. 266–280." / "§ 2–4. (uchylone)" -> one unit, path "art=266-280",
 *  - older PDFs without superscripts ("Art. 221." = 22¹, "§ 11." = 1¹) – see numbers.ts resolveFlattened,
 *    enabled automatically when no article label in the text has a superscript,
 *  - "(uchylony)", "(uchylona)", "(uchylone)" … -> is_repealed; a heading whose title says "uchylony"
 *    as well; an article with no text and no children (e.g. "Art. 266–280." with "(uchylone)" moved to
 *    a footnote) too,
 *  - "– część wspólna" after a list belongs to the unit that owns the list, a dash line after an item
 *    ending with ":" is a tiret.
 */

import type { Footnote, PageOffset } from '../text/clean.ts'
import {
  compareNumbers,
  fromSuperscript,
  numberToLabel,
  parseRange,
  parseSingle,
  rangeToLabel,
  rangeToPath,
  resolveFlattened,
  SUP_CHARS,
  SUP_PAREN,
  type UnitNumber,
  type UnitNumberRange,
} from './numbers.ts'

export const PARSER_VERSION = 'codes-parser@1.0.0'

export type HeadingType = 'czesc' | 'ksiega' | 'tytul' | 'dzial' | 'rozdzial' | 'oddzial'
export type ContentType = 'art' | 'par' | 'ust' | 'pkt' | 'lit' | 'tiret'
/** Same values as the check constraint on code_units.unit_type. */
export type UnitType = HeadingType | ContentType

export interface CodeUnit {
  /** Position in the list (0-based) – also `code_units.ordinal`. */
  ordinal: number
  /** `ordinal` of the parent unit (null for top-level headings / articles outside headings). */
  parentOrdinal: number | null
  unitType: UnitType
  /** "Art. 22¹", "§ 1²", "ust. 2", "pkt 3", "lit. a", "tiret 1", "DZIAŁ DRUGI". */
  label: string
  path: string
  text: string
  isRepealed: boolean
  /** 'future' = second printed version of a provision that is not yet in force. */
  variant: 'future' | null
  contentHash: string
  /** Offsets in the full cleanText. */
  start: number
  end: number
  pageFrom: number | null
  pageTo: number | null
}

export interface ParseOptions {
  /** Offset in cleanText where the code starts (`annexStart` of cleanActText). null/undefined = 0. */
  start?: number | null
  /** Footnotes of the text (cleanActText) – used to confirm the order of two-version provisions. */
  footnotes?: readonly Footnote[]
  /** Page offsets (cleanActText) – used for page_from / page_to. */
  pageOffsets?: readonly PageOffset[]
  /** Superscripts lost in the PDF ("Art. 221." = 22¹). Default 'auto'. */
  flattenedSuperscripts?: 'auto' | boolean
  /** sha256 hex of a string. Default: Web Crypto. */
  sha256?: (text: string) => Promise<string>
}

export interface ParseStats {
  units: number
  byType: Partial<Record<UnitType, number>>
  articles: number
  /** Distinct article paths without variants. */
  distinctArticles: number
  repealedArticles: number
  variants: number
  flattenedSuperscripts: boolean
  /** Lines before the first heading / article that were skipped (title of the act, preamble). */
  skippedLines: number
  /** Lines between articles that look like unnumbered headings (not stored as units). */
  unnumberedHeadings: number
  /** Units split off a line where the cleaner glued them to the previous paragraph. */
  gluedSplits: number
  /** Footnote texts left in the body by the cleaner, dropped. */
  leftoverFootnotes: number
}

export interface ParseResult {
  parserVersion: string
  units: CodeUnit[]
  warnings: string[]
  stats: ParseStats
}

// ---------------------------------------------------------------------------
// Patterns
// ---------------------------------------------------------------------------

const SUP = `[${SUP_CHARS}]`
const REF = `(?:${SUP}+${SUP_PAREN})?`
const NUMP = `\\d+[a-z]*${SUP}*`
const RANGE = `${NUMP}(?:[–-]${NUMP})?`
const LETP = `[a-z]{1,2}${SUP}*`

/**
 * Footnote reference right after a unit label: converted by the cleaner ("¹¹⁾") or – when the cleaner
 * did not find the footnote text (older PDFs) – raw ("89)"), only for Art. and § where "N.89)" cannot be
 * anything else.
 */
const LABEL_REF = `(?:${SUP}+${SUP_PAREN}|\\d{1,3}\\)(?=\\s))?`
const ART_RE = new RegExp(`^Art\\. (${RANGE})\\.(${LABEL_REF})(?:\\s+(.*))?$`)
const PAR_RE = new RegExp(`^§ (${RANGE})\\.(${LABEL_REF})(?:\\s+(.*))?$`)
/**
 * A unit glued into the previous paragraph by the cleaner (its line did not end a sentence, or the
 * footnote reference after the label was not recognised): "…w § 3. § 4¹.⁷³⁾ Pracownicy…",
 * "…wynagrodzenia. Art. 188¹.⁸⁹⁾ § 1. …". "§" only after ".", ";" or ":"; "Art." (capitalised – in-text
 * references are lower case) anywhere; the label must be followed by an upper-case letter, "(" or "§".
 */
const GLUED_RE = new RegExp(
  `(?:(?<=(?:[.;:]|\\((?:uchylon\\p{L}*|utracił\\p{L}* moc|pominięt\\p{L}*)\\))${LABEL_REF}) (?=§ )|(?<=\\S) (?=Art\\. ))` +
    `(?:Art\\.|§) ${RANGE}\\.${LABEL_REF}(?= [\\p{Lu}(§„]| \\d{1,3}\\) \\p{Lu}|$)`,
  'gu',
)
/** Left part of a line that is only a unit label ("Art. 31." before "§ 1. …") – not a glued unit. */
const LABEL_ONLY_RE = new RegExp(`^(?:Art\\.|§) ${RANGE}\\.(?:${SUP}+${SUP_PAREN}|\\d{1,3}\\))?$`)
/**
 * Footnote text left in the body by the cleaner ("85) W brzmieniu ustalonym przez art. 1 pkt 40…",
 * "90) Obecnie ministrem właściwym…"): numbered like a point, but starts with an upper-case letter
 * (points in codes start lower case) and its number jumps far ahead of the current list.
 */
const LEFTOVER_FOOTNOTE_RE = /^\d{1,3}\) \p{Lu}/u
const UST_RE = new RegExp(`^(${NUMP})\\.(${REF})\\s+(.*)$`)
const PKT_RE = new RegExp(`^(${RANGE})\\)(${LABEL_REF})\\s+(.*)$`)
const LIT_RE = new RegExp(`^(${LETP}(?:[–-]${LETP})?)\\)(${REF})\\s+(.*)$`)
const TIRET_RE = /^[–—] (.*)$/
const HEADING_RE = new RegExp(
  `^(CZĘŚĆ|Część|KSIĘGA|Księga|TYTUŁ|Tytuł|DZIAŁ|Dział|ROZDZIAŁ|Rozdział|ODDZIAŁ|Oddział) (\\S+?)(${REF})$`,
)
/** "Załącznik nr 1 do ustawy" – end of the code text (attachments are not parsed). */
const ANNEX_RE = /^(?:Załącznik|ZAŁĄCZNIK)(?: (?:nr|NR) \d+[a-z]?)?(?: (?:do|DO) [^.]{0,100})?$/
const FOOTNOTE_REF_RE = new RegExp(`(${SUP}+)${SUP_PAREN}`, 'g')
const REPEALED_RE =
  /^\((?:uchylon[aeyi]|uchyleni|pominięt[aeyi]|skreślon[aeyi]|utracił[aoy]? moc|utraciły moc|wygasł[aoy]?|wygasły)\)\.?$/
/** Heading title that is only a note in parentheses: "(uchylony)", "(zawierający art. 19–21 – uchylony)". */
const REPEALED_TITLE_RE = /^\((?:[^()]*\s)?uchylon[ya]?\)$|^\([^()]*–\s*uchylon[ya]?\)$/
const ROMAN_RE = new RegExp(`^[IVXLC]+[a-z]{0,3}${SUP}*$`)
const ARABIC_RE = new RegExp(`^\\d+[a-z]{0,3}${SUP}*$`)
const ORDINAL_WORD_RE =
  /^(?:PIERWSZ|DRUG|TRZECI|CZWART|PIĄT|SZÓST|SIÓDM|ÓSM|DZIEWIĄT|DZIESIĄT|JEDENAST|DWUNAST|TRZYNAST|CZTERNAST|PIĘTNAST|SZESNAST|SIEDEMNAST|OSIEMNAST|DZIEWIĘTNAST|DWUDZIEST)/
const FUTURE_VERSION_FOOTNOTE_RE = /W tym brzmieniu obowiązuje do (?:dnia )?wejścia w życie zmiany/

const HEADING_TYPES: Readonly<Record<string, HeadingType>> = {
  CZĘŚĆ: 'czesc',
  KSIĘGA: 'ksiega',
  TYTUŁ: 'tytul',
  DZIAŁ: 'dzial',
  ROZDZIAŁ: 'rozdzial',
  ODDZIAŁ: 'oddzial',
}
const HEADING_RANK: Readonly<Record<HeadingType, number>> = {
  czesc: 1,
  ksiega: 2,
  tytul: 3,
  dzial: 4,
  rozdzial: 5,
  oddzial: 6,
}
/** Depth of content units in the open chain. */
const LEVEL: Readonly<Record<ContentType, number>> = { art: 0, par: 1, ust: 1, pkt: 2, lit: 3, tiret: 4 }

// ---------------------------------------------------------------------------
// Parser state
// ---------------------------------------------------------------------------

interface Draft {
  unit: CodeUnit
  lines: string[]
  /** Own text after the label of the first line (for "(uchylony)" detection). */
  ownRest: string
  /** Footnote labels referenced right after the unit label. */
  labelRefs: string[]
  /** Last number of child units per type (flattened superscript resolution, monotonicity). */
  lastChild: Partial<Record<ContentType, UnitNumber>>
  childCount: number
  tiretCount: number
  title: string | null
}

interface LineInfo {
  text: string
  start: number
  end: number
}

function stripRefs(s: string): string {
  return s.replace(FOOTNOTE_REF_RE, '')
}

function refLabels(ref: string): string[] {
  return [...ref.matchAll(FOOTNOTE_REF_RE)].map((m) => fromSuperscript(m[1] ?? ''))
}

/** Printed designation -> path value: "IIa" -> "IIa", "1¹" -> "1^1", "a–c" -> "a-c". */
function toPathValue(printed: string): string {
  return printed.replace(/–/g, '-').replace(new RegExp(`${SUP}+`, 'g'), (run) => `^${fromSuperscript(run)}`)
}

function isOrdinalDesignation(d: string): boolean {
  return ROMAN_RE.test(d) || ARABIC_RE.test(d) || ORDINAL_WORD_RE.test(d)
}

/** Default sha256 – Web Crypto (Deno, Node ≥ 19, browsers). */
export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** Text that is hashed: footnote refs removed, whitespace collapsed. */
export function hashInput(unit: Pick<CodeUnit, 'unitType' | 'label' | 'text'>): string {
  const body = unit.unitType in HEADING_RANK ? `${unit.label}\n${unit.text}` : unit.text
  return stripRefs(body)
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l !== '')
    .join('\n')
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function parseCodeText(cleanText: string, opts: ParseOptions = {}): Promise<ParseResult> {
  const result = parseCodeTextSync(cleanText, opts)
  const hash = opts.sha256 ?? sha256Hex
  for (const u of result.units) u.contentHash = await hash(hashInput(u))
  return result
}

/** Everything except content hashes (`contentHash` = ''). */
export function parseCodeTextSync(cleanText: string, opts: ParseOptions = {}): ParseResult {
  const begin = opts.start ?? 0
  const lines: LineInfo[] = []
  {
    let pos = begin
    const body = cleanText.slice(begin)
    for (const text of body.split('\n')) {
      lines.push({ text, start: pos, end: pos + text.length })
      pos += text.length + 1
    }
  }

  const flattened =
    opts.flattenedSuperscripts === undefined || opts.flattenedSuperscripts === 'auto'
      ? !lines.some((l) => {
          const m = ART_RE.exec(l.text)
          return m !== null && new RegExp(SUP).test(m[1] ?? '')
        })
      : opts.flattenedSuperscripts

  const footnoteText = new Map((opts.footnotes ?? []).map((f) => [f.label, f.text]))
  const warnings: string[] = []
  const units: CodeUnit[] = []
  const drafts: Draft[] = []
  const usedPaths = new Set<string>()
  const headings: Draft[] = [] // open headings, outermost first
  let chain: Draft[] = [] // open content units, art first
  let lastArt: UnitNumber | null = null
  const firstByPath = new Map<string, Draft>()
  const unconfirmedVariants: string[] = []
  let started = false
  let skippedLines = 0
  let pendingTitle: Draft | null = null
  let unnumberedHeadings = 0
  let gluedSplits = 0
  let leftoverFootnotes = 0
  const unnumberedSamples: string[] = []
  const nonMonotonic: string[] = []

  const newDraft = (
    unitType: UnitType,
    label: string,
    path: string,
    parent: Draft | null,
    line: LineInfo,
    text: string,
    ownRest: string,
    labelRefs: string[],
    variant: 'future' | null = null,
  ): Draft => {
    let unique = path
    for (let i = 2; usedPaths.has(unique); i++) unique = `${path}~${i}`
    if (unique !== path) warnings.push(`Powtórzona ścieżka ${path} (linia: „${line.text.slice(0, 60)}”) – zapisano jako ${unique}`)
    usedPaths.add(unique)
    const unit: CodeUnit = {
      ordinal: units.length,
      parentOrdinal: parent?.unit.ordinal ?? null,
      unitType,
      label,
      path: unique,
      text: '',
      isRepealed: false,
      variant,
      contentHash: '',
      start: line.start,
      end: line.end,
      pageFrom: null,
      pageTo: null,
    }
    units.push(unit)
    const d: Draft = { unit, lines: [text], ownRest, labelRefs, lastChild: {}, childCount: 0, tiretCount: 0, title: null }
    drafts.push(d)
    if (parent) parent.childCount++
    return d
  }

  const appendToChain = (text: string, line: LineInfo, upTo = chain.length): void => {
    for (let i = 0; i < upTo; i++) {
      const d = chain[i] as Draft
      d.lines.push(text)
      d.unit.end = line.end
    }
  }

  const closeChain = (level: number): void => {
    chain = chain.filter((d) => LEVEL[d.unit.unitType as ContentType] < level)
  }

  const container = (level: number): Draft | null => {
    for (let i = chain.length - 1; i >= 0; i--) {
      const d = chain[i] as Draft
      if (LEVEL[d.unit.unitType as ContentType] < level) return d
    }
    return null
  }

  /** Resolves a printed number against the previous sibling (flattened superscripts). */
  const resolveNumber = (printed: string, prev: UnitNumber | null): UnitNumberRange | null => {
    const range = parseRange(printed)
    if (!range) return null
    if (flattened && range.to === null) {
      const r = resolveFlattened(printed, prev)
      if (r) return { from: r, to: null }
    }
    return range
  }

  const checkOrder = (what: string, prev: UnitNumber | undefined | null, cur: UnitNumber): void => {
    if (prev && compareNumbers(cur, prev) <= 0 && nonMonotonic.length < 50) {
      nonMonotonic.push(`${what} ${numberToLabel(cur)} po ${numberToLabel(prev)}`)
    }
  }

  /** Opens a par/ust/pkt/lit unit for `rest` text (which starts with the unit label). */
  /**
   * A unit printed twice (current + future version, e.g. KP art. 94³, art. 18³ᵃ § 2): the second one
   * gets "@future" appended to its path. Confirmed by the footnote of the first occurrence
   * ("W tym brzmieniu obowiązuje do wejścia w życie zmiany…"); without it – a warning.
   */
  const variantPath = (path: string, label: string): { path: string; variant: 'future' | null } => {
    const first = firstByPath.get(path)
    if (!first) return { path, variant: null }
    const confirmed = first.labelRefs.some((l) => FUTURE_VERSION_FOOTNOTE_RE.test(footnoteText.get(l) ?? ''))
    if (!confirmed) {
      unconfirmedVariants.push(`${first.unit.path} (${label})`)
    }
    return { path: `${path}@future`, variant: 'future' }
  }

  const openContent = (
    type: 'par' | 'ust' | 'pkt' | 'lit',
    printed: string,
    ref: string,
    own: string,
    line: LineInfo,
    parent: Draft,
  ): { draft: Draft; canonical: string } | null => {
    let num: UnitNumberRange | null
    if (type === 'lit') {
      num = null
    } else {
      num = resolveNumber(printed, parent.lastChild[type] ?? null)
      if (!num) return null
    }
    const sep = type === 'pkt' || type === 'lit' ? ')' : '.'
    const printedCanon = num ? rangeToLabel(num) : printed
    const prefix = type === 'par' ? `§ ${printedCanon}${sep}` : `${printedCanon}${sep}`
    const canonical = `${prefix}${ref}${own ? ` ${own}` : ''}`
    const pathVal = num ? rangeToPath(num) : toPathValue(printed)
    const labelPrefix = { par: '§ ', ust: 'ust. ', pkt: 'pkt ', lit: 'lit. ' }[type]
    const label = `${labelPrefix}${printedCanon}`
    const v = variantPath(`${parent.unit.path}/${type}=${pathVal}`, label)
    if (num && v.variant === null) {
      checkOrder(`${parent.unit.label}: ${labelPrefix.trim()}`, parent.lastChild[type], num.from)
      parent.lastChild[type] = num.to ?? num.from
    }
    const draft = newDraft(type, label, v.path, parent, line, canonical, own, refLabels(ref), v.variant)
    if (v.variant === null) firstByPath.set(v.path, draft)
    return { draft, canonical }
  }

  const closeHeadingsFrom = (rank: number): void => {
    while (headings.length > 0 && HEADING_RANK[(headings[headings.length - 1] as Draft).unit.unitType as HeadingType] >= rank) {
      headings.pop()
    }
  }

  const isArtOrHeading = (text: string | undefined): boolean =>
    text !== undefined && (ART_RE.test(text) || HEADING_RE.test(text))

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li] as LineInfo
    let text = line.text
    if (text === '') continue

    if (started || ART_RE.test(text)) {
      const glued = [...text.matchAll(GLUED_RE)].find((m) => m.index > 0 && !LABEL_ONLY_RE.test(text.slice(0, m.index)))
      if (glued) {
        const cut = glued.index
        lines.splice(li + 1, 0, { text: text.slice(cut + 1), start: line.start + cut + 1, end: line.end })
        text = text.slice(0, cut)
        line.text = text
        line.end = line.start + cut
        gluedSplits++
      }
    }

    const heading = HEADING_RE.exec(text)
    const art = heading ? null : ART_RE.exec(text)

    if (!started) {
      if (!heading && !art) {
        skippedLines++
        continue
      }
      started = true
    } else if (ANNEX_RE.test(text)) {
      warnings.push(`Koniec tekstu kodeksu na linii „${text.slice(0, 60)}” (załącznik) – dalsza część pominięta.`)
      break
    }

    // --- headings
    if (heading) {
      const designation = heading[2] ?? ''
      if (pendingTitle !== null && !isOrdinalDesignation(designation)) {
        // "KSIĘGA PIERWSZA" + "CZĘŚĆ OGÓLNA" – the second line is the title of the first
        pendingTitle.title = text
        pendingTitle.lines = [text]
        pendingTitle.unit.end = line.end
        pendingTitle = null
        continue
      }
      const type = HEADING_TYPES[(heading[1] ?? '').toUpperCase()] as HeadingType
      closeHeadingsFrom(HEADING_RANK[type])
      chain = []
      const parent = headings[headings.length - 1] ?? null
      const pathVal = toPathValue(designation)
      const path = `${parent ? `${parent.unit.path}/` : ''}${type}=${pathVal}`
      const d = newDraft(type, stripRefs(text), path, parent, line, '', '', [])
      d.lines = []
      headings.push(d)
      pendingTitle = d
      continue
    }

    // --- articles
    if (art) {
      pendingTitle = null
      chain = []
      const printed = art[1] ?? ''
      const ref = art[2] ?? ''
      let rest = art[3] ?? ''
      // "Art. 266–280.98) 98) Na podstawie…" – raw footnote ref followed by the footnote text itself
      if (/^\d{1,3}\)$/.test(ref) && rest.startsWith(`${ref} `)) {
        leftoverFootnotes++
        rest = ''
      }
      const num = resolveNumber(printed, lastArt)
      if (!num) {
        warnings.push(`Nie rozpoznano numeru artykułu: „${text.slice(0, 60)}”`)
        continue
      }
      const label = `Art. ${rangeToLabel(num)}`
      const { path, variant } = variantPath(`art=${rangeToPath(num)}`, label)
      if (variant === null) {
        checkOrder('Art.', lastArt, num.from)
        lastArt = num.to ?? num.from
      }
      const parent = headings[headings.length - 1] ?? null

      // inline first child: "Art. 22. § 1. …" / "Art. 40. 1. …"
      const par = PAR_RE.exec(rest)
      const ust = par ? null : UST_RE.exec(rest)
      const ustOk = ust !== null && parseSingle(ust[1] ?? '')?.digits === 1
      const own = par || ustOk ? '' : rest
      const artLine = `${label}.${ref}${rest ? ` ${rest}` : ''}`
      const d = newDraft('art', label, path, parent, line, artLine, own, refLabels(ref), variant)
      if (variant === null) firstByPath.set(path, d)
      chain = [d]
      if (par) {
        const opened = openContent('par', par[1] ?? '', par[2] ?? '', par[3] ?? '', line, d)
        if (opened) {
          d.lines = [`${label}.${ref} ${opened.canonical}`]
          chain.push(opened.draft)
        }
      } else if (ust && ustOk) {
        const opened = openContent('ust', ust[1] ?? '', ust[2] ?? '', ust[3] ?? '', line, d)
        if (opened) chain.push(opened.draft)
      }
      continue
    }

    if (!started) continue

    // --- heading title
    if (pendingTitle !== null) {
      pendingTitle.title = text
      pendingTitle.lines = [text]
      pendingTitle.unit.end = line.end
      pendingTitle = null
      continue
    }

    if (chain.length === 0) {
      // between a heading and the first article – an unnumbered sub-heading or stray text
      unnumberedHeadings++
      if (unnumberedSamples.length < 10) unnumberedSamples.push(text.slice(0, 80))
      continue
    }

    const artDraft = chain[0] as Draft

    // --- paragraphs (§)
    const par = PAR_RE.exec(text)
    if (par) {
      closeChain(LEVEL.par)
      const opened = openContent('par', par[1] ?? '', par[2] ?? '', par[3] ?? '', line, artDraft)
      if (opened) {
        // ancestors get the canonical line (flattened superscripts restored in the label)
        appendToChain(opened.canonical, line)
        chain.push(opened.draft)
        continue
      }
    }

    // --- ust. – only in articles divided into ustępy, numbered in sequence
    const ust = UST_RE.exec(text)
    if (ust && !par) {
      const prev = artDraft.lastChild.ust
      const n = flattened ? resolveFlattened(ust[1] ?? '', prev ?? null) : parseSingle(ust[1] ?? '')
      let plausible = false
      if (n !== null && artDraft.lastChild.par === undefined) {
        plausible =
          prev === undefined
            ? n.digits === 1 && artDraft.childCount === 0
            : compareNumbers(n, prev) > 0 && n.digits <= prev.digits + 15
      }
      if (plausible) {
        closeChain(LEVEL.ust)
        const opened = openContent('ust', ust[1] ?? '', ust[2] ?? '', ust[3] ?? '', line, artDraft)
        if (opened) {
          appendToChain(opened.canonical, line)
          chain.push(opened.draft)
          continue
        }
      }
    }

    // --- pkt
    const pkt = PKT_RE.exec(text)
    if (pkt && LEFTOVER_FOOTNOTE_RE.test(text)) {
      const prev = (container(LEVEL.pkt) ?? artDraft).lastChild.pkt
      const n = parseSingle(pkt[1] ?? '')
      if (n !== null && (prev === undefined ? n.digits > 3 : n.digits > prev.digits + 3)) {
        leftoverFootnotes++
        continue
      }
    }
    if (pkt) {
      closeChain(LEVEL.pkt)
      const parent = container(LEVEL.pkt) as Draft
      const opened = openContent('pkt', pkt[1] ?? '', pkt[2] ?? '', pkt[3] ?? '', line, parent)
      if (opened) {
        appendToChain(opened.canonical, line)
        chain.push(opened.draft)
        continue
      }
    }

    // --- lit.
    const lit = LIT_RE.exec(text)
    if (lit) {
      closeChain(LEVEL.lit)
      const parent = container(LEVEL.lit) as Draft
      const opened = openContent('lit', lit[1] ?? '', lit[2] ?? '', lit[3] ?? '', line, parent)
      if (opened) {
        appendToChain(opened.canonical, line)
        chain.push(opened.draft)
        continue
      }
    }

    // --- tiret / część wspólna
    const tiret = TIRET_RE.exec(text)
    if (tiret) {
      const deepest = chain[chain.length - 1] as Draft
      const deepestType = deepest.unit.unitType
      const ownText = stripRefs(deepest.lines.join(' ')).trim()
      const isTiret =
        ((deepestType === 'lit' || deepestType === 'pkt') && ownText.endsWith(':')) ||
        (deepestType === 'tiret' && !ownText.endsWith('.'))
      if (isTiret) {
        if (deepestType === 'tiret') closeChain(LEVEL.tiret)
        const parent = chain[chain.length - 1] as Draft
        appendToChain(text, line)
        parent.tiretCount++
        const n = parent.tiretCount
        const d = newDraft('tiret', `tiret ${n}`, `${parent.unit.path}/tiret=${n}`, parent, line, text, tiret[1] ?? '', [])
        chain.push(d)
        continue
      }
      // część wspólna – closes the deepest list
      if (LEVEL[deepestType as ContentType] >= LEVEL.pkt) closeChain(LEVEL[deepestType as ContentType])
      appendToChain(text, line)
      continue
    }

    // --- unnumbered heading between articles ("Przepisy ogólne" before the next article)
    const next = lines[li + 1]?.text
    const bare = stripRefs(text).trim()
    if (
      isArtOrHeading(next) &&
      bare.length <= 120 &&
      /^\p{Lu}/u.test(bare) &&
      !/[.;:,!?”")]$/.test(bare)
    ) {
      unnumberedHeadings++
      if (unnumberedSamples.length < 10) unnumberedSamples.push(bare.slice(0, 80))
      chain = []
      continue
    }

    // --- continuation of the current unit
    appendToChain(text, line)
  }

  // --- finalize
  for (const d of drafts) {
    const u = d.unit
    if (u.unitType in HEADING_RANK) {
      u.text = d.title ?? ''
      u.isRepealed = d.title !== null && REPEALED_TITLE_RE.test(d.title)
    } else {
      u.text = d.lines.join('\n')
      const own = stripRefs(d.ownRest).trim()
      u.isRepealed = REPEALED_RE.test(own) || (u.unitType === 'art' && own === '' && d.childCount === 0)
    }
  }
  if (opts.pageOffsets && opts.pageOffsets.length > 0) {
    const pages = opts.pageOffsets
    const pageAt = (offset: number): number | null => {
      let lo = 0
      let hi = pages.length - 1
      let found: number | null = null
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        const p = pages[mid] as PageOffset
        if (p.start <= offset) {
          found = p.page
          lo = mid + 1
        } else {
          hi = mid - 1
        }
      }
      return found
    }
    for (const u of units) {
      u.pageFrom = pageAt(u.start)
      u.pageTo = pageAt(Math.max(u.start, u.end - 1))
    }
  }

  if (nonMonotonic.length > 0) {
    warnings.push(`Nieciągła numeracja (${nonMonotonic.length}): ${nonMonotonic.slice(0, 10).join('; ')}`)
  }
  if (unconfirmedVariants.length > 0) {
    warnings.push(
      `${unconfirmedVariants.length} jednostek wydrukowanych dwukrotnie bez przypisu „W tym brzmieniu obowiązuje do wejścia w życie zmiany” – drugie wystąpienie zapisano jako wariant „future”: ${unconfirmedVariants.slice(0, 10).join('; ')}`,
    )
  }
  if (leftoverFootnotes > 0) {
    warnings.push(`${leftoverFootnotes} linii wyglądających na tekst przypisu („N) W brzmieniu…”) pominięto.`)
  }
  if (unnumberedHeadings > 0) {
    warnings.push(
      `${unnumberedHeadings} linii poza artykułami (nienumerowane nagłówki?) pominięto: ${unnumberedSamples.join(' | ')}`,
    )
  }
  for (const d of drafts) {
    if (d.unit.unitType === 'art' && d.unit.text.replace(/^Art\. \S+/, '').trim() === '' && !d.unit.isRepealed) {
      warnings.push(`Artykuł bez treści: ${d.unit.label}`)
    }
  }

  const byType: Partial<Record<UnitType, number>> = {}
  for (const u of units) byType[u.unitType] = (byType[u.unitType] ?? 0) + 1
  const arts = units.filter((u) => u.unitType === 'art')
  return {
    parserVersion: PARSER_VERSION,
    units,
    warnings,
    stats: {
      units: units.length,
      byType,
      articles: arts.length,
      distinctArticles: arts.filter((a) => a.variant === null).length,
      repealedArticles: arts.filter((a) => a.isRepealed).length,
      variants: units.filter((u) => u.variant !== null).length,
      flattenedSuperscripts: flattened,
      skippedLines,
      unnumberedHeadings,
      gluedSplits,
      leftoverFootnotes,
    },
  }
}
