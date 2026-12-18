import { readFileSync } from 'node:fs'
import { extractText } from 'unpdf'
import { beforeAll, describe, expect, it } from 'vitest'
import { cleanActText, type CleanResult } from '../text/clean.ts'
import { extractPages } from '../text/extract.ts'
import { compareLevel, structContentPaths, type EliStructNode } from './eli-struct.ts'
import { hashInput, parseCodeText, PARSER_VERSION, type CodeUnit, type ParseResult } from './parse.ts'
import { removeIsapStamps } from './preclean.ts'

const SAMPLES = new URL('../../../../data/samples/eli/', import.meta.url)

async function cleanPdf(file: string): Promise<CleanResult> {
  const data = new Uint8Array(readFileSync(new URL(file, SAMPLES)))
  const { pages } = await extractPages(data, extractText)
  return cleanActText(pages)
}

async function parseClean(c: CleanResult): Promise<ParseResult> {
  return parseCodeText(c.cleanText, { start: c.annexStart, footnotes: c.footnotes, pageOffsets: c.pageOffsets })
}

const byPath = (r: ParseResult, path: string): CodeUnit => {
  const u = r.units.find((x) => x.path === path)
  if (!u) throw new Error(`no unit ${path}`)
  return u
}

const parse = (text: string, opts = {}): Promise<ParseResult> => parseCodeText(text, opts)
const paths = (r: ParseResult): string[] => r.units.map((u) => u.path)

// ---------------------------------------------------------------------------
// Real data: Kodeks pracy, tekst jednolity DU/2026/1245 (original Dziennik PDF, type O)
// ---------------------------------------------------------------------------

describe('parseCodeText – Kodeks pracy DU/2026/1245', () => {
  let r: ParseResult

  beforeAll(async () => {
    r = await parseClean(await cleanPdf('kp_tj_2026_1245.pdf'))
  }, 60_000)

  it('finds all articles (487 printed, 484 distinct + 3 future versions)', () => {
    expect(r.parserVersion).toBe(PARSER_VERSION)
    expect(r.stats.articles).toBe(487)
    expect(r.stats.distinctArticles).toBe(484)
    expect(r.stats.flattenedSuperscripts).toBe(false)
    expect(r.stats.byType).toMatchObject({ dzial: 16, rozdzial: 60, oddzial: 12, art: 487 })
    expect(r.warnings).toEqual([])
    expect(new Set(paths(r)).size).toBe(r.units.length)
  })

  it('builds article 22 with superscript paragraphs', () => {
    const art = byPath(r, 'art=22')
    expect(art.label).toBe('Art. 22')
    expect(art.text.startsWith('Art. 22. § 1. Przez nawiązanie stosunku pracy pracownik zobowiązuje się')).toBe(true)
    expect(art.text).toContain('\n§ 1¹. Zatrudnienie w warunkach określonych w § 1')
    const children = r.units.filter((u) => u.parentOrdinal === art.ordinal).map((u) => u.path)
    expect(children).toEqual(['art=22/par=1', 'art=22/par=1^1', 'art=22/par=1^2', 'art=22/par=2', 'art=22/par=3'])
    expect(byPath(r, 'art=22/par=1^2')).toMatchObject({ label: '§ 1²', pageFrom: 11, pageTo: 11 })
    expect(byPath(r, 'art=22/par=1').text.startsWith('§ 1. Przez nawiązanie')).toBe(true)
    // the article lies under DZIAŁ DRUGI / Rozdział I
    const parent = r.units[art.parentOrdinal ?? -1]
    expect(parent).toMatchObject({ unitType: 'rozdzial', path: 'dzial=DRUGI/rozdzial=I', text: 'Przepisy ogólne' })
  })

  it('keeps provisions printed in two versions as current + "@future" variant', () => {
    expect(r.units.filter((u) => u.variant === 'future').map((u) => u.path)).toEqual([
      'art=18^3a/par=2@future',
      'art=18^3a/par=3@future',
      'art=18^3a/par=5@future',
      'art=18^3d@future',
      'art=18^3e@future',
      'art=94/pkt=2b@future',
      'art=94^3@future',
    ])
    expect(byPath(r, 'art=94^3').text).toContain('§ 1. Pracodawca jest obowiązany przeciwdziałać mobbingowi.')
    expect(byPath(r, 'art=94^3@future').text).toContain('systematycznie przeciwdziałać mobbingowi')
    expect(byPath(r, 'art=94^3@future/par=4/pkt=1').text).toBe('1) upokarzanie,')
  })

  it('marks repealed units', () => {
    expect(byPath(r, 'art=266-280')).toMatchObject({ label: 'Art. 266–280', isRepealed: true })
    expect(byPath(r, 'dzial=PIERWSZY/rozdzial=III')).toMatchObject({
      text: '(zawierający art. 19–21 – uchylony)',
      isRepealed: true,
    })
    expect(byPath(r, 'dzial=PIERWSZY/rozdzial=I').isRepealed).toBe(false)
    expect(r.stats.repealedArticles).toBe(62)
  })

  it('hashes ignore footnote numbers but not wording', async () => {
    const art = byPath(r, 'art=18^3d')
    expect(art.text.startsWith('Art. 18³ᵈ.¹¹⁾ Osoba')).toBe(true)
    expect(hashInput(art).startsWith('Art. 18³ᵈ. Osoba')).toBe(true)
    expect(art.contentHash).toMatch(/^[0-9a-f]{64}$/)
  })
})

