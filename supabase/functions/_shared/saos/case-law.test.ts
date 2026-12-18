import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  articleMentionRe,
  courtName,
  findCaseLaw,
  htmlToText,
  mentionFragment,
  parseReferencedPaths,
  parseRegulationItem,
  referencedPathsFor,
  refersToArticle,
  toCaseLawRow,
} from './case-law.ts'
import { SaosClient, type SaosJudgment, type SaosSearchResult } from './client.ts'

const SAMPLES = new URL('../../../../data/samples/saos/', import.meta.url)
const load = <T>(name: string): T => JSON.parse(readFileSync(new URL(name, SAMPLES), 'utf8')) as T

const judgment = load<{ data: SaosJudgment }>('judgment_557152.json').data
const search = load<SaosSearchResult>('search_kp_art22_lawcode.json')

describe('parseRegulationItem', () => {
  it.each([
    ['art. 22', 'art=22'],
    ['art. 22 § 1(1)', 'art=22/par=1^1'],
    ['art. 23(1)', 'art=23^1'],
    ['art. 18(3a) § 2', 'art=18^3a/par=2'],
    ['art. 30 ust. 1 pkt 2 lit. a', 'art=30/ust=1/pkt=2/lit=a'],
    ['art. 365 § 1(1)', 'art=365/par=1^1'],
    ['§ 2', null],
    ['zob. art. 5', null],
  ])('%s → %s', (item, expected) => {
    expect(parseRegulationItem(item)).toBe(expected)
  })
})

describe('referenced regulations (judgment_557152.json)', () => {
  it('parses the KP list from the text field', () => {
    const kp = judgment.referencedRegulations.find((r) => r.journalEntry === 141)!
    expect(parseReferencedPaths(kp.text)).toEqual([
      'art=22',
      'art=22/par=1',
      'art=22/par=1^1',
      'art=22/par=1^2',
      'art=3^1',
      'art=300',
      'art=31',
      'art=31/par=2',
      'art=8',
    ])
  })

  it('keeps only the requested act (by year/entry)', () => {
    const kp = referencedPathsFor(judgment, '1974/141')
    expect(kp).toContain('art=22/par=1^1')
    expect(kp).not.toContain('art=189') // KPC
    expect(referencedPathsFor(judgment, '1964/296')).toContain('art=189')
    expect(referencedPathsFor(judgment, '1964/93')).toContain('art=353^1')
  })

  it('refersToArticle matches the article and its parts only', () => {
    const kp = referencedPathsFor(judgment, '1974/141')
    expect(refersToArticle(kp, 'art=22')).toBe(true)
    expect(refersToArticle(kp, 'art=3^1')).toBe(true)
    expect(refersToArticle(kp, 'art=3')).toBe(false)
    expect(refersToArticle(kp, 'art=2')).toBe(false)
    expect(refersToArticle(['art=22^1'], 'art=22')).toBe(false)
  })
})

describe('text fragment', () => {
  it('htmlToText strips tags and decodes entities', () => {
    expect(htmlToText('<p>Sygn.&nbsp;akt</p><div><h2>WYROK</h2> art.&#160;22 &sect; 1 &amp; x</div>')).toBe('Sygn. akt WYROK art. 22 § 1 & x')
  })

  it('articleMentionRe distinguishes 22 from 22¹ and 220', () => {
    const re22 = articleMentionRe('art=22')
    expect(re22.test('zgodnie z art. 22 § 1 KP')).toBe(true)
    expect(re22.test('art. 220 KP')).toBe(false)
    expect(re22.test('art. 22¹ KP')).toBe(false)
    expect(re22.test('art. 22(1) KP')).toBe(false)
    const re221 = articleMentionRe('art=22^1')
    expect(re221.test('art. 22¹ § 1')).toBe(true)
    expect(re221.test('art. 22(1) KP')).toBe(true)
    expect(re221.test('art. 22 1 § 1 kp')).toBe(true)
    expect(re221.test('art. 22 § 1')).toBe(false)
  })

  it('mentionFragment cuts a short window around the first mention', () => {
    const text = htmlToText(judgment.textContent)
    const f = mentionFragment(text, articleMentionRe('art=22'))!
    expect(f).toMatch(/art\. 22/)
    expect(f.length).toBeLessThanOrEqual(404)
    expect(f.startsWith('…')).toBe(true)
    expect(mentionFragment('brak wzmianki', articleMentionRe('art=22'))).toBeNull()
  })
})

