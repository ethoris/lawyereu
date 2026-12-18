import { readFileSync } from 'node:fs'
import { extractText } from 'unpdf'
import { describe, expect, it } from 'vitest'
import { cleanActText } from '../text/clean.ts'
import { extractPages } from '../text/extract.ts'
import { parseCodeText } from './parse.ts'
import { articlePathOf, isContentPath, pathToCitation, pathValueToDisplay } from './path.ts'

describe('pathToCitation', () => {
  it.each([
    ['art=22', 'art. 22'],
    ['art=22^1/par=1/pkt=2', 'art. 22¹ § 1 pkt 2'],
    ['art=18^3a/par=5/pkt=1/lit=b', 'art. 18³ᵃ § 5 pkt 1 lit. b'],
    ['art=40/ust=2', 'art. 40 ust. 2'],
    ['art=266-280', 'art. 266–280'],
    ['art=94^3@future/par=4', 'art. 94³ § 4 (brzmienie przyszłe)'],
    ['art=94/pkt=2b@future', 'art. 94 pkt 2b (brzmienie przyszłe)'],
    ['art=10/par=2/pkt=1/tiret=2', 'art. 10 § 2 pkt 1 tiret 2'],
    ['art=5/par=1~2', 'art. 5 § 1'],
  ])('%s → %s', (path, expected) => {
    expect(pathToCitation(path)).toBe(expected)
  })

  it('returns unknown paths unchanged', () => {
    expect(pathToCitation('dzial=DRUGI/rozdzial=I')).toBe('dzial=DRUGI/rozdzial=I')
  })
})

describe('helpers', () => {
  it('pathValueToDisplay', () => {
    expect(pathValueToDisplay('22^1')).toBe('22¹')
    expect(pathValueToDisplay('1^1-1^3')).toBe('1¹–1³')
  })
  it('articlePathOf keeps the article variant', () => {
    expect(articlePathOf('art=22/par=1/pkt=2')).toBe('art=22')
    expect(articlePathOf('art=94^3@future/par=1')).toBe('art=94^3@future')
    expect(articlePathOf('art=18^3a/par=2@future')).toBe('art=18^3a')
  })
  it('isContentPath accepts content paths only', () => {
    expect(isContentPath('art=22^1/par=1/pkt=2')).toBe(true)
    expect(isContentPath('art=94^3@future/par=4/pkt=1')).toBe(true)
    expect(isContentPath('dzial=DRUGI')).toBe(false)
    expect(isContentPath("art=1'; drop table x")).toBe(false)
    expect(isContentPath('art=1/' + 'par=1/'.repeat(30))).toBe(false)
  })
})

describe('real data (KP 2026)', () => {
  it('every content path produced by the parser is accepted and citable', async () => {
    const data = new Uint8Array(readFileSync(new URL('../../../../data/samples/eli/kp_tj_2026_1245.pdf', import.meta.url)))
    const c = cleanActText((await extractPages(data, extractText)).pages)
    const r = await parseCodeText(c.cleanText, { start: c.annexStart, footnotes: c.footnotes })
    const content = r.units.filter((u) => ['art', 'par', 'ust', 'pkt', 'lit', 'tiret'].includes(u.unitType))
    expect(content.length).toBeGreaterThan(2000)
    expect(content.filter((u) => !isContentPath(u.path)).map((u) => u.path)).toEqual([])
    expect(content.filter((u) => pathToCitation(u.path) === u.path).map((u) => u.path)).toEqual([])
    expect(r.units.filter((u) => !['art', 'par', 'ust', 'pkt', 'lit', 'tiret'].includes(u.unitType)).some((u) => isContentPath(u.path))).toBe(false)
  }, 60_000)
})