// ---------------------------------------------------------------------------
// Oracle: tekst jednolity KP DU/2023/1465 – our parse of its PDF vs. the official /struct from the API
// (PDF type O from 2023 has no superscripts in the text layer – "Art. 221." means 22¹)
// ---------------------------------------------------------------------------

describe('parseCodeText vs. ELI /struct – Kodeks pracy DU/2023/1465', () => {
  let r: ParseResult
  let expected: string[]

  beforeAll(async () => {
    r = await parseClean(await cleanPdf('kp_tj_2023_1465_O.pdf'))
    const struct = JSON.parse(readFileSync(new URL('kp_tj_2023_1465_struct.json', SAMPLES), 'utf8')) as EliStructNode[]
    expected = structContentPaths(struct.slice(1)) // part_2 = Załącznik (tekst jednolity)
  }, 90_000)

  it('detects the missing superscripts', () => {
    expect(r.stats.flattenedSuperscripts).toBe(true)
  })

  it('matches 100% of articles and paragraphs', () => {
    const found = paths(r)
    const art = compareLevel('art', expected, found)
    expect(art).toMatchObject({ expected: 513, matched: 513, missing: [], extra: [] })
    const par = compareLevel('par', expected, found)
    expect(par).toMatchObject({ expected: 1047, matched: 1047, missing: [], extra: [] })
  })

  it('matches ≥ 98% of points and all letters, with no invented units', () => {
    const found = paths(r)
    const pkt = compareLevel('pkt', expected, found)
    expect(pkt.matched / pkt.expected).toBeGreaterThanOrEqual(0.98)
    expect(pkt.extra).toEqual([])
    const lit = compareLevel('lit', expected, found)
    expect(lit).toMatchObject({ expected: 57, matched: 57, extra: [] })
  })

  it('restores superscript labels in the text', () => {
    expect(byPath(r, 'art=22^1').text.startsWith('Art. 22¹. § 1. Pracodawca żąda')).toBe(true)
    expect(byPath(r, 'art=22/par=1^1').text.startsWith('§ 1¹. Zatrudnienie')).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// Synthetic texts – one block per rule
// ---------------------------------------------------------------------------

describe('structure', () => {
  it('builds headings, articles, paragraphs, points, letters and the common part', async () => {
    const r = await parse(
      [
        'USTAWA',
        'z dnia 26 czerwca 1974 r.',
        'Kodeks pracy',
        'DZIAŁ PIERWSZY',
        'Przepisy ogólne',
        'Rozdział I',
        'Przepisy wstępne',
        'Art. 1. Kodeks pracy określa prawa.',
        'Art. 2. § 1. Pierwszy.',
        '§ 1¹. Drugi:',
        '1) punkt,',
        '2) punkt:',
        'a) litera,',
        'b) litera',
        '– część wspólna punktu.',
        '§ 2. (uchylony)',
        'Rozdział II',
        '(uchylony)',
        'Art. 3. (uchylony)',
      ].join('\n'),
    )
    expect(r.stats.skippedLines).toBe(3)
    expect(r.units.map((u) => [u.unitType, u.path, u.parentOrdinal])).toEqual([
      ['dzial', 'dzial=PIERWSZY', null],
      ['rozdzial', 'dzial=PIERWSZY/rozdzial=I', 0],
      ['art', 'art=1', 1],
      ['art', 'art=2', 1],
      ['par', 'art=2/par=1', 3],
      ['par', 'art=2/par=1^1', 3],
      ['pkt', 'art=2/par=1^1/pkt=1', 5],
      ['pkt', 'art=2/par=1^1/pkt=2', 5],
      ['lit', 'art=2/par=1^1/pkt=2/lit=a', 7],
      ['lit', 'art=2/par=1^1/pkt=2/lit=b', 7],
      ['par', 'art=2/par=2', 3],
      ['rozdzial', 'dzial=PIERWSZY/rozdzial=II', 0],
      ['art', 'art=3', 11],
    ])
    const [dzial, , art1, art2, par1, , , pkt2, , litB, par2, rozdz2, art3] = r.units
    expect(dzial).toMatchObject({ label: 'DZIAŁ PIERWSZY', text: 'Przepisy ogólne' })
    expect(art1?.text).toBe('Art. 1. Kodeks pracy określa prawa.')
    expect(par1?.text).toBe('§ 1. Pierwszy.')
    expect(art2?.text.split('\n')).toHaveLength(8)
    expect(pkt2?.text).toBe('2) punkt:\na) litera,\nb) litera\n– część wspólna punktu.')
    expect(litB?.text).toBe('b) litera')
    expect(par2?.isRepealed).toBe(true)
    expect(rozdz2?.isRepealed).toBe(true)
    expect(art3).toMatchObject({ isRepealed: true, label: 'Art. 3' })
    expect(art1?.isRepealed).toBe(false)
  })

  it('takes a non-ordinal heading right after a heading as its title (KC), but not before an ordinal one (KK)', async () => {
    const kc = await parse('Kodeks cywilny\nKSIĘGA PIERWSZA\nCZĘŚĆ OGÓLNA\nTYTUŁ I\nPrzepisy wstępne\nArt. 1. Tekst.')
    expect(kc.units.map((u) => [u.path, u.text])).toEqual([
      ['ksiega=PIERWSZA', 'CZĘŚĆ OGÓLNA'],
      ['ksiega=PIERWSZA/tytul=I', 'Przepisy wstępne'],
      ['art=1', 'Art. 1. Tekst.'],
    ])
    const kk = await parse('Kodeks karny\nCZĘŚĆ OGÓLNA\nRozdział I\nZasady\nArt. 1. § 1. Tekst.')
    expect(kk.units.map((u) => [u.path, u.text])).toEqual([
      ['czesc=OGÓLNA', ''],
      ['czesc=OGÓLNA/rozdzial=I', 'Zasady'],
      ['art=1', 'Art. 1. § 1. Tekst.'],
      ['art=1/par=1', '§ 1. Tekst.'],
    ])
  })

  it('closes lower headings when a higher one starts', async () => {
    const r = await parse('DZIAŁ I\nA\nRozdział 1\nB\nArt. 1. X.\nDZIAŁ II\nC\nArt. 2. Y.')
    expect(r.units.find((u) => u.path === 'art=2')?.parentOrdinal).toBe(r.units.find((u) => u.path === 'dzial=II')?.ordinal)
  })

  it('parses articles divided into ustępy and does not take an ordinal for a ustęp', async () => {
    const r = await parse('Art. 5. 1. Pierwszy.\n2. Drugi.\nArt. 6. Treść.\n8. tygodnia po porodzie.')
    expect(paths(r)).toEqual(['art=5', 'art=5/ust=1', 'art=5/ust=2', 'art=6'])
    expect(r.units[3]?.text).toBe('Art. 6. Treść.\n8. tygodnia po porodzie.')
  })

  it('distinguishes tirets from the common part', async () => {
    const r = await parse('Art. 1. Wylicza:\n1) punkt obejmujący:\n– pierwsze,\n– drugie;\n2) punkt.')
    expect(paths(r)).toEqual(['art=1', 'art=1/pkt=1', 'art=1/pkt=1/tiret=1', 'art=1/pkt=1/tiret=2', 'art=1/pkt=2'])
  })

  it('keeps ranges as one unit', async () => {
    const r = await parse('Art. 1. § 1. A.\n§ 2–4. (uchylone)\nArt. 2–5. (uchylone)\nArt. 6. B:\n1–3) (uchylone)')
    expect(paths(r)).toEqual(['art=1', 'art=1/par=1', 'art=1/par=2-4', 'art=2-5', 'art=6', 'art=6/pkt=1-3'])
    expect(r.units.filter((u) => u.isRepealed).map((u) => u.path)).toEqual(['art=1/par=2-4', 'art=2-5', 'art=6/pkt=1-3'])
  })

  it('stops at an attachment of the code', async () => {
    const r = await parse('Art. 1. Tekst.\nZałącznik do ustawy\nArt. 99. Tabela.')
    expect(paths(r)).toEqual(['art=1'])
    expect(r.warnings.join()).toContain('załącznik')
  })

  it('starts at `start` (annex of the announcement)', async () => {
    const text = 'OBWIESZCZENIE\nArt. 1. Ogłasza się tekst.\nZałącznik do obwieszczenia\nUSTAWA\nArt. 1. Kodeks.'
    const r = await parse(text, { start: text.indexOf('Załącznik') })
    expect(r.units.map((u) => u.text)).toEqual(['Art. 1. Kodeks.'])
    expect(r.units[0]?.start).toBe(text.indexOf('Art. 1. Kodeks.'))
  })

  it('maps units to pages', async () => {
    const text = 'Art. 1. A.\nArt. 2. B.'
    const r = await parse(text, {
      pageOffsets: [
        { page: 1, start: 0, end: 10 },
        { page: 2, start: 11, end: 21 },
      ],
    })
    expect(r.units.map((u) => [u.pageFrom, u.pageTo])).toEqual([[1, 1], [2, 2]])
  })
})

describe('older PDFs without superscripts', () => {
  it('restores superscripts of articles and paragraphs from the numbering', async () => {
    const r = await parse('Art. 22. § 1. A.\n§ 11. B.\n§ 12. C.\n§ 2. D.\nArt. 221. § 1. E.\nArt. 221a. F.\nArt. 23. G.')
    expect(r.stats.flattenedSuperscripts).toBe(true)
    expect(paths(r)).toEqual([
      'art=22',
      'art=22/par=1',
      'art=22/par=1^1',
      'art=22/par=1^2',
      'art=22/par=2',
      'art=22^1',
      'art=22^1/par=1',
      'art=22^1a',
      'art=23',
    ])
    expect(r.units[5]).toMatchObject({ label: 'Art. 22¹', text: 'Art. 22¹. § 1. E.' })
    expect(r.units[0]?.text).toBe('Art. 22. § 1. A.\n§ 1¹. B.\n§ 1². C.\n§ 2. D.')
  })

  it('is off when the text has superscripts', async () => {
    const r = await parse('Art. 22. A.\nArt. 22¹. B.\nArt. 221. C.')
    expect(r.stats.flattenedSuperscripts).toBe(false)
    expect(paths(r)).toEqual(['art=22', 'art=22^1', 'art=221'])
  })
})

describe('repairs of cleaner output', () => {
  it('splits units glued into the previous paragraph', async () => {
    const r = await parse('Art. 1. § 1. Tekst. § 2. Drugi. Art. 2. Trzeci (uchylony)17) Art. 3.18) § 1. Czwarty.')
    expect(paths(r)).toEqual(['art=1', 'art=1/par=1', 'art=1/par=2', 'art=2', 'art=3', 'art=3/par=1'])
    expect(r.stats.gluedSplits).toBe(3)
  })

  it('does not split in-text references', async () => {
    const r = await parse('Art. 1. Stosuje się art. 5 § 2. Przepis § 3 nie narusza art. 7. Ponadto.')
    expect(paths(r)).toEqual(['art=1'])
  })

  it('drops footnote texts left in the body', async () => {
    const r = await parse('Art. 1. § 1. Tekst:\n1) a,\n2) b.\n85) W brzmieniu ustalonym przez art. 1.\n§ 2. Dalej.')
    expect(paths(r)).toEqual(['art=1', 'art=1/par=1', 'art=1/par=1/pkt=1', 'art=1/par=1/pkt=2', 'art=1/par=2'])
    expect(r.stats.leftoverFootnotes).toBe(1)
  })
})

describe('two versions of a provision', () => {
  const text = 'Art. 9.¹⁾ Stare brzmienie.\nArt. 9.²⁾ Nowe brzmienie.\nArt. 10. Dalej.'
  it('marks the second one as the future variant (confirmed by the footnote)', async () => {
    const r = await parse(text, {
      footnotes: [{ label: '1', page: 1, pages: [1], text: 'W tym brzmieniu obowiązuje do wejścia w życie zmiany, o której mowa w odnośniku 2.' }],
    })
    expect(r.units.map((u) => [u.path, u.variant])).toEqual([
      ['art=9', null],
      ['art=9@future', 'future'],
      ['art=10', null],
    ])
    expect(r.warnings).toEqual([])
  })
  it('warns when the footnote is missing', async () => {
    const r = await parse(text)
    expect(r.units[1]?.path).toBe('art=9@future')
    expect(r.warnings.join()).toContain('bez przypisu')
  })
})

describe('content hash', () => {
  it('ignores footnote references and whitespace, reacts to wording', async () => {
    const a = await parse('Art. 1.¹⁾ § 1. Ala ma kota.')
    const b = await parse('Art. 1.¹⁴⁾ § 1. Ala  ma kota.')
    const c = await parse('Art. 1. § 1. Ala ma psa.')
    expect(a.units[0]?.contentHash).toBe(b.units[0]?.contentHash)
    expect(a.units[1]?.contentHash).toBe(b.units[1]?.contentHash)
    expect(a.units[0]?.contentHash).not.toBe(c.units[0]?.contentHash)
  })
  it('of an article changes when a descendant changes', async () => {
    const a = await parse('Art. 1. § 1. A.\n§ 2. B.')
    const b = await parse('Art. 1. § 1. A.\n§ 2. C.')
    expect(a.units[0]?.contentHash).not.toBe(b.units[0]?.contentHash)
    expect(a.units[1]?.contentHash).toBe(b.units[1]?.contentHash)
  })
  it('uses the injected hash function', async () => {
    const r = await parseCodeText('Art. 1. A.', { sha256: async (s) => `h:${s}` })
    expect(r.units[0]?.contentHash).toBe('h:Art. 1. A.')
  })
})

describe('removeIsapStamps', () => {
  it('removes ISAP stamps at the top of pages and returns the stamp date', () => {
    const r = removeIsapStamps([
      '©Kancelaria Sejmu s. 1/78\n2026-10-20\nDz. U. 2026 poz. 1342\nOBWIESZCZENIE',
      'Dziennik Ustaw – 2 – Poz. 1342\n2026-10-20\n§ 3. A.\n§ 4. B.\n§ 5. C.\n2026-10-20',
    ])
    expect(r.pages).toEqual(['OBWIESZCZENIE', 'Dziennik Ustaw – 2 – Poz. 1342\n§ 3. A.\n§ 4. B.\n§ 5. C.\n2026-10-20'])
    expect(r).toMatchObject({ removed: 4, stampDate: '2026-10-20' })
  })
  it('leaves original Dziennik pages untouched', () => {
    const pages = ['DZIENNIK USTAW\nPoz. 1245', 'Dziennik Ustaw – 2 – Poz. 1245\nArt. 6. Tekst.']
    expect(removeIsapStamps(pages)).toEqual({ pages, removed: 0, stampDate: null })
  })
})
