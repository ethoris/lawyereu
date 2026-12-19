/**
 * Cleaning of text extracted from PDFs of Polish legal acts (Dziennik Ustaw / Monitor Polski).
 *
 * Warstwa 2 z decyzji 001 (docs/decyzje/001-teksty-aktow-z-pdf.md): raw per-page text from the
 * PDF extractor (unpdf / PDF.js) -> `clean_text` + `page_offsets` (+ footnotes, warnings).
 *
 * PURE module: no npm imports, no Node/Deno APIs. Same input + same CLEANER_VERSION = same output.
 * Bump CLEANER_VERSION whenever the output for any input can change (it is part of the unique key
 * of `source_texts`, so a new version triggers re-cleaning instead of overwriting old rows).
 *
 * Pipeline:
 *  1. whitespace / character normalisation per line (NFC, NBSP, soft hyphens, zero-width chars),
 *  2. removal of running page headers ("Dziennik Ustaw – 5 – Poz. 1245") and bare page numbers,
 *  3. footnote extraction (bottom of page, "N) Text…" referenced in the page body by a glued "N)"),
 *  4. footnote references in the body -> superscript ("pracy1)" -> "pracy¹⁾"),
 *  5. superscript indices of unit numbers: "22[1]" -> "22¹", "18[3a]" -> "18³ᵃ",
 *  6. letter-spaced headings ("US T AW A" -> "USTAWA"),
 *  7. joining lines into paragraphs: hyphenation merge, soft wraps -> space, structural starts
 *     (Art., §, points, headings …) -> newline. Pages are joined into one text.
 *
 * Output format of `cleanText`: one paragraph / structural unit per line ("\n" separated),
 * single spaces, no empty lines.
 */

export const CLEANER_VERSION = 'clean@1.2.0'

export interface PageOffset {
  /** 1-based page number. */
  page: number
  /** Offset (UTF-16 code units, JS string index) of the first character taken from this page. */
  start: number
  /** Offset just after the last character taken from this page (`start === end` for empty pages). */
  end: number
}

export interface Footnote {
  /** Footnote label as printed: "1", "14", "a". */
  label: string
  /** Page (1-based) where the footnote starts. */
  page: number
  /** All pages the footnote text spans. */
  pages: number[]
  /** Footnote text, unwrapped; inner numbered lists are kept one item per line. */
  text: string
}

export interface CleanOptions {
  /** Remove running headers and bare page numbers. Default: true. */
  removePageHeaders?: boolean
  /** Move footnotes from the page bottoms to `footnotes`. Default: true. */
  extractFootnotes?: boolean
  /** Convert "22[1]" to "22¹" and glued footnote refs to "¹⁾". Default: true. */
  normalizeSuperscripts?: boolean
  /** Join wrapped lines into paragraphs (incl. merging hyphenated words). Default: true. */
  unwrapLines?: boolean
}

export interface CleanStats {
  pages: number
  headersRemoved: number
  pageNumbersRemoved: number
  footnotes: number
  footnoteRefsConverted: number
  superscriptsConverted: number
  /** "wykony-" + "wania" -> "wykonywania". */
  hyphenationsMerged: number
  /** "cywilno-" + "prawny" kept as "cywilno-prawny" (compound hyphen at line end). */
  compoundHyphensKept: number
  /** Lines that look like a unit start ("§ 2.", "8.", "1)") but were joined as a soft wrap. */
  unitLikeLinesJoined: number
}

export interface CleanResult {
  cleanText: string
  pageOffsets: PageOffset[]
  footnotes: Footnote[]
  warnings: string[]
  stats: CleanStats
  /** Offset of the "Załącznik do obwieszczenia…" line (consolidated texts), otherwise null. */
  annexStart: number | null
}

// ---------------------------------------------------------------------------
// Character tables and patterns
// ---------------------------------------------------------------------------

const SUPERSCRIPT_MAP: Readonly<Record<string, string>> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ',
  m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ',
  z: 'ᶻ',
}

/** Characters produced by the superscript conversion (for use inside regex character classes). */
const SUP = Object.values(SUPERSCRIPT_MAP).join('')
/** Closing parenthesis of footnote references ("¹⁾"). */
const SUP_PAREN = '⁾'

/** "Dziennik Ustaw – 5 – Poz. 1245", "Monitor Polski – 3 – Poz. 12". */
const PAGE_HEADER_RE = /^(?:Dziennik Ustaw|Monitor Polski)\s*[–—-]\s*\d+\s*[–—-]\s*Poz\.\s*\d+\s*$/i
/** Masthead of the first page; each line is kept as its own paragraph. */
const MASTHEAD_RE = /^(?:DZIENNIK USTAW|MONITOR POLSKI|RZECZYPOSPOLITEJ POLSKIEJ|Warszawa, dnia .+ r\.|Poz\. \d+)$/
/** Names of act types; letter-spaced in the PDF ("US T AW A"). */
const ACT_TYPE_WORDS = [
  'USTAWA', 'OBWIESZCZENIE', 'ROZPORZĄDZENIE', 'UCHWAŁA', 'ZARZĄDZENIE', 'POSTANOWIENIE',
  'KOMUNIKAT', 'DECYZJA', 'UMOWA', 'KONWENCJA', 'PROTOKÓŁ', 'OŚWIADCZENIE', 'POROZUMIENIE',
  'REGULAMIN', 'STATUT', 'ZAŁĄCZNIK', 'ANEKS', 'WYROK',
]
const ACT_TYPE_SET = new Set(ACT_TYPE_WORDS)
/** "z dnia 26 czerwca 1974 r." alone on a line (act header). */
const DATE_LINE_RE = /^z dnia \d{1,2} \S+ \d{4} r\.$/
/** "DZIAŁ DRUGI", "Rozdział IIb", "Oddział 3", "TYTUŁ I", "KSIĘGA PIERWSZA". */
const HEADING_RE =
  /^(?:DZIAŁ|Dział|ROZDZIAŁ|Rozdział|ODDZIAŁ|Oddział|TYTUŁ|Tytuł|KSIĘGA|Księga|CZĘŚĆ|Część)(?: (?:[IVXLC]+[a-z]{0,3}|\d+[a-z]{0,3}|[A-ZĄĆĘŁŃÓŚŹŻ]+)){1,3}$/
