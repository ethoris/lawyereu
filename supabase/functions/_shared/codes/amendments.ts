/**
 * Which articles of a code does an amending act change? Deterministic parsing of the act's clean text
 * (text/clean.ts), no AI.
 *
 * Amendments of a code are written in one article of the amending act:
 *   "Art. 2. W ustawie z dnia 6 czerwca 1997 r. – Kodeks karny (Dz. U. …) wprowadza się następujące zmiany:
 *    1) w art. 42: a) … b) …;  2) w art. 84 § 2 otrzymuje brzmienie: „…”;  3) po art. 607y dodaje się art. 607ya …;
 *    4) uchyla się art. 99;"
 * or, for a single change, in one sentence:
 *   "Art. 1. W ustawie … – Kodeks postępowania karnego (Dz. U. …) w art. 87 dodaje się § 4 i 5 w brzmieniu:"
 *
 * Only the instruction text counts – quoted new wording („…”) is skipped, because it mentions other articles.
 * Result: article numbers as in code_units paths ("22^1", "18^3a", "607ya") with the operation.
 *
 * PURE module: no npm imports, no Node/Deno APIs.
 */

export type AmendmentOp = 'change' | 'add' | 'repeal'

export interface ArticleAmendment {
  /** Article number as in code_units.path after "art=": "22", "22^1", "18^3a", "607ya". */
  article: string
  op: AmendmentOp
  /** New wording quoted right after the instruction (used to resolve lost superscripts). */
  quote?: string
  /** For 'add': the article it is added after ("po art. 755⁵ dodaje się art. 755⁶"). */
  after?: string
}

export interface CodeAmendmentParse {
  /** The act contains an amending article for this code. */
  found: boolean
  /** Deduplicated, in order of appearance (an article changed and added keeps the first op). */
  articles: ArticleAmendment[]
}

const SUPERSCRIPT_TO_ASCII: Readonly<Record<string, string>> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  'ᵃ': 'a', 'ᵇ': 'b', 'ᶜ': 'c', 'ᵈ': 'd', 'ᵉ': 'e', 'ᶠ': 'f', 'ᵍ': 'g', 'ʰ': 'h', 'ⁱ': 'i', 'ʲ': 'j',
  'ᵏ': 'k', 'ˡ': 'l', 'ᵐ': 'm', 'ⁿ': 'n', 'ᵒ': 'o', 'ᵖ': 'p', 'ʳ': 'r', 'ˢ': 's', 'ᵗ': 't', 'ᵘ': 'u',
  'ᵛ': 'v', 'ʷ': 'w', 'ˣ': 'x', 'ʸ': 'y', 'ᶻ': 'z',
}
const SUP_CHARS = Object.keys(SUPERSCRIPT_TO_ASCII).join('')

/** One article number as printed: "22", "22¹", "18³ᵃ", "607ya", "1121". */
const ART_NUM = `\\d+[a-z]{0,3}(?:[${SUP_CHARS}]+)?`
/** A list of article numbers: "22", "22 i 23", "22, 23 i 25", "29¹–29³", "22 oraz 23". */
const ART_LIST = `${ART_NUM}(?:\\s*(?:,|i|oraz|[–-])\\s*${ART_NUM})*`

const TOP_ITEM_RE = /^(\d+[a-z]?)\) (.*)$/
/** Article heading inside quoted new wording: "„Art. 479⁸⁸ᵃ. Sąd…", "Art. 479⁸⁸ᵇ. …". */
const QUOTED_ART_RE = new RegExp(`(?:^|\\n)„?Art\\. (${ART_NUM})\\.`, 'g')
const ACT_ARTICLE_RE = /^Art\. \d+[a-z]*\.\s/
const SIGNATURE_RE = /^(?:Prezydent Rzeczypospolitej Polskiej|Marszałek Sejmu|Prezes Rady Ministrów)\b/
/** End of a block quotation: the line ends with the closing quote (+ punctuation, footnote ref). */
const QUOTE_END_RE = new RegExp(`”[,;.]?(?:[${SUP_CHARS}]+⁾)?$`)

/** "22¹ᵈ" -> "22^1d"; "607ya" -> "607ya"; "18³ᵃ" -> "18^3a". */
export function normalizeArticleNumber(raw: string): string {
  const m = new RegExp(`^(\\d+[a-z]{0,3})([${SUP_CHARS}]*)$`).exec(raw.trim())
  if (!m) return raw.trim()
  const sup = [...(m[2] ?? '')].map((ch) => SUPERSCRIPT_TO_ASCII[ch] ?? '').join('')
  return sup ? `${m[1]}^${sup}` : (m[1] ?? '')
}

