import { describe, expect, it } from 'vitest'
import { isOfficialUrl, type OfficialEntry, toOfficialRows, validateEntry } from './official.ts'

const entry = (over: Partial<OfficialEntry> = {}): OfficialEntry => ({
  code: 'kp',
  article: '152',
  title: 'Urlop wypoczynkowy',
  publisher: 'Państwowa Inspekcja Pracy',
  url: 'https://www.pip.gov.pl/porady/urlop',
  lead: 'Pracownikowi przysługuje prawo do corocznego, nieprzerwanego, płatnego urlopu.',
  checked_at: '2026-12-18',
  ...over,
})

describe('isOfficialUrl', () => {
  it('przepuszcza tylko domeny urzędowe po https', () => {
    expect(isOfficialUrl('https://www.gov.pl/web/rodzina/alimenty')).toBe(true)
    expect(isOfficialUrl('https://bip.brpo.gov.pl/pl/content/x')).toBe(true)
    expect(isOfficialUrl('https://www.zus.pl/swiadczenia')).toBe(true)
    expect(isOfficialUrl('https://www.infor.pl/prawo/urlop')).toBe(false)
    expect(isOfficialUrl('https://gov.pl.example.com/x')).toBe(false)
    expect(isOfficialUrl('http://www.gov.pl/x')).toBe(false)
    expect(isOfficialUrl('nie-url')).toBe(false)
  })
})

describe('validateEntry', () => {
  it('zgłasza problemy wpisu', () => {
    expect(validateEntry(entry())).toEqual([])
    expect(validateEntry(entry({ article: '94^3' }))).toEqual([])
    expect(validateEntry(entry({ code: 'xx', url: 'https://kancelaria.pl/x', lead: 'a'.repeat(301) }))).toHaveLength(3)
  })
})

describe('toOfficialRows', () => {
  it('mapuje wpisy na wiersze explanations, pomija brakujące artykuły i duplikaty', () => {
    const hashes: Record<string, string> = { 'DU/1974/141|art=152': 'h152' }
    const { rows, skipped } = toOfficialRows(
      [entry(), entry(), entry({ article: '999' }), entry({ url: 'https://blog.example.com' })],
      (codeEli, path) => hashes[`${codeEli}|${path}`] ?? null,
    )
    expect(rows).toEqual([
      {
        code_eli: 'DU/1974/141',
        path: 'art=152',
        content_hash: 'h152',
        kind: 'official',
        title: 'Urlop wypoczynkowy',
        content: 'Pracownikowi przysługuje prawo do corocznego, nieprzerwanego, płatnego urlopu.',
        source_url: 'https://www.pip.gov.pl/porady/urlop',
        details: { publisher: 'Państwowa Inspekcja Pracy', checked_at: '2026-12-18' },
      },
    ])
    expect(skipped.map((s) => s.reason)).toEqual([
      'brak art=999 w bieżącej wersji KP',
      'adres spoza domen urzędowych: https://blog.example.com',
    ])
  })
})