describe('toCaseLawRow', () => {
  it('builds a case_law row with link, court, date and signature', () => {
    const row = toCaseLawRow(
      { codeEli: 'DU/1974/141', articlePath: 'art=22', contentHash: 'h22' },
      judgment,
      referencedPathsFor(judgment, '1974/141'),
      'fragment',
    )
    expect(row).toMatchObject({
      code_eli: 'DU/1974/141',
      path: 'art=22',
      content_hash: 'h22',
      kind: 'case_law',
      title: 'Wyrok – Sąd Okręgowy Warszawa-Praga w Warszawie, 2026-11-26, VII Pa 49/26',
      content: 'fragment',
      source_url: 'https://www.saos.org.pl/judgments/557152',
    })
    expect(row.details.referenced_paths).toEqual(['art=22', 'art=22/par=1', 'art=22/par=1^1', 'art=22/par=1^2'])
    expect(row.details.keywords).toEqual(['ustalenie istnienia stosunku pracy'])
  })

  it('courtName falls back to the court type', () => {
    expect(courtName({ courtType: 'SUPREME' })).toBe('Sąd Najwyższy')
  })
})

describe('findCaseLaw (fake HTTP on samples)', () => {
  function fakeClient(requests: string[]) {
    const fetchFn = async (input: string | URL | Request) => {
      const url = String(input)
      requests.push(url)
      if (url.includes('/search/judgments')) {
        const page = Number(new URL(url).searchParams.get('pageNumber'))
        const items = page === 0 ? [{ ...search.items[0]!, judgmentDate: '2101-04-14', id: 227221 }, ...search.items] : []
        return Response.json({ ...search, items })
      }
      const id = Number(url.split('/').pop())
      // każde orzeczenie z wyszukiwania podstawiamy próbką szczegółów; 557143 bez KP art. 22
      const data =
        id === 557143
          ? { ...judgment, id, referencedRegulations: judgment.referencedRegulations.filter((r) => r.journalEntry !== 141) }
          : { ...judgment, id }
      return Response.json({ data, links: [] })
    }
    return new SaosClient({ fetch: fetchFn, sleep: async () => {} })
  }

  it('verifies referencedRegulations, skips future dates and known URLs, respects the limit', async () => {
    const requests: string[] = []
    const rows = await findCaseLaw(fakeClient(requests), {
      codeEli: 'DU/1974/141',
      journalEntry: '1974/141',
      articlePath: 'art=22',
      contentHash: 'h22',
      limit: 2,
      today: '2026-12-18',
      skipUrls: new Set(['https://www.saos.org.pl/judgments/556313']),
    })
    expect(rows.map((r) => r.details.saos_id)).toEqual([557152, 556993])
    const searchUrl = new URL(requests[0]!)
    expect(searchUrl.searchParams.get('lawJournalEntryCode')).toBe('1974/141')
    expect(searchUrl.searchParams.get('all')).toBe('"art. 22"')
    expect(searchUrl.searchParams.get('sortingField')).toBe('JUDGMENT_DATE')
    expect(requests.some((u) => u.endsWith('/judgments/227221'))).toBe(false) // data z przyszłości
    expect(requests.some((u) => u.endsWith('/judgments/556313'))).toBe(false) // już zapisane
    expect(rows[0]!.content).toMatch(/art\. 22/)
  })

  it('caps the number of detail requests', async () => {
    const requests: string[] = []
    const rows = await findCaseLaw(fakeClient(requests), {
      codeEli: 'DU/1974/141',
      journalEntry: '1974/141',
      articlePath: 'art=3',
      contentHash: 'h3',
      limit: 5,
      maxDetails: 3,
      today: '2026-12-18',
    })
    expect(rows).toEqual([])
    expect(requests.filter((u) => /\/judgments\/\d+$/.test(u))).toHaveLength(3)
  })

  it('rejects non-article paths', async () => {
    await expect(
      findCaseLaw(fakeClient([]), { codeEli: 'x', journalEntry: '1974/141', articlePath: 'art=22/par=1', contentHash: 'h', limit: 1, today: '2026-12-18' }),
    ).rejects.toThrow(RangeError)
  })
})

describe('SaosClient', () => {
  it('retries on 429/5xx and unwraps judgment data', async () => {
    let calls = 0
    const client = new SaosClient({
      sleep: async () => {},
      fetch: async () => {
        calls++
        if (calls < 3) return new Response('busy', { status: calls === 1 ? 429 : 503 })
        return Response.json({ data: judgment, links: [] })
      },
    })
    const j = await client.getJudgment(557152)
    expect(j.courtCases[0]!.caseNumber).toBe('VII Pa 49/26')
    expect(calls).toBe(3)
  })

  it('does not retry 4xx', async () => {
    let calls = 0
    const client = new SaosClient({ sleep: async () => {}, fetch: async () => (calls++, new Response('bad', { status: 400 })) })
    await expect(client.search({ lawJournalEntryCode: '1974/24/141' })).rejects.toThrow(/SAOS 400/)
    expect(calls).toBe(1)
  })
})