function splitArticleList(list: string): string[] {
  return list
    .split(/\s*(?:,|\bi\b|\boraz\b|[–-])\s*/)
    .map((s) => s.trim())
    .filter((s) => new RegExp(`^${ART_NUM}$`).test(s))
    .map(normalizeArticleNumber)
}

/** Name of the code as written after the dash: "– Kodeks karny (" – but not "– Kodeks karny skarbowy". */
function codeHeaderRe(codeName: string): RegExp {
  const name = codeName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+')
  return new RegExp(`^Art\\. \\d+[a-z]*\\.\\s+W ustawie z dnia [^–-]{5,60}[–-]\\s*${name}\\s*\\(`)
}

/** Instruction part of a line: the text before the first opening quote. */
function instructionPart(text: string): string {
  const i = text.indexOf('„')
  return i >= 0 ? text.slice(0, i) : text
}

/** Article operations named in one instruction ("w art. 42:", "po art. 29 dodaje się art. 29¹", "uchyla się art. 30"). */
export function parseInstruction(instruction: string): ArticleAmendment[] {
  const text = instruction.replace(/\s+/g, ' ')
  const out: ArticleAmendment[] = []
  const added = new RegExp(`dodaje się art\\. (${ART_LIST})`).exec(text)
  if (added) {
    const after = new RegExp(`po art\\. (${ART_NUM})`).exec(text)?.[1]
    for (const a of splitArticleList(added[1] ?? '')) {
      out.push(after ? { article: a, op: 'add', after: normalizeArticleNumber(after) } : { article: a, op: 'add' })
    }
    return out
  }
  const repealed =
    new RegExp(`uchyla się art\\. (${ART_LIST})`).exec(text) ?? new RegExp(`^art\\. (${ART_LIST}) uchyla się`).exec(text)
  if (repealed) {
    for (const a of splitArticleList(repealed[1] ?? '')) out.push({ article: a, op: 'repeal' })
    return out
  }
  // "w art. 42:", "w art. 84 § 2 otrzymuje brzmienie:", "art. 22 otrzymuje brzmienie:", "w art. 22 i 23 …"
  // Articles named before the first verb or unit: "art. 63¹ i art. 63² otrzymują…" -> both.
  const changed = new RegExp(`(?:^|\\bw )art\\. ${ART_NUM}`).exec(text)
  if (!changed) return out
  const prefix = text.slice(changed.index).split(/\s(?:otrzymuj|dodaje|uchyla|skreśla|wyraz|zdani|część|§|ust\.|pkt|lit\.)/)[0] ?? ''
  for (const m of prefix.matchAll(new RegExp(`art\\. (${ART_LIST})`, 'g'))) {
    for (const a of splitArticleList(m[1] ?? '')) out.push({ article: a, op: 'change' })
  }
  return out
}

/**
 * Finds the amending article for `codeName` ("Kodeks pracy") in the act's clean text and lists the
 * articles it changes, adds or repeals.
 */
export function parseCodeAmendments(cleanText: string, codeName: string): CodeAmendmentParse {
  const lines = cleanText.split('\n')
  const header = codeHeaderRe(codeName)
  const found: ArticleAmendment[] = []
  let any = false

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? ''
    if (!header.test(line)) continue
    any = true
    // Single-sentence form: instruction after "(Dz. U. …)" on the header line itself.
    const afterRef = instructionPart(line).replace(/^.*?\(Dz\. U\.[^)]*\)\s*/, '')
    let last: ArticleAmendment[] = []
    let lastInstruction = ''
    if (!/wprowadza się następujące zmiany:?\s*$/.test(afterRef)) {
      last = parseInstruction(afterRef)
      lastInstruction = afterRef
      found.push(...last)
    }

    let inQuote = false
    let quote: string[] = []
    const flushQuote = () => {
      if (quote.length === 0) return
      const text = quote.join('\n')
      if (last.length === 0 && /dodaje się/.test(lastInstruction)) {
        // "po dziale IVf dodaje się dział IVfa w brzmieniu: „… Art. 479⁸⁸ᵃ. …" – new articles from the quote
        for (const m of text.matchAll(QUOTED_ART_RE)) {
          const added: ArticleAmendment = { article: normalizeArticleNumber(m[1] ?? ''), op: 'add' }
          last.push(added)
          found.push(added)
        }
      }
      for (const a of last) a.quote ??= text
      quote = []
    }
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j] ?? ''
      if (inQuote) {
        quote.push(l)
        if (QUOTE_END_RE.test(l)) {
          inQuote = false
          flushQuote()
        }
        continue
      }
      if (l.startsWith('„')) {
        quote.push(l)
        if (QUOTE_END_RE.test(l)) flushQuote()
        else inQuote = true
        continue
      }
      if (ACT_ARTICLE_RE.test(l) || SIGNATURE_RE.test(l)) break
      const item = TOP_ITEM_RE.exec(l)
      if (item) {
        lastInstruction = instructionPart(item[2] ?? '')
        last = parseInstruction(lastInstruction)
        found.push(...last)
      }
    }
  }

  const seen = new Set<string>()
  const articles = found.filter((a) => (seen.has(a.article) ? false : (seen.add(a.article), true)))
  return { found: any, articles }
}