const SIGNATURE_RE =
  /^(?:Prezydent Rzeczypospolitej Polskiej|Marszałek Sejmu(?: Rzeczypospolitej Polskiej)?|Prezes Rady Ministrów|Minister [^:]{1,120}|Przewodnicząc[ya] [^:]{1,120}|Wiceprezes Rady Ministrów[^:]{0,120}):\s/
const ANNEX_RE = /^(?:Załącznik|ZAŁĄCZNIK)\b/
/** Legal basis of a regulation – always its own paragraph after the title. */
const LEGAL_BASIS_RE = /^Na podstawie\b/
/**
 * Footnote reference after an upper-case issuer heading, separated by a space:
 * "MINISTRA ZDROWIA 1)", "M IN I S TR A ZD RO WI A 1)" (footnote 1: "Minister Zdrowia kieruje działem…").
 */
const HEADING_REF_RE = /^([\p{Lu}][\p{Lu} ,]*[\p{Lu}]) ?(\d{1,2})\)$/u
/** Words of issuer names (genitive), used to split letter-spaced headings: "M IN I S TR A" -> "MINISTRA". */
const ISSUER_WORDS = [
  'PREZYDENTA', 'RZECZYPOSPOLITEJ', 'POLSKIEJ', 'MARSZAŁKA', 'SEJMU', 'SENATU', 'PREZESA', 'RADY', 'MINISTRÓW',
  'MINISTRA', 'WICEPREZESA', 'SPRAW', 'WEWNĘTRZNYCH', 'ZAGRANICZNYCH', 'ADMINISTRACJI', 'ROLNICTWA', 'ROZWOJU',
  'WSI', 'FINANSÓW', 'GOSPODARKI', 'ZDROWIA', 'RODZINY', 'PRACY', 'POLITYKI', 'SPOŁECZNEJ', 'OBRONY',
  'NARODOWEJ', 'KULTURY', 'DZIEDZICTWA', 'NARODOWEGO', 'SPRAWIEDLIWOŚCI', 'INFRASTRUKTURY', 'KLIMATU',
  'ŚRODOWISKA', 'EDUKACJI', 'NAUKI', 'SZKOLNICTWA', 'WYŻSZEGO', 'CYFRYZACJI', 'AKTYWÓW', 'PAŃSTWOWYCH',
  'SPORTU', 'TURYSTYKI', 'TECHNOLOGII', 'FUNDUSZY', 'REGIONALNEJ', 'ENERGII', 'PRZEMYSŁU', 'MORSKIEJ',
  'ŻEGLUGI', 'ŚRÓDLĄDOWEJ', 'BANKU', 'POLSKIEGO', 'URZĘDU', 'KOMISJI', 'NADZORU', 'FINANSOWEGO',
  'REGULACJI', 'ENERGETYKI', 'KOMUNIKACJI', 'ELEKTRONICZNEJ', 'GŁÓWNEGO', 'INSPEKTORA', 'PAŃSTWOWEJ',
  'WYBORCZEJ', 'KRAJOWEJ', 'KRAJOWEGO', 'SĄDOWNICTWA', 'TRYBUNAŁU', 'KONSTYTUCYJNEGO', 'SĄDU', 'NAJWYŻSZEGO',
  'PIERWSZEGO', 'ZARZĄDU', 'FUNDUSZU', 'BIURA', 'WYBORCZEGO', 'SZEFA', 'KANCELARII', 'STATYSTYCZNEGO',
  'OCHRONY', 'KONKURENCJI', 'KONSUMENTÓW', 'DANYCH', 'OSOBOWYCH', 'TRANSPORTU', 'BUDOWNICTWA', 'ROZWOJOWYCH',
  'MIENIA', 'SKARBU', 'PAŃSTWA', 'POLITYKI', 'MIESZKANIOWEJ', 'GEODEZJI', 'KARTOGRAFII', 'LOTNICTWA',
  'CYWILNEGO', 'ŁĄCZNOŚCI', 'ZAMÓWIEŃ', 'PUBLICZNYCH', 'PATENTOWEGO', 'RZECZNIKA', 'PRAW', 'OBYWATELSKICH',
  'DZIECKA', 'PACJENTA', 'I', 'W', 'Z', 'DO', 'ORAZ', 'ZA',
]
const PREAMBLE_RE = /^Preambuła\b/

/** Optional opening quote of an amended provision quoted in an amending act. */
const Q = '„?'
/** Optional superscript index + optional footnote reference after a unit number. */
const IDX = `[${SUP}]*`
const REF = `(?:[${SUP}]+${SUP_PAREN})?`
/** Unit number with optional letters and superscript, optionally a range: "22", "49a", "18³ᵈ", "266–280". */
const NUM = (more: string): string =>
  `\\d\\d${more}[a-z]{0,4}${IDX}(?:[–-]\\d\\d${more}[a-z]{0,4}${IDX})?`
