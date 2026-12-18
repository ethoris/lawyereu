/**
 * Structure of an act from the ELI API (`GET /eli/acts/{eli}/struct`) -> unit paths in the format of
 * parse.ts ("art=22^1/par=1/pkt=2"). Used to validate the PDF parser against the official structure
 * (available only for acts published until 2024 – e.g. tekst jednolity KP DU/2023/1465).
 *
 * PURE module.
 *
 * Struct node types: part, bran (dział), chpt (rozdział), schp (oddział), arti, para (§), pass (ust.),
 * pint (pkt), lett (lit.). Names encode superscripts with "_": "22_1" = 22¹, "18_3_a" = 18³ᵃ.
 */

export interface EliStructNode {
  id: string
  type: string
  name?: string
  title?: string
  symbol?: string
  children?: EliStructNode[]
}

const CONTENT: Readonly<Record<string, string>> = { arti: 'art', para: 'par', pass: 'ust', pint: 'pkt', lett: 'lit' }

/** "22_1" -> "22^1", "18_3_a" -> "18^3a", "266-280" -> "266-280", "41a" -> "41a". */
export function structNameToPathValue(name: string): string {
  const [base, ...sup] = name.split('_')
  return sup.length === 0 ? (base ?? '') : `${base ?? ''}^${sup.join('')}`
}

/**
 * Paths of content units (art, par, ust, pkt, lit) of the given struct subtree, in document order.
 * Headings are skipped (their paths in parse.ts depend on printed designations).
 */
export function structContentPaths(nodes: readonly EliStructNode[]): string[] {
  const out: string[] = []
  const walk = (node: EliStructNode, prefix: string): void => {
    const kind = CONTENT[node.type]
    let path = prefix
    if (kind !== undefined && node.name !== undefined) {
      path = kind === 'art' ? `art=${structNameToPathValue(node.name)}` : `${prefix}/${kind}=${structNameToPathValue(node.name)}`
      out.push(path)
    }
    for (const c of node.children ?? []) walk(c, kind !== undefined ? path : prefix)
  }
  for (const n of nodes) walk(n, '')
  return out
}

export interface StructComparison {
  level: string
  expected: number
  found: number
  matched: number
  /** In the official structure, not found by the parser. */
  missing: string[]
  /** Found by the parser, not in the official structure. */
  extra: string[]
}

/** Compares paths of one unit type ('art', 'par', …) – variants ("@future") are ignored. */
export function compareLevel(level: string, expected: readonly string[], found: readonly string[]): StructComparison {
  const last = (p: string): string => p.split('/').pop()?.split('=')[0] ?? ''
  const exp = new Set(expected.filter((p) => last(p) === level))
  const got = new Set(found.filter((p) => !p.includes('@') && last(p) === level))
  const missing = [...exp].filter((p) => !got.has(p))
  const extra = [...got].filter((p) => !exp.has(p))
  return { level, expected: exp.size, found: got.size, matched: exp.size - missing.length, missing, extra }
}
