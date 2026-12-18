/**
 * Numbers of structural units ("22¹", "18³ᵃ", "41a", "266–280") – parsing, comparison, path/label form.
 *
 * PURE module: no imports from npm, no Node/Deno APIs.
 *
 * Forms:
 *  - printed (clean text):  "22¹", "18³ᵃ", "41a", "266–280"   (superscripts as Unicode, cleaner output)
 *  - path segment value:    "22^1", "18^3a", "41a", "266-280"
 *  - label:                 "22¹", "18³ᵃ", "41a", "266–280"
 */

const TO_SUP: Readonly<Record<string, string>> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ',
  m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ',
}
const FROM_SUP: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(TO_SUP).map(([k, v]) => [v, k]),
)

/** All superscript characters produced by the cleaner (for regex character classes). */
export const SUP_CHARS = Object.values(TO_SUP).join('')
/** Closing parenthesis of footnote references ("¹⁴⁾"). */
export const SUP_PAREN = '⁾'

/** One unit number: base digits, base letters ("41a"), superscript index ("3a" in 18³ᵃ). */
export interface UnitNumber {
  digits: number
  letters: string
  sup: string
}

/** Number or range ("266–280", "§ 2–4"). */
export interface UnitNumberRange {
  from: UnitNumber
  to: UnitNumber | null
}

export function toSuperscript(ascii: string): string {
  let out = ''
  for (const ch of ascii) out += TO_SUP[ch] ?? ch
  return out
}

export function fromSuperscript(sup: string): string {
  let out = ''
  for (const ch of sup) out += FROM_SUP[ch] ?? ch
  return out
}

const SINGLE_RE = new RegExp(`^(\\d+)([a-z]*)([${SUP_CHARS}]*)$`)

/** "22¹" -> {22, '', '1'}; "41a" -> {41, 'a', ''}; "18³ᵃ" -> {18, '', '3a'}. null if not a number. */
export function parseSingle(printed: string): UnitNumber | null {
  const m = SINGLE_RE.exec(printed)
  if (!m) return null
  return { digits: Number(m[1]), letters: m[2] ?? '', sup: fromSuperscript(m[3] ?? '') }
}

/** "266–280" / "2-4" / "22¹". */
export function parseRange(printed: string): UnitNumberRange | null {
  const parts = printed.split(/[–-]/)
  if (parts.length > 2) return null
  const from = parseSingle(parts[0] ?? '')
  if (!from) return null
  if (parts.length === 1) return { from, to: null }
  const to = parseSingle(parts[1] ?? '')
  return to ? { from, to } : null
}

export function numberToPath(n: UnitNumber): string {
  return `${n.digits}${n.letters}${n.sup ? `^${n.sup}` : ''}`
}

export function numberToLabel(n: UnitNumber): string {
  return `${n.digits}${n.letters}${toSuperscript(n.sup)}`
}

export function rangeToPath(r: UnitNumberRange): string {
  return r.to ? `${numberToPath(r.from)}-${numberToPath(r.to)}` : numberToPath(r.from)
}

export function rangeToLabel(r: UnitNumberRange): string {
  return r.to ? `${numberToLabel(r.from)}–${numberToLabel(r.to)}` : numberToLabel(r.from)
}

/** Ordering of unit numbers: 22 < 22a < 22¹ < 22¹ᵃ < 22² < 23 (sup compared numerically, then letters). */
export function compareNumbers(a: UnitNumber, b: UnitNumber): number {
  if (a.digits !== b.digits) return a.digits - b.digits
  if (a.letters !== b.letters) return a.letters < b.letters ? -1 : 1
  const sa = /^(\d*)(.*)$/.exec(a.sup) ?? ['', '', '']
  const sb = /^(\d*)(.*)$/.exec(b.sup) ?? ['', '', '']
  const na = sa[1] === '' ? -1 : Number(sa[1])
  const nb = sb[1] === '' ? -1 : Number(sb[1])
  if (na !== nb) return na - nb
  const la = sa[2] ?? ''
  const lb = sb[2] ?? ''
  return la === lb ? 0 : la < lb ? -1 : 1
}

/** Maximum jump between consecutive numbers still treated as normal numbering (repealed units omitted). */
const MAX_GAP = 15

/**
 * Older PDFs (e.g. Dz.U. 2023 poz. 1465) lose superscripts in text extraction: "Art. 22¹." becomes
 * "Art. 221." and "§ 1¹." becomes "§ 11.". Given the previous number of the same level, decides how to
 * read a flattened number:
 *
 *  1. the natural successor (prev + 1) or a small forward gap is a plain number ("19" after "18",
 *     "181" after "180", "22" after "18" when 19–21 are omitted),
 *  2. a number whose digits start with the previous base and continue ("221" after "22", "183a" after
 *     "18³", "11" after "1") is the previous base with a superscript index ("22¹", "18³ᵃ", "1¹"),
 *  3. anything else stays a plain number.
 *
 * Rule 1 is checked first for the successor only, so "11" after "10" is 11, while "11" after "1" is 1¹.
 */
export function resolveFlattened(printed: string, prev: UnitNumber | null): UnitNumber | null {
  const plain = parseSingle(printed)
  if (!plain || plain.sup !== '' || prev === null) return plain
  if (plain.digits === prev.digits + 1 && plain.letters === '') return plain
  if (plain.digits === prev.digits && plain.letters > prev.letters) return plain // "41b" after "41a"
  const prevBase = String(prev.digits)
  const digitsStr = String(plain.digits)
  if (digitsStr.length > prevBase.length && digitsStr.startsWith(prevBase) && prev.letters === '') {
    const supDigits = digitsStr.slice(prevBase.length)
    if (!supDigits.startsWith('0')) return { digits: prev.digits, letters: '', sup: supDigits + plain.letters }
  }
  if (plain.digits > prev.digits && plain.digits <= prev.digits + MAX_GAP) return plain
  return plain
}