const LET = `[a-z]{1,2}${IDX}(?:[–-][a-z]{1,2}${IDX})?`
/** "Art. 22.", "Art. 22¹.", "„Art. 49a.", "Art. 18³ᵈ.¹¹⁾", "Art. 266–280." – always starts a new paragraph. */
const ART_START_RE = new RegExp(`^${Q}Art\\. ${NUM('*')}\\.${REF}(?:\\s|$)`)
/** "§ 1.", "§ 1¹.", "§ 2.⁵⁾", "§ 2–4." */
const PAR_START_RE = new RegExp(`^${Q}§ ${NUM('*')}\\.${REF}(?:\\s|$)`)
/** "2. " (ustęp) */
const UST_START_RE = new RegExp(`^${Q}${NUM('{0,2}')}\\.${REF}\\s`)
/** "1) ", "6)¹⁴⁾ ", "12a) ", "1–3) " (punkt) */
const PKT_START_RE = new RegExp(`^${Q}${NUM('{0,2}')}\\)${REF}\\s`)
/** "a) ", "ab) " (litera) */
const LIT_START_RE = new RegExp(`^${Q}${LET}\\)${REF}\\s`)
/** "– które…" (część wspólna / tiret) – in DU typesetting a dash never starts a wrapped line. */
const DASH_START_RE = /^[–—] /

/** Line ending that closes a sentence or a list item (checked after stripping footnote refs). */
const TERMINAL_END_RE = /[.;:,]$/
/** Conjunctions ending a list item ("…albo" / "2) …"). Only valid before points/letters. */
const LIST_CONJ_END_RE = /(?:^|\s)(?:albo|lub|oraz|i|a|bądź|ani|czy|a następnie)$/
/** "(uchylony)", "(uchylona)", "(pominięty)", "(utracił moc)" … */
const REPEALED_END_RE = /\((?:uchylon[aey]|uchyleni|pominięt[aey]|skreślon[aey]|utracił[aoy]? moc|wygasł[aoy]?)\)$/
/** Abbreviations after which "." does not end a sentence (lower-cased last token). */
const ABBREVIATIONS = new Set([
  'poz.', 'art.', 'ust.', 'pkt.', 'lit.', 'zm.', 'późn.', 'dz.', 'u.', 'urz.', 'nr.', 'str.', 'tj.',
  't.j.', 'np.', 'm.in.', 'ww.', 'tzw.', 'zob.', 'ok.', 'tys.', 'godz.', 'sygn.', 'dyr.', 'pt.', 'al.',
  'ul.', 'im.', 'św.', 'por.', 'jw.', 'tzn.', 'tj', 'z.', 'w.', 'o.',
])

/** Footnote line at the bottom of a page: "14) W brzmieniu…", "a) Zmiany…". */
// "1)I) Niniejsza ustawa…" – the footnote itself has a (Roman) footnote.
const FOOTNOTE_LINE_RE = /^(\d{1,3}|[a-z])\)((?:[IVX]+\))? \S.*)$/
const ROMAN_REF_RE = /^[IVX]+\) /

/**
 * Openings used only by editorial footnotes of consolidated texts. They identify a footnote even when its
 * reference in the body was not recognised and let the numbering resume after a missed footnote.
 */
const EDITORIAL_NOTE_RE = new RegExp(
  '^(?:' +
    [
      'W brzmieniu (?:ustalonym|nadanym|określonym)',
      '(?:Dodan|Uchylon|Skreślon)\\p{Ll}+ przez art\\.',
      'Ze zmian(?:ą|ami) wprowadzon',
      'Przez art\\.',
      'Zmian[ay] (?:tekstu|wymienion|niniejsz)',
      'W tym brzmieniu obowiązuje',
      '(?:Wprowadzenie do wyliczenia|Część wspólna|Zdanie \\p{Ll}+|Oznaczenie|Tytuł|Rozdział|Dział|Oddział)\\b.{0,40}?' +
        '(?:w brzmieniu|ze zmian|dodan|uchylon|nadan|ustalon)',
      'Niniejsza ustawa (?:w zakresie|dokonuje|służy|wdraża|wykonuje|stanowi)',
      'Obowiązuje do ',
      'Utracił\\p{Ll}* moc',
      'Z dniem .{5,60}na podstawie wyroku',
      'Uznan\\p{Ll}+ za niezgodn',
      'We(?:jdzie|szł[aoy]|szedł) w życie',
    ].join('|') +
    ')',
  'u',
)
/** Line that can only be the act itself, never a footnote: "Art. 5. …", "§ 3. …", "2. Minister…", "Rozdział 4". */
const BODY_UNIT_RE = /^(?:Art\. \d+[a-z]*\.|§ \d+[a-z]*\.|\d{1,2}[a-z]{0,2}\. \p{Lu}|(?:Rozdział|DZIAŁ|Oddział) [\dIVXLC]+)/u
/** How many missed footnotes the numbering may skip at once. */
const MAX_NOTE_GAP = 40
/** Numbered item inside a footnote (e.g. list of directives in footnote 1 of Kodeks pracy). */
const INNER_ITEM_RE = /^(\d{1,3})\) /
/**
 * Numeric footnote reference glued to the preceding text: "pracy1)", "§ 2.5)", "6)14)", "zm.1))",
 * "Art. 18[3d].11)". Preceded by a lower-case letter, ".", ")", "]" or "”" – never by a space,
 * digit, dash, slash or "(" (so "pkt 1–3)", "(poz. 25)" and "art. 22[1])" are not references).
 */
const NUM_REF_RE = /(?<=[\p{Ll}.)\]”]|\p{L}[:;,]|\p{L}\p{Lu}|\p{L}\d{1,3}\), )(\d{1,3})\)/gu
/** Letter footnote reference ("z późn. zm.a))") – only after "." or ")" to avoid "(wibracji)". */
const ALPHA_REF_RE = /(?<=[.)])([a-z])\)/g

const UPPER_START_RE = /^\p{Lu}/u
const HYPHEN_END_RE = /(\p{L}+)-$/u
const LEADING_WORD_RE = /^(\p{L}+)/u

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

interface Line {
  /** 1-based page number. */
  page: number
  text: string
}

interface OpenFootnote {
  footnote: Footnote
  lines: string[]
}

/**
 * Cleans per-page text extracted from a PDF of a legal act.
 *
 * @param pages raw text of each page, in order (as returned by `extractText(pdf, { mergePages: false })`)
 */
