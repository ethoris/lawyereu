/**
 * Removal of ISAP stamps from PDF pages BEFORE `cleanActText` (text/clean.ts).
 *
 * PURE module. The ISAP copies of acts (file types T "…L.pdf" and U "…Lj.pdf") carry, on top of the
 * Dziennik Ustaw page, a "©Kancelaria Sejmu s. 3/78" line, a state-of-law date line "2026-10-20" on
 * every page and "Dz. U. 2026 poz. 1342" on the first page. `cleanActText` (tuned on the original
 * Dziennik PDFs, type O) does not know these lines, so they end up glued inside articles
 * ("…albo karą surowszą. 2026-10-20 § 3. Występkiem…") and break paragraph detection.
 *
 * Codes are synced from the original file (type O) whenever it exists, so this is a fallback for
 * T/U files. The stamp date is returned – it is the "stan prawny na" date of the ISAP copy.
 *
 * TODO(main): this belongs to text/clean.ts as an option; kept here because that module is owned by
 * another builder. When merged, bump CLEANER_VERSION there and drop PRECLEAN_VERSION.
 */

export const PRECLEAN_VERSION = 'isap-stamps@1'

const STAMP_RES: readonly RegExp[] = [
  /^©\s*Kancelaria Sejmu\s+s\.\s*\d+\s*\/\s*\d+$/,
  /^\d{4}-\d{2}-\d{2}$/,
  /^Dz\.\s*U\.\s*\d{4}\s+poz\.\s*\d+$/,
]

export interface PrecleanResult {
  pages: string[]
  /** Lines removed in total. */
  removed: number
  /** "stan na" date of the ISAP copy (first stamp date found), yyyy-mm-dd. */
  stampDate: string | null
}

/** Removes ISAP stamp lines among the first 4 lines of each page. Pages without stamps are unchanged. */
export function removeIsapStamps(pages: readonly string[]): PrecleanResult {
  let removed = 0
  let stampDate: string | null = null
  const out = pages.map((page) => {
    const lines = page.split('\n')
    const kept: string[] = []
    let seen = 0
    for (const line of lines) {
      const t = line.trim()
      if (t === '') {
        kept.push(line)
        continue
      }
      seen++
      if (seen <= 4 && STAMP_RES.some((re) => re.test(t))) {
        removed++
        if (stampDate === null && /^\d{4}-\d{2}-\d{2}$/.test(t)) stampDate = t
        continue
      }
      kept.push(line)
    }
    return kept.join('\n')
  })
  return { pages: out, removed, stampDate }
}
