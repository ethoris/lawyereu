/**
 * Ścieżki jednostek kodeksu (parse.ts) → oznaczenia do wyświetlenia i cytowania.
 *   'art=22^1/par=1/pkt=2'  →  'art. 22¹ § 1 pkt 2'
 *   'art=94^3@future'       →  'art. 94³ (brzmienie przyszłe)'
 * PURE module.
 */

import { toSuperscript } from './numbers.ts'

const NUM = '\\d+[a-z]*(?:\\^[0-9a-z]+)?'
const VALUE = `${NUM}(?:-${NUM})?`
// każdy segment może mieć wariant '@future' (drugie brzmienie) i sufiks duplikatu '~N' (parse.ts)
const MARKS = `(?:@future)?(?:~\\d+)?`
const SEGMENT = `(?:art|par|ust|pkt|lit|tiret)=(?:${VALUE}|[a-z]{1,2}(?:\\^[0-9a-z]+)?)${MARKS}`

/** Ścieżka jednostki treści (artykuł i niżej), np. 'art=22^1/par=1/pkt=2', 'art=94^3@future/par=4'. */
export const CONTENT_PATH_RE = new RegExp(`^art=${VALUE}${MARKS}(?:/${SEGMENT})*$`)

export function isContentPath(path: string): boolean {
  return path.length <= 120 && CONTENT_PATH_RE.test(path)
}

/** '22^1' → '22¹', '18^3a' → '18³ᵃ', '266-280' → '266–280'. */
export function pathValueToDisplay(value: string): string {
  return value
    .split('-')
    .map((part) => {
      const i = part.indexOf('^')
      return i < 0 ? part : part.slice(0, i) + toSuperscript(part.slice(i + 1))
    })
    .join('–')
}

const PREFIX: Record<string, (v: string) => string> = {
  art: (v) => `art. ${v}`,
  par: (v) => `§ ${v}`,
  ust: (v) => `ust. ${v}`,
  pkt: (v) => `pkt ${v}`,
  lit: (v) => `lit. ${v}`,
  tiret: (v) => `tiret ${v}`,
}

/** Oznaczenie przepisu do cytowania, np. 'art. 22¹ § 1 pkt 2'. Nieznany format → sama ścieżka. */
export function pathToCitation(path: string): string {
  const future = path.includes('@future')
  const clean = path.replace(/@future/g, '').replace(/~\d+/g, '')
  const parts: string[] = []
  for (const seg of clean.split('/')) {
    const eq = seg.indexOf('=')
    const fmt = PREFIX[seg.slice(0, eq)]
    if (eq < 0 || !fmt) return path
    parts.push(fmt(pathValueToDisplay(seg.slice(eq + 1))))
  }
  return parts.join(' ') + (future ? ' (brzmienie przyszłe)' : '')
}

/** Ścieżka artykułu, do którego należy jednostka: 'art=22/par=1/pkt=2' → 'art=22', 'art=94^3@future/par=1' → 'art=94^3@future'. */
export function articlePathOf(path: string): string {
  return path.split('/')[0] ?? path
}