export function cleanActText(pages: readonly string[], opts: CleanOptions = {}): CleanResult {
  const options: Required<CleanOptions> = {
    removePageHeaders: opts.removePageHeaders ?? true,
    extractFootnotes: opts.extractFootnotes ?? true,
    normalizeSuperscripts: opts.normalizeSuperscripts ?? true,
    unwrapLines: opts.unwrapLines ?? true,
  }
  const warnings: string[] = []
  const stats: CleanStats = {
    pages: pages.length,
    headersRemoved: 0,
    pageNumbersRemoved: 0,
    footnotes: 0,
    footnoteRefsConverted: 0,
    superscriptsConverted: 0,
    hyphenationsMerged: 0,
    compoundHyphensKept: 0,
    unitLikeLinesJoined: 0,
  }

  // 1. normalisation + 2. headers
  let pageLines: string[][] = pages.map((p) => normalizePage(p))
  if (pageLines[0]) pageLines[0] = fixMasthead(pageLines[0])
  if (options.removePageHeaders) {
    pageLines = pageLines.map((lines, i) => removeHeaders(lines, i + 1, stats))
    const expectedHeaders = Math.max(0, pages.length - 1)
    if (stats.headersRemoved < expectedHeaders) {
      warnings.push(
        `Usunięto ${stats.headersRemoved} nagłówków stron, oczekiwano co najmniej ${expectedHeaders} ` +
          `(strony 2–${pages.length}) – inny format nagłówka?`,
      )
    }
  }

  // 3. footnotes
  let footnotes: Footnote[] = []
  if (options.extractFootnotes) {
    const res = extractFootnotes(pageLines, warnings)
    pageLines = res.bodyLines
    footnotes = res.footnotes
    stats.footnotes = footnotes.length
  }

  // 4. footnote refs + 5. superscript indices + 6. letter-spaced headings
  const numericLabels = new Set(footnotes.filter((f) => /^\d/.test(f.label)).map((f) => f.label))
  const alphaLabels = new Set(footnotes.filter((f) => /^[a-z]$/.test(f.label)).map((f) => f.label))
  const unmappable = new Set<string>()
  const vocabulary = buildHeadingVocabulary(pageLines, footnotes)
  pageLines = pageLines.map((lines) =>
    lines.map((line) => {
      let out = line
      if (options.normalizeSuperscripts) {
        out = convertHeadingRef(out, numericLabels, stats)
        out = convertFootnoteRefs(out, numericLabels, alphaLabels, stats)
        out = convertIndexSuperscripts(out, stats, unmappable)
      }
      return collapseLetterSpacedHeading(out, vocabulary)
    }),
  )
  if (unmappable.size > 0) {
    warnings.push(`Nie przekształcono indeksów górnych (brak znaku Unicode): ${[...unmappable].join(', ')}`)
  }
  for (const f of footnotes) {
    if (options.normalizeSuperscripts) {
      f.text = convertIndexSuperscripts(f.text, stats, unmappable)
    }
  }

  // 7. join lines + pages
  const lines: Line[] = []
  pageLines.forEach((ls, i) => ls.forEach((text) => lines.push({ page: i + 1, text })))
  const corpus = buildWordCorpus(lines.map((l) => l.text).concat(footnotes.map((f) => f.text)))
  const joined = joinLines(lines, pages.length, options.unwrapLines, corpus, stats, warnings)

  return {
    cleanText: joined.text,
    pageOffsets: joined.pageOffsets,
    footnotes,
    warnings,
    stats,
    annexStart: joined.annexStart,
  }
}

// ---------------------------------------------------------------------------
// 1. Normalisation
// ---------------------------------------------------------------------------

/** Splits a page into trimmed, whitespace-normalised, non-empty lines. */
export function normalizePage(page: string): string[] {
  const text = page
    .normalize('NFC')
    .replace(/\r\n?/g, '\n')
    .replace(/­\n/g, '') // soft hyphen at line end = always a hyphenation
    .replace(/[­​‌‍⁠﻿]/g, '')
    .replace(/[‐‑]/g, '-')
    .replace(/[\t  -   　]/g, ' ')
  return text
    .split('\n')
    .map((l) => l.replace(/ {2,}/g, ' ').trim())
    .filter((l) => l.length > 0)
}

/**
 * First-page masthead glued by the extractor: "RZECZYPOSPOLITEJ POLSKIEJWarszawa, dnia 15 grudnia 2026 r."
 * -> two lines; "Poz. 17041704" (position printed twice) -> "Poz. 1704". Only the first lines of page 1.
 */
export function fixMasthead(lines: readonly string[]): string[] {
  const out: string[] = []
  lines.forEach((line, i) => {
    if (i >= 6) {
      out.push(line)
      return
    }
    const glued = /^(RZECZYPOSPOLITEJ POLSKIEJ|DZIENNIK USTAW|MONITOR POLSKI) ?(Warszawa, dnia .+ r\.)$/.exec(line)
    if (glued) {
      out.push(glued[1] ?? '', glued[2] ?? '')
      return
    }
    out.push(line.replace(/^Poz\. (\d+)\1$/, 'Poz. $1'))
  })
  return out
}

// ---------------------------------------------------------------------------
// 2. Page headers
// ---------------------------------------------------------------------------

/** Removes running headers and a bare page number among the first/last 3 lines of a page. */
function removeHeaders(lines: string[], pageNo: number, stats: CleanStats): string[] {
  const edge = 3
  return lines.filter((line, i) => {
    const nearEdge = i < edge || i >= lines.length - edge
    if (!nearEdge) return true
    if (PAGE_HEADER_RE.test(line)) {
      stats.headersRemoved++
      return false
    }
    if (line === String(pageNo) && lines.length > 1) {
      stats.pageNumbersRemoved++
      return false
    }
    return true
  })
}

