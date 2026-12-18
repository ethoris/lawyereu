import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  articleCandidates,
  normalizeArticleNumber,
  parseCodeAmendments,
  parseInstruction,
  resolveArticles,
} from './amendments.ts'

// Teksty aktów zmieniających kodeksy: PDF z API ELI → unpdf → cleanActText (data/samples/eli/amending).
const sample = (eli: string): string =>
  readFileSync(resolve(__dirname, `../../../../data/samples/eli/amending/${eli}.clean.txt`), 'utf8')

const ops = (r: { articles: { article: string; op: string }[] }) => r.articles.map((a) => `${a.op}:${a.article}`)

describe('normalizeArticleNumber', () => {
  it('zamienia indeksy górne na zapis ze ścieżek code_units', () => {
    expect(normalizeArticleNumber('22¹ᵈ')).toBe('22^1d')
    expect(normalizeArticleNumber('18³ᵃ')).toBe('18^3a')
    expect(normalizeArticleNumber('607ya')).toBe('607ya')
    expect(normalizeArticleNumber('42')).toBe('42')
  })
})

describe('parseInstruction', () => {
  it('rozpoznaje zmianę, dodanie i uchylenie', () => {
    expect(parseInstruction('w art. 42:')).toEqual([{ article: '42', op: 'change' }])
    expect(parseInstruction('w art. 84 § 2 otrzymuje brzmienie:')).toEqual([{ article: '84', op: 'change' }])
    expect(parseInstruction('art. 63¹ i art. 63² otrzymują brzmienie:')).toEqual([
      { article: '63^1', op: 'change' },
      { article: '63^2', op: 'change' },
    ])
    expect(parseInstruction('w art. 22 i 23 wyrazy')).toEqual([
      { article: '22', op: 'change' },
      { article: '23', op: 'change' },
    ])
    expect(parseInstruction('po art. 607y dodaje się art. 607ya w brzmieniu:')).toEqual([
      { article: '607ya', op: 'add', after: '607y' },
    ])
    expect(parseInstruction('uchyla się art. 99 i 100;')).toEqual([
      { article: '99', op: 'repeal' },
      { article: '100', op: 'repeal' },
    ])
    expect(parseInstruction('w dziale II tytuł otrzymuje brzmienie:')).toEqual([])
  })
})

describe('parseCodeAmendments – prawdziwe akty', () => {
  it('DU/2026/1466: art. 2 zmienia Kodeks karny (lista zmian, cytaty pominięte)', () => {
    const r = parseCodeAmendments(sample('DU_2026_1466'), 'Kodeks karny')
    expect(r.found).toBe(true)
    expect(ops(r)).toEqual(['change:42', 'change:84'])
    // art. 3 tej ustawy zmienia inną ustawę – nie wlicza się
    expect(ops(r)).not.toContain('change:102')
  })

  it('DU/2026/882: KPK – zmiany i dodany artykuł z literami', () => {
    const r = parseCodeAmendments(sample('DU_2026_882'), 'Kodeks postępowania karnego')
    expect(ops(r)).toEqual(['change:607k', 'change:607m', 'change:607t', 'add:607ya', 'change:607zb'])
  })

  it('DU/2026/901: jedna zmiana w zdaniu nagłówka; „Kodeks karny skarbowy” to nie Kodeks karny', () => {
    expect(ops(parseCodeAmendments(sample('DU_2026_901'), 'Kodeks postępowania karnego'))).toEqual(['change:87'])
    expect(parseCodeAmendments(sample('DU_2026_901'), 'Kodeks karny').found).toBe(false)
  })

  it('DU/2026/830: KPC art. 4¹ (indeks zachowany w PDF)', () => {
    expect(ops(parseCodeAmendments(sample('DU_2026_830'), 'Kodeks postępowania cywilnego'))).toEqual(['change:4^1'])
  })

  it('DU/2026/473: Kodeks pracy art. 281–283; wzmianki o KP w innych artykułach się nie liczą', () => {
    expect(ops(parseCodeAmendments(sample('DU_2026_473'), 'Kodeks pracy'))).toEqual([
      'change:281',
      'change:282',
      'change:283',
    ])
  })

  it('dodany cały dział: nowe artykuły z nagłówków w cytacie', () => {
    const text = [
      'Art. 115. W ustawie z dnia 17 listopada 1964 r. – Kodeks postępowania cywilnego (Dz. U. z 2026 r. poz. 468) w części pierwszej po dziale IVf dodaje się dział IVfa w brzmieniu:',
      '„Dział IVfa Postępowanie w sprawach z zakresu sztucznej inteligencji',
      'Art. 479⁸⁸ᵃ. Sąd Okręgowy w Warszawie jest właściwy w sprawach odwołań, o których mowa w art. 12.',
      'Art. 479⁸⁸ᵇ. Odwołanie wnosi się w terminie miesiąca.”.',
      'Art. 116. Ustawa wchodzi w życie po upływie 14 dni od dnia ogłoszenia.',
    ].join('\n')
    expect(ops(parseCodeAmendments(text, 'Kodeks postępowania cywilnego'))).toEqual(['add:479^88a', 'add:479^88b'])
  })

  it('akt bez zmian kodeksu', () => {
    expect(parseCodeAmendments(sample('DU_2026_1466'), 'Kodeks pracy')).toEqual({ found: false, articles: [] })
  })
})

describe('resolveArticles – zgubione indeksy górne', () => {
  it('kandydaci numeru bez indeksu', () => {
    expect(articleCandidates('631')).toEqual(['631', '63^1', '6^31'])
    expect(articleCandidates('183a')).toEqual(['183a', '18^3a', '1^83a'])
    expect(articleCandidates('22^1')).toEqual(['22^1'])
  })

  it('DU/2026/473 KPC: „631” to art. 63¹ (treść bliższa nowemu brzmieniu), „7556” dodany po 755⁵', () => {
    const parsed = parseCodeAmendments(sample('DU_2026_473'), 'Kodeks postępowania cywilnego')
    const existing = new Map([
      ['631', 'Art. 631. (uchylony)'],
      ['63^1', 'Art. 63¹. W sprawach o ustalenie istnienia lub treści stosunku pracy inspektorzy pracy mogą wytaczać powództwa na rzecz obywateli'],
      ['63^2', 'Art. 63². W sprawach wymienionych w art. 63¹ do inspektorów pracy stosuje się odpowiednio przepisy o prokuratorze.'],
      ['398^2', 'Art. 398². § 1. Skarga kasacyjna jest niedopuszczalna'],
      ['460', 'Art. 460.'], ['461', 'Art. 461.'], ['465', 'Art. 465.'], ['476', 'Art. 476.'],
      ['755^5', 'Art. 755⁵.'],
    ])
    const r = resolveArticles(parsed.articles, existing)
    expect(r.map((a) => `${a.op}:${a.article}`)).toEqual([
      'change:63^1',
      'change:63^2',
      'change:398^2',
      'change:460',
      'change:461',
      'change:465',
      'change:476',
      'add:755^6',
    ])
    expect(r.every((a) => a.resolved)).toBe(true)
  })

  it('numer, którego nie ma w kodeksie, oznacza jako nierozpoznany', () => {
    expect(resolveArticles([{ article: '9999', op: 'change' }], new Map())).toEqual([
      { article: '9999', op: 'change', resolved: false },
    ])
  })
})