// ---------------------------------------------------------------------------
// Resolving numbers against the current text of the code
// ---------------------------------------------------------------------------

/**
 * Some PDFs lose superscript indices: "art. 63¹" comes out as "art. 631", "755⁶" as "7556".
 * Candidates for a plain number: itself and every split of its digits into base + superscript
 * ("631" -> "631", "6^31", "63^1"), plus trailing letters ("183a" -> "18^3a").
 */
export function articleCandidates(article: string): string[] {
  if (article.includes('^')) return [article]
  const m = /^(\d+)([a-z]{0,3})$/.exec(article)
  if (!m) return [article]
  const digits = m[1] ?? ''
  const letters = m[2] ?? ''
  const out = [article]
  for (let k = digits.length - 1; k >= 1; k--) out.push(`${digits.slice(0, k)}^${digits.slice(k)}${letters}`)
  return out
}

function words(text: string): Set<string> {
  return new Set((text.toLowerCase().match(/\p{L}{3,}/gu) ?? []).slice(0, 400))
}

function similarity(a: string, b: string): number {
  const wa = words(a)
  const wb = words(b)
  if (wa.size === 0 || wb.size === 0) return 0
  let common = 0
  for (const w of wa) if (wb.has(w)) common++
  return common / Math.min(wa.size, wb.size)
}

const baseOf = (article: string): string => article.split('^')[0] ?? article

/**
 * Maps parsed numbers to existing articles of the code (`existing`: article number -> current text).
 * - exactly one candidate exists -> it;
 * - several exist ("631" and "63^1" in KPC) -> the one whose current text is closest to the quoted new wording;
 * - none exists and op = 'add' -> the split that continues the anchor ("po art. 755^5" -> "755^6"), else as parsed;
 * Returns `resolved: false` for numbers that do not exist in the code (and are not additions).
 */
export function resolveArticles(
  parsed: readonly ArticleAmendment[],
  existing: ReadonlyMap<string, string>,
): { article: string; op: AmendmentOp; resolved: boolean }[] {
  const resolveOne = (a: ArticleAmendment): { article: string; resolved: boolean } => {
    const cands = articleCandidates(a.article)
    const hits = cands.filter((c) => existing.has(c))
    if (hits.length === 1) return { article: hits[0] ?? a.article, resolved: true }
    if (hits.length > 1) {
      if (!a.quote) return { article: hits[0] ?? a.article, resolved: true }
      let best = hits[0] ?? a.article
      let bestScore = -1
      for (const h of hits) {
        const score = similarity(existing.get(h) ?? '', a.quote)
        if (score > bestScore) {
          best = h
          bestScore = score
        }
      }
      return { article: best, resolved: true }
    }
    if (a.op === 'add') {
      if (a.after) {
        const anchor = resolveOne({ article: a.after, op: 'change' })
        if (anchor.resolved && anchor.article.includes('^')) {
          const same = cands.find((c) => c.includes('^') && baseOf(c) === baseOf(anchor.article))
          if (same) return { article: same, resolved: true }
        }
      }
      return { article: a.article, resolved: true }
    }
    return { article: a.article, resolved: false }
  }
  const seen = new Set<string>()
  const out: { article: string; op: AmendmentOp; resolved: boolean }[] = []
  for (const a of parsed) {
    const r = resolveOne(a)
    if (seen.has(r.article)) continue
    seen.add(r.article)
    out.push({ article: r.article, op: a.op, resolved: r.resolved })
  }
  return out
}