// ---------------------------------------------------------------------------
// 3. Footnotes
// ---------------------------------------------------------------------------

/**
 * Footnotes ("odnośniki") in DU PDFs are printed at the bottom of the page in a smaller font,
 * which plain text extraction loses. In the text they look like a run of lines at the end of the
 * page: "14) W brzmieniu ustalonym przez…" (numbered across the whole act; "a)", "b)" in the
 * announcement part of consolidated texts). The reference in the body is glued to the
 * preceding text: "pracy1)", "§ 2.5)", "6)14)".
 *
 * A footnote block starts at the first line that:
 *  - starts with "<label>) " where label is the next expected label in its series (1, 2, 3… / a, b…),
 *  - continues with an upper-case letter (footnote texts are sentences: "W brzmieniu…", "Dodany…";
 *    body points and items of lists inside footnotes start with lower case),
 *  - and the label is referenced (glued "<label>)") in the body above it on the same page.
 * A line with an editorial opening (EDITORIAL_NOTE_RE) needs no reference and may skip missed numbers, so that
 * one unrecognised footnote does not leave all the following ones in the body.
 * Everything from there to the end of the page belongs to footnotes. A new footnote begins at a line
 * meeting the same conditions for the following label; other lines continue the current footnote.
 *
 * A footnote that does not end with "." may continue on the next page (e.g. KP footnote 1 – the list
 * of EU directives, items 1–20 on page 4, 21–34 on page 5). If its last inner item was "20)", the
 * continuation is found as the last line "21) …" on the next page; otherwise a warning is emitted.
 */
function extractFootnotes(
  pageLines: string[][],
  warnings: string[],
): { bodyLines: string[][]; footnotes: Footnote[] } {
  const footnotes: Footnote[] = []
  const bodyLines: string[][] = []
  let nextNum = 1
  let nextAlpha = 'a'
  let open: OpenFootnote | null = null
  const refsSeen = new Set<string>()

  pageLines.forEach((lines, pageIdx) => {
    const pageNo = pageIdx + 1
    // --- find the start of a new footnote block
    const refsAbove = new Set<string>()
    let blockStart = lines.length
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] ?? ''
      const m = FOOTNOTE_LINE_RE.exec(line)
      if (i > 0 && m) {
        const label = m[1] ?? ''
        const rest = (m[2] ?? '').trim()
        if (startsFootnote(label, rest, nextNum, nextAlpha, refsAbove) && !isBodyPoint(lines, i, label, rest)) {
          blockStart = i
          break
        }
      }
      for (const r of findRefs(line)) refsAbove.add(r)
    }

    // --- continuation of a footnote from the previous page
    let bodyEnd = blockStart
    if (open !== null) {
      const cont = findContinuation(lines, blockStart, open)
      if (cont !== null) {
        open.lines.push(...lines.slice(cont, blockStart))
        if (!open.footnote.pages.includes(pageNo)) open.footnote.pages.push(pageNo)
        bodyEnd = cont
      } else if (!isFootnoteComplete(open)) {
        warnings.push(
          `Przypis ${open.footnote.label}) ze strony ${open.footnote.page} może być kontynuowany na stronie ` +
            `${pageNo}, ale nie wykryto kontynuacji – jego dalszy ciąg może zostać w tekście.`,
        )
      }
      finalizeFootnote(open)
      open = null
    }

    // --- split the block into footnotes
    const blockRefs = new Set<string>()
    for (let i = 0; i < blockStart; i++) for (const r of findRefs(lines[i] ?? '')) blockRefs.add(r)
    for (const r of blockRefs) refsSeen.add(r)
    for (let i = blockStart; i < lines.length; i++) {
      const line = lines[i] ?? ''
      const m = FOOTNOTE_LINE_RE.exec(line)
      const label = m?.[1] ?? ''
      const rest = (m?.[2] ?? '').trim()
      const startsNew = m !== null && startsFootnote(label, rest, nextNum, nextAlpha, blockRefs)
      if (startsNew) {
        if (open !== null) finalizeFootnote(open)
        const footnote: Footnote = { label, page: pageNo, pages: [pageNo], text: '' }
        footnotes.push(footnote)
        open = { footnote, lines: [rest] }
        if (/^\d/.test(label)) nextNum = Number(label) + 1
        else nextAlpha = String.fromCharCode(nextAlpha.charCodeAt(0) + 1)
      } else if (open !== null) {
        open.lines.push(line)
      }
    }
    bodyLines.push(lines.slice(0, bodyEnd))
  })
  if (open !== null) finalizeFootnote(open)

  // Every glued numeric reference that looks like a footnote should have a footnote text.
  const maxNum = footnotes.reduce((mx, f) => (/^\d/.test(f.label) ? Math.max(mx, Number(f.label)) : mx), 0)
  const missing: string[] = []
  for (let n = 1; n <= maxNum; n++) if (!footnotes.some((f) => f.label === String(n))) missing.push(String(n))
  if (missing.length > 0) warnings.push(`Brak tekstu przypisów: ${missing.join(', ')}`)
  // A reference to the next footnote number exists, but no footnote text was found for it.
  const orphanRefs = [...refsSeen].filter((r) => /^\d+$/.test(r) && Number(r) === maxNum + 1)
  if (orphanRefs.length > 0) {
    warnings.push(`Odwołanie do przypisu ${orphanRefs.join(', ')}) bez wykrytego tekstu przypisu.`)
  }
  return { bodyLines, footnotes }
}

/**
 * A point of the act that starts with a capital letter ("2) CSIRT MON – Zespół…") looks like a footnote when its
 * number happens to be the next footnote number. It is body text if the editorial footnote with the same number
 * comes later on the page, or if articles, sections or chapters follow it.
 */
function isBodyPoint(lines: readonly string[], at: number, label: string, text: string): boolean {
  if (EDITORIAL_NOTE_RE.test(text.replace(ROMAN_REF_RE, ''))) return false
  return lines.slice(at + 1).some((line) => {
    if (BODY_UNIT_RE.test(line)) return true
    const m = FOOTNOTE_LINE_RE.exec(line)
    return m?.[1] === label && EDITORIAL_NOTE_RE.test((m[2] ?? '').trim().replace(ROMAN_REF_RE, ''))
  })
}

function startsFootnote(
  label: string,
  rest: string,
  nextNum: number,
  nextAlpha: string,
  refs: ReadonlySet<string>,
): boolean {
  const text = rest.replace(ROMAN_REF_RE, '')
  if (!UPPER_START_RE.test(text)) return false
  if (!/^\d/.test(label)) return label === nextAlpha && refs.has(label)
  const skipped = Number(label) - nextNum
  if (skipped === 0) return refs.has(label) || EDITORIAL_NOTE_RE.test(text)
  return skipped > 0 && skipped <= MAX_NOTE_GAP && EDITORIAL_NOTE_RE.test(text)
}

function findRefs(line: string): string[] {
  const out: string[] = []
  const heading = HEADING_REF_RE.exec(line)
  if (heading) out.push(heading[2] ?? '')
  for (const m of line.matchAll(NUM_REF_RE)) out.push(m[1] ?? '')
  for (const m of line.matchAll(ALPHA_REF_RE)) out.push(m[1] ?? '')
  return out
}

function isFootnoteComplete(open: OpenFootnote): boolean {
  const last = open.lines[open.lines.length - 1] ?? ''
  return /[.!?]["”)]?$/.test(last)
}

/** Finds where an unfinished footnote continues on the next page (see extractFootnotes). */
function findContinuation(lines: string[], blockStart: number, open: OpenFootnote): number | null {
  if (isFootnoteComplete(open)) return null
  let lastInner: number | null = null
  for (const l of open.lines.slice(1)) {
    const m = INNER_ITEM_RE.exec(l)
    if (m) lastInner = Number(m[1])
  }
  if (lastInner === null) return null
  const prefix = `${lastInner + 1}) `
  for (let i = blockStart - 1; i > 0; i--) {
    if ((lines[i] ?? '').startsWith(prefix)) return i
  }
  return null
}

function finalizeFootnote(open: OpenFootnote): void {
  open.footnote.text = joinFootnoteLines(open.lines)
}

function joinFootnoteLines(lines: string[]): string {
  let out = ''
  lines.forEach((line, i) => {
    if (i === 0) {
      out = line
      return
    }
    if (INNER_ITEM_RE.test(line)) {
      out += `\n${line}`
      return
    }
    const hy = HYPHEN_END_RE.exec(out)
    const next = LEADING_WORD_RE.exec(line)
    if (hy && next && /^\p{Ll}/u.test(line)) {
      out = out.slice(0, -1) + line
    } else if (hy && next) {
      out += line // compound with capitalised second part: "Oszczędnościowo-Kredytowej"
    } else {
      out += ` ${line}`
    }
  })
  return out
}

// ---------------------------------------------------------------------------
// 4–6. Superscripts and headings
// ---------------------------------------------------------------------------

function toSuperscript(s: string): string | null {
  let out = ''
  for (const ch of s) {
    const sup = SUPERSCRIPT_MAP[ch]
    if (sup === undefined) return null
    out += sup
  }
  return out
}

/** "pracy1)" -> "pracy¹⁾" – only for labels of footnotes actually found on page bottoms. */
function convertFootnoteRefs(
  line: string,
  numeric: ReadonlySet<string>,
  alpha: ReadonlySet<string>,
  stats: CleanStats,
): string {
  let out = line.replace(NUM_REF_RE, (whole, label: string) => {
    if (!numeric.has(label)) return whole
    stats.footnoteRefsConverted++
    return `${toSuperscript(label) ?? label}${SUP_PAREN}`
  })
  out = out.replace(ALPHA_REF_RE, (whole, label: string) => {
    if (!alpha.has(label)) return whole
    stats.footnoteRefsConverted++
    return `${toSuperscript(label) ?? label}${SUP_PAREN}`
  })
  return out
}

/**
 * PDF.js renders superscript indices of unit numbers as "[...]" glued to the number:
 * "Art. 22[1].", "§ 1[2].", "art. 18[3a] § 1", "art. 94[3ca]". Converted only when the bracket
 * directly follows a digit, so a stand-alone "[1]" (e.g. a citation marker) is left untouched.
 */
export function convertIndexSuperscripts(line: string, stats?: CleanStats, unmappable?: Set<string>): string {
  return line.replace(/(\d+[a-z]{0,4})\[([0-9a-z]{1,4})\]/g, (whole, num: string, idx: string) => {
    const sup = toSuperscript(idx)
    if (sup === null) {
      unmappable?.add(whole)
      return whole
    }
    if (stats) stats.superscriptsConverted++
    return num + sup
  })
}

/** "MINISTRA ZDROWIA 1)" -> "MINISTRA ZDROWIA¹⁾" – only for labels of footnotes actually found. */
function convertHeadingRef(line: string, numeric: ReadonlySet<string>, stats: CleanStats): string {
  const m = HEADING_REF_RE.exec(line)
  if (!m || !numeric.has(m[2] ?? '')) return line
  stats.footnoteRefsConverted++
  return `${m[1]}${toSuperscript(m[2] ?? '') ?? m[2]}${SUP_PAREN}`
}

/** Words of the act itself (≥ 2 letters, upper-cased) + known issuer words – for splitting letter-spaced headings. */
function buildHeadingVocabulary(pageLines: readonly string[][], footnotes: readonly Footnote[]): Set<string> {
  const vocab = new Set(ISSUER_WORDS)
  const add = (text: string) => {
    for (const w of text.match(/\p{L}{2,}/gu) ?? []) vocab.add(w.toLocaleUpperCase('pl'))
  }
  // Lines written in capitals are skipped – a letter-spaced heading would otherwise "explain" itself.
  for (const lines of pageLines) for (const l of lines) if (!/^[\p{Lu}\d\s,.()]+$/u.test(l)) add(l)
  for (const f of footnotes) add(f.text)
  return vocab
}

/** Splits "MINISTRAZDROWIA" into known words, fewest words first; null when impossible. */
function segmentWords(s: string, vocab: ReadonlySet<string>): string[] | null {
  const best: (string[] | null)[] = new Array<string[] | null>(s.length + 1).fill(null)
  best[0] = []
  for (let end = 1; end <= s.length; end++) {
    for (let start = Math.max(0, end - 25); start < end; start++) {
      const prev = best[start]
      const word = s.slice(start, end)
      if (!prev || !vocab.has(word)) continue
      const cand = [...prev, word]
      const cur = best[end]
      if (!cur || cand.length < cur.length) best[end] = cand
    }
  }
  return best[s.length] ?? null
}

const SPACED_LINE_RE = /^[A-ZĄĆĘŁŃÓŚŹŻ ,]+$/

/**
 * Letter-spaced upper-case headings lose word boundaries in the PDF text:
 * "US T AW A" -> "USTAWA", "M IN I S TR A ZD RO WI A" -> "MINISTRA ZDROWIA",
 * "R OD Z IN Y, PRA CY" -> "RODZINY, PRACY". Words are recovered from known act types, issuer names and
 * the act's own vocabulary; a line that cannot be split completely is left unchanged.
 */
function collapseLetterSpacedHeading(line: string, vocab: ReadonlySet<string> = new Set()): string {
  const ref = new RegExp(`[${SUP}]+${SUP_PAREN}$`).exec(line)?.[0] ?? ''
  const body = ref ? line.slice(0, -ref.length) : line
  if (!body.includes(' ') || body.length > 160 || !SPACED_LINE_RE.test(body)) return line
  const collapsed = body.replace(/ /g, '')
  if (ACT_TYPE_SET.has(collapsed)) return collapsed + ref
  const tokens = body.split(' ').filter((t) => t.length > 0)
  const short = tokens.filter((t) => t.replace(/,/g, '').length <= 3).length
  if (tokens.length < 3 || short / tokens.length < 0.6) return line
  const parts: string[] = []
  for (const chunk of collapsed.split(',')) {
    const words = segmentWords(chunk, vocab)
    if (words === null || words.length === 0) return line
    parts.push(words.join(' '))
  }
  return parts.join(', ') + ref
}

// ---------------------------------------------------------------------------
// 7. Joining lines into paragraphs
// ---------------------------------------------------------------------------

interface WordCorpus {
  /** Stems of words written without a hyphen somewhere inside a line (lower case). */
  plain: Set<string>
  /** Adjacent parts of hyphenated words written inside a line, right part stemmed: "społeczno-gospodar". */
  hyphenPairs: Set<string>
}

/** Crude stem that ignores Polish inflection endings: "gospodarczym" / "gospodarcze" -> "gospodar". */
function stem(word: string): string {
  return word.length <= 5 ? word : word.slice(0, word.length - 3)
}

function buildWordCorpus(texts: string[]): WordCorpus {
  const plain = new Set<string>()
  const hyphenPairs = new Set<string>()
  for (const t of texts) {
    // only words fully inside a line (a token ending with "-" at line end is a fragment)
    for (const m of t.matchAll(/(?<![\p{L}-])\p{L}+(?:-\p{L}+)*(?![\p{L}-])/gu)) {
      const parts = m[0].toLowerCase().split('-')
      if (parts.length === 1) {
        plain.add(stem(parts[0] ?? ''))
        continue
      }
      for (let i = 0; i + 1 < parts.length; i++) hyphenPairs.add(`${parts[i] ?? ''}-${stem(parts[i + 1] ?? '')}`)
    }
  }
  return { plain, hyphenPairs }
}

type HyphenDecision = 'merge' | 'keep'

/**
 * Decides what to do with "<prev ending in letter + '-'>" + "<next line>".
 *
 * Heuristic (documented in the module report):
 *  - next line starts with "-" (Polish typesetting repeats the hyphen of a compound split at
 *    line end: "cywilno-" / "-prawny")              -> keep one hyphen,
 *  - next line starts with an upper-case letter      -> keep ("Oszczędnościowo-" / "Kredytowej"),
 *  - next starts with a lower-case letter:
 *      the hyphenated form ("cywilno-prawny") occurs elsewhere in the act inside a line and the
 *      joined form ("cywilnoprawny") does not        -> keep (both compared on crude stems, so
 *      "społeczno-gospodarczym" inline confirms "społeczno-" / "gospodarcze"),
 *      otherwise                                      -> merge (ordinary word division).
 */
function decideHyphen(prev: string, next: string, corpus: WordCorpus): HyphenDecision | null {
  const hy = HYPHEN_END_RE.exec(prev)
  if (!hy) return null
  if (next.startsWith('-')) return 'keep'
  const left = (hy[1] ?? '').toLowerCase()
  const word = LEADING_WORD_RE.exec(next)
  if (!word) return null
  if (/^\p{Lu}/u.test(next)) return 'keep'
  if (LIT_START_RE.test(next)) return null // "a) …" – a list item, not a word fragment
  const right = (word[1] ?? '').toLowerCase()
  const joinedKnown = corpus.plain.has(stem(left + right))
  const hyphenKnown = corpus.hyphenPairs.has(`${left}-${stem(right)}`)
  if (hyphenKnown && !joinedKnown) return 'keep'
  return 'merge'
}

type LineKind = 'masthead' | 'actType' | 'dateLine' | 'heading' | 'other'

function classify(line: string): LineKind {
  if (MASTHEAD_RE.test(line)) return 'masthead'
  if (ACT_TYPE_SET.has(line)) return 'actType'
  if (DATE_LINE_RE.test(line)) return 'dateLine'
  if (HEADING_RE.test(line)) return 'heading'
  return 'other'
}

/** Lines that always start a new paragraph. */
function isHardStart(line: string): boolean {
  return (
    classify(line) !== 'other' ||
    ART_START_RE.test(line) ||
    DASH_START_RE.test(line) ||
    SIGNATURE_RE.test(line) ||
    ANNEX_RE.test(line) ||
    PREAMBLE_RE.test(line) ||
    LEGAL_BASIS_RE.test(line)
  )
}

/** Lines after which a new paragraph always starts. */
function isHardEnd(line: string): boolean {
  const k = classify(line)
  return k === 'masthead' || k === 'actType' || k === 'heading' || k === 'dateLine'
}

/** Lines that start a unit only if the previous line ended a sentence / list item. */
function softUnitKind(line: string): 'par' | 'ust' | 'pkt' | 'lit' | null {
  if (PAR_START_RE.test(line)) return 'par'
  if (PKT_START_RE.test(line)) return 'pkt'
  if (LIT_START_RE.test(line)) return 'lit'
  if (UST_START_RE.test(line)) return 'ust'
  return null
}

const TRAILING_REF_RE = new RegExp(`[${SUP}]+${SUP_PAREN}$`)

function endsTerminally(prev: string, kind: 'par' | 'ust' | 'pkt' | 'lit'): boolean {
  let p = prev.replace(TRAILING_REF_RE, '')
  if (REPEALED_END_RE.test(p)) return true
  p = p.replace(/[”"]+$/, '') // '…karnym.”' -> '…karnym.'; 'wyrazy „foo”' -> not terminal
  if ((kind === 'pkt' || kind === 'lit') && LIST_CONJ_END_RE.test(p)) return true
  if (!TERMINAL_END_RE.test(p)) return false
  if (p.endsWith('.')) {
    const lastToken = (p.split(' ').pop() ?? '').toLowerCase()
    if (ABBREVIATIONS.has(lastToken)) return false
  }
  return true
}

interface JoinResult {
  text: string
  pageOffsets: PageOffset[]
  annexStart: number | null
}

function joinLines(
  lines: Line[],
  pageCount: number,
  unwrap: boolean,
  corpus: WordCorpus,
  stats: CleanStats,
  warnings: string[],
): JoinResult {
  // Decide the separator between line i and i+1 and whether line i loses its trailing hyphen.
  const sep: string[] = new Array<string>(Math.max(0, lines.length - 1)).fill('\n')
  const stripHyphen: boolean[] = new Array<boolean>(lines.length).fill(false)
  const joinedUnitSamples: string[] = []
  if (unwrap) {
    let titleMode = false
    for (let i = 0; i + 1 < lines.length; i++) {
      const prev = lines[i]?.text ?? ''
      const next = lines[i + 1]?.text ?? ''
      const kindPrev = classify(prev)
      if (kindPrev === 'heading' || kindPrev === 'dateLine') titleMode = true
      let s: string
      if (isHardStart(next) || isHardEnd(prev)) {
        s = '\n'
      } else {
        const hyphen = decideHyphen(prev, next, corpus)
        const unit = softUnitKind(next)
        if (hyphen === 'merge') {
          s = ''
          stripHyphen[i] = true
          stats.hyphenationsMerged++
        } else if (hyphen === 'keep') {
          s = ''
          if (next.startsWith('-')) stripHyphen[i] = true
          stats.compoundHyphensKept++
        } else if (unit !== null && (titleMode || endsTerminally(prev, unit))) {
          s = '\n'
        } else if (next.startsWith('„') && prev.endsWith(':')) {
          s = '\n' // quoted new wording after "…otrzymują brzmienie:"
        } else {
          s = ' '
          if (unit !== null) {
            stats.unitLikeLinesJoined++
            if (joinedUnitSamples.length < 5) {
              joinedUnitSamples.push(`s. ${lines[i + 1]?.page ?? '?'}: „${next.slice(0, 40)}”`)
            }
          }
        }
      }
      if (s === '\n' && kindPrev !== 'heading' && kindPrev !== 'dateLine') titleMode = false
      sep[i] = s
    }
  }
  if (stats.unitLikeLinesJoined > 0) {
    warnings.push(
      `${stats.unitLikeLinesJoined} linii wyglądających jak początek jednostki (§/ust./pkt) dołączono do ` +
        `poprzedniego akapitu, bo poprzednia linia nie kończy zdania – sprawdź: ${joinedUnitSamples.join('; ')}`,
    )
  }

  // Emit text and page offsets.
  const parts: string[] = []
  let length = 0
  const starts = new Array<number | null>(pageCount).fill(null)
  const ends = new Array<number>(pageCount).fill(0)
  let annexStart: number | null = null
  lines.forEach((line, i) => {
    if (i > 0) {
      const s = sep[i - 1] ?? '\n'
      parts.push(s)
      length += s.length
    }
    const paragraphStart = i === 0 || sep[i - 1] === '\n'
    if (annexStart === null && paragraphStart && /^Załącznik do obwieszczenia/.test(line.text)) annexStart = length
    const text = stripHyphen[i] ? line.text.slice(0, -1) : line.text
    const idx = line.page - 1
    if (starts[idx] === null) starts[idx] = length
    parts.push(text)
    length += text.length
    ends[idx] = length
  })

  const pageOffsets: PageOffset[] = []
  let cursor = 0
  for (let p = 0; p < pageCount; p++) {
    const start = starts[p]
    if (start === null || start === undefined) {
      pageOffsets.push({ page: p + 1, start: cursor, end: cursor })
    } else {
      const end = ends[p] ?? start
      pageOffsets.push({ page: p + 1, start, end })
      cursor = end
    }
  }
  return { text: parts.join(''), pageOffsets, annexStart }
}
