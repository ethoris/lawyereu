import { readFileSync } from 'node:fs'
import { extractText } from 'unpdf'
import { beforeAll, describe, expect, it } from 'vitest'
import { CLEANER_VERSION, cleanActText, type CleanResult } from './clean.ts'
import { extractPages } from './extract.ts'

const SAMPLES = new URL('../../../../data/samples/eli/', import.meta.url)

async function pdfPages(file: string): Promise<string[]> {
  const data = new Uint8Array(readFileSync(new URL(file, SAMPLES)))
  const { pages } = await extractPages(data, extractText)
  return pages
}

function lines(text: string): string[] {
  return text.split('\n')
}

// ---------------------------------------------------------------------------
// Real data: Kodeks pracy, tekst jednolity DU/2026/1245 (97 pages)
// ---------------------------------------------------------------------------

describe('cleanActText – Kodeks pracy (DU/2026/1245)', () => {
  let pages: string[]
  let r: CleanResult

  beforeAll(async () => {
    pages = await pdfPages('kp_tj_2026_1245.pdf')
    r = cleanActText(pages)
  }, 60_000)

  it('removes all 96 running page headers', () => {
    expect(pages).toHaveLength(97)
    expect(r.stats.headersRemoved).toBe(96)
    expect(r.cleanText).not.toMatch(/Dziennik Ustaw – \d+ – Poz\./)
    // masthead of page 1 is kept
    expect(r.cleanText.startsWith('DZIENNIK USTAW\nRZECZYPOSPOLITEJ POLSKIEJ\nWarszawa, dnia 24 września 2026 r.\nPoz. 1245\nOBWIESZCZENIE\n')).toBe(true)
  })

  it('keeps art. 22 § 1 as one continuous paragraph', () => {
    expect(r.cleanText).toContain(
      '\nArt. 22. § 1. Przez nawiązanie stosunku pracy pracownik zobowiązuje się do wykonywania pracy określonego rodzaju na rzecz pracodawcy i pod jego kierownictwem',
    )
  })

  it('normalises superscript paragraph numbers at art. 22 (§ 1¹, § 1²)', () => {
    const at = r.cleanText.indexOf('\nArt. 22. § 1.')
    const art22 = r.cleanText.slice(at + 1, r.cleanText.indexOf('\nArt. 22¹.', at))
    const ls = lines(art22)
    expect(ls[1]).toBe(
      '§ 1¹. Zatrudnienie w warunkach określonych w § 1 jest zatrudnieniem na podstawie stosunku pracy, bez względu na nazwę zawartej przez strony umowy.',
    )
    expect(ls[2]).toMatch(/^§ 1²\. Nie jest dopuszczalne zastąpienie umowy o pracę umową cywilnoprawną/)
    expect(r.cleanText).not.toMatch(/\d\[[0-9a-z]+\]/)
    expect(r.stats.superscriptsConverted).toBe(530)
  })

  it('merges hyphenated words ("wykony-" + "wania")', () => {
    // page 11: "…przy zachowaniu warunków wykony-\nwania pracy, określonych w § 1."
    expect(pages[10]).toContain('wykony-\nwania pracy, określonych')
    expect(r.cleanText).toContain('przy zachowaniu warunków wykonywania pracy, określonych w § 1.')
    expect(r.cleanText).not.toMatch(/\p{L}-\n/u)
    expect(r.stats.hyphenationsMerged).toBe(615)
    expect(r.stats.compoundHyphensKept).toBe(0)
    // inline compounds stay untouched
    expect(r.cleanText).toContain('społeczno-gospodarczym')
  })

  it('has the expected number of article lines', () => {
    const artLines = lines(r.cleanText).filter((l) => l.startsWith('Art. '))
    expect(artLines).toHaveLength(493)
    const annex = r.annexStart ?? -1
    expect(r.cleanText.slice(annex).startsWith('Załącznik do obwieszczenia Marszałka Sejmu')).toBe(true)
    const codeArtLines = lines(r.cleanText.slice(annex)).filter((l) => l.startsWith('Art. '))
    expect(codeArtLines).toHaveLength(487)
    expect(codeArtLines.filter((l) => /^Art\. \d+[a-z]*[¹²³⁴⁵⁶⁷⁸⁹⁰]/.test(l))).toHaveLength(210)
    const labels = new Set(codeArtLines.map((l) => /^Art\. (\S+?)\./.exec(l)?.[1]))
    expect(labels.size).toBe(484) // 18³ᵈ, 18³ᵉ and 94³ are printed in two versions (current + future)
    expect(codeArtLines).toContain('Art. 266–280.⁵²⁾') // "(uchylone)" is in the footnote
    expect(r.cleanText).toContain('\nArt. 18³ᵈ.¹¹⁾ Osoba, wobec której pracodawca naruszył')
  })

  it('returns correct page offsets', () => {
    const offs = r.pageOffsets
    expect(offs).toHaveLength(97)
    expect(offs[0]).toEqual({ page: 1, start: 0, end: expect.any(Number) as number })
    for (let i = 1; i < offs.length; i++) {
      const prev = offs[i - 1]
      const cur = offs[i]
      expect(cur?.page).toBe(i + 1)
      expect(cur?.start).toBeGreaterThanOrEqual(prev?.end ?? Infinity)
      expect(cur?.end).toBeGreaterThan(cur?.start ?? Infinity)
    }
    expect(offs[96]?.end).toBe(r.cleanText.length)
    const pageText = (n: number): string => r.cleanText.slice(offs[n - 1]?.start, offs[n - 1]?.end)
    expect(pageText(2).startsWith('Art. 6. Uprawnienia pracownicze')).toBe(true)
    expect(pageText(5).startsWith('Preambuła (uchylona)\nDZIAŁ PIERWSZY')).toBe(true)
    expect(pageText(11).startsWith('Rozdział IIb\nNadzór i kontrola przestrzegania prawa pracy\nArt. 18⁴.')).toBe(true)
    expect(pageText(11)).toContain('Art. 22. § 1. Przez nawiązanie stosunku pracy')
    // footnote text is not part of the page text
    expect(pageText(11)).not.toContain('W brzmieniu ustalonym przez art. 1 pkt 2 ustawy, o której mowa w odnośniku 10')
  })

  it('moves page-bottom footnotes to `footnotes` and marks references', () => {
    expect(r.footnotes.map((f) => f.label)).toEqual([
      'a', 'b', ...Array.from({ length: 62 }, (_, i) => String(i + 1)),
    ])
    const fn1 = r.footnotes.find((f) => f.label === '1')
    expect(fn1?.pages).toEqual([4, 5])
    expect(fn1?.text.startsWith('Niniejsza ustawa dokonuje w zakresie swojej regulacji wdrożenia')).toBe(true)
    expect(fn1?.text).toContain('\n21) dyrektywy 98/24/WE')
    expect(fn1?.text.endsWith('dotyczą ogłoszenia tych aktów w Dzienniku Urzędowym Unii Europejskiej – wydanie specjalne.')).toBe(true)
    expect(r.footnotes.find((f) => f.label === '14')).toEqual({
      label: '14',
      page: 11,
      pages: [11],
      text: 'W brzmieniu ustalonym przez art. 1 pkt 2 ustawy, o której mowa w odnośniku 10.',
    })
    expect(r.cleanText).toContain('\nKodeks pracy¹⁾\n')
    expect(r.cleanText).toContain('\n6)¹⁴⁾ przebieg dotychczasowego zatrudnienia')
    expect(r.cleanText).toContain('\n§ 2.⁵⁾ Równe traktowanie w zatrudnieniu')
    expect(r.cleanText).toContain('z późn. zm.ᵃ⁾) albo')
    expect(r.cleanText).not.toContain('dyrektywy 98/24/WE')
    expect(r.cleanText).not.toMatch(/^\d+\) (W brzmieniu|Dodany|Ze zmian)/m)
  })

  it('reports only the one doubtful line join', () => {
    expect(r.warnings).toHaveLength(1)
    expect(r.warnings[0]).toContain('8. tygodnia po porodzie')
    expect(r.cleanText).toContain('do upływu 8. tygodnia po porodzie;')
  })
})

// ---------------------------------------------------------------------------
// Real data: ordinary acts from 2026 (not consolidated texts)
// ---------------------------------------------------------------------------

describe('cleanActText – ustawa DU/2026/1656 (1 page)', () => {
  let r: CleanResult
  beforeAll(async () => {
    r = cleanActText(await pdfPages('act_DU_2026_1656.pdf'))
  }, 30_000)

  it('cleans an ordinary act', () => {
    expect(r.warnings).toEqual([])
    expect(r.pageOffsets).toEqual([{ page: 1, start: 0, end: r.cleanText.length }])
    expect(lines(r.cleanText).slice(4, 8)).toEqual([
      'USTAWA',
      'z dnia 19 listopada 2026 r.',
      'o zmianie ustawy o ewidencji ludności',
      'Art. 1. W ustawie z dnia 24 września 2010 r. o ewidencji ludności (Dz. U. z 2026 r. poz. 384 i 1206) art. 49a otrzymuje brzmienie:',
    ])
    expect(r.cleanText).toContain('\n„Art. 49a. 1. Podmiotom, o których mowa')
    expect(r.cleanText).toContain('Krajowej Spółdzielczej Kasie Oszczędnościowo-Kredytowej, firmom')
    expect(r.cleanText).toContain('(Dz. U. z 2024 r. poz. 722, z późn. zm.¹⁾), towarzystwom')
    expect(r.cleanText).toContain('\nArt. 3. Ustawa wchodzi w życie z dniem 12 stycznia 2027 r.\nPrezydent Rzeczypospolitej Polskiej: K. Nawrocki')
    expect(r.footnotes.map((f) => f.label)).toEqual(['1', '2'])
    expect(r.footnotes[1]?.text).toBe(
      'Zmiany tekstu jednolitego wymienionej ustawy zostały ogłoszone w Dz. U. z 2026 r. poz. 176, 484, 644, 846, 1074, 1098 i 1206.',
    )
  })
})

describe('cleanActText – ustawa DU/2026/1657 (6 pages)', () => {
  let r: CleanResult
  beforeAll(async () => {
    r = cleanActText(await pdfPages('act_DU_2026_1657.pdf'))
  }, 30_000)

  it('cleans an amending act with quoted provisions', () => {
    expect(r.warnings).toEqual([])
    expect(r.stats.headersRemoved).toBe(5)
    expect(r.cleanText).not.toMatch(/Dziennik Ustaw – \d+ – Poz\./)
    expect(r.pageOffsets).toHaveLength(6)
    expect(r.pageOffsets[5]?.end).toBe(r.cleanText.length)
    expect(r.cleanText).toContain('(Dz. U. z 2026 r. poz. 490, z późn. zm.¹⁾) wprowadza się następujące zmiany:\n1) w art. 16 dodaje się § 4 w brzmieniu:\n„§ 4. Wzory pouczeń')
    expect(r.cleanText).toContain('a) w § 1 zdanie pierwsze i drugie otrzymują brzmienie:\n„Przed pierwszym przesłuchaniem')
    expect(r.footnotes).toHaveLength(1)
    expect(r.cleanText).not.toMatch(/\p{L}-\n/u)
  })
})

// ---------------------------------------------------------------------------
// Unit tests on small synthetic strings – one block per rule
// ---------------------------------------------------------------------------

const clean = (pages: string[]): string => cleanActText(pages).cleanText

describe('whitespace normalisation', () => {
  it('normalises NBSP, tabs, repeated spaces, CRLF, empty lines and trailing spaces', () => {
    expect(clean(['Art. 1. Ala\t ma   kota. \r\n\r\n  Art. 2. Pies.  '])).toBe('Art. 1. Ala ma kota.\nArt. 2. Pies.')
  })
  it('removes soft hyphens; a soft hyphen at line end always merges', () => {
    expect(clean(['Art. 1. wy­kony­\nwania pracy.'])).toBe('Art. 1. wykonywania pracy.')
  })
  it('applies NFC normalisation', () => {
    expect(clean(['Art. 1. Zażółć.'])).toBe('Art. 1. Zażółć.')
  })
})

describe('page headers and page numbers', () => {
  it('removes running headers (en dash and hyphen, DU and MP)', () => {
    const r = cleanActText(['Art. 1. Tekst.', 'Dziennik Ustaw – 2 – Poz. 1245\nArt. 2. Tekst.', 'Monitor Polski - 3 - Poz. 7\nArt. 3. Tekst.'])
    expect(r.cleanText).toBe('Art. 1. Tekst.\nArt. 2. Tekst.\nArt. 3. Tekst.')
    expect(r.stats.headersRemoved).toBe(2)
    expect(r.warnings).toEqual([])
  })
  it('does not remove a header-like phrase inside a sentence', () => {
    expect(clean(['Art. 1. Zob. Dziennik Ustaw – 2 – Poz. 5 oraz inne.'])).toBe('Art. 1. Zob. Dziennik Ustaw – 2 – Poz. 5 oraz inne.')
  })
  it('removes a bare page number equal to the page number only', () => {
    const r = cleanActText(['Art. 1. Tekst.', '2\nArt. 2. Tekst\n7\nkoniec.'])
    expect(r.stats.pageNumbersRemoved).toBe(1)
    expect(r.cleanText).toBe('Art. 1. Tekst.\nArt. 2. Tekst 7 koniec.')
  })
  it('warns when headers are missing on later pages', () => {
    expect(cleanActText(['Art. 1. A.', 'Art. 2. B.']).warnings[0]).toMatch(/nagłówków stron/)
  })
  it('can be disabled', () => {
    expect(clean(['Art. 1. A.', 'Dziennik Ustaw – 2 – Poz. 1\nArt. 2. B.'])).not.toContain('Dziennik')
    expect(cleanActText(['Art. 1. A.', 'Dziennik Ustaw – 2 – Poz. 1\nArt. 2. B.'], { removePageHeaders: false }).cleanText)
      .toBe('Art. 1. A. Dziennik Ustaw – 2 – Poz. 1\nArt. 2. B.')
  })
})

describe('hyphenation', () => {
  it('merges letter-hyphen-newline-lowercase (also across pages)', () => {
    expect(clean(['Art. 1. Pracownik zobowiązuje się do wykony-\nwania pracy.'])).toBe('Art. 1. Pracownik zobowiązuje się do wykonywania pracy.')
    expect(clean(['Art. 1. Ustawa zmie-', 'Dziennik Ustaw – 2 – Poz. 1\nniana w art. 2.'])).toBe('Art. 1. Ustawa zmieniana w art. 2.')
  })
  it('does NOT merge a dash at line end (en dash / spaced hyphen)', () => {
    expect(clean(['Art. 1. a pracodawca –\ndo zatrudniania.'])).toBe('Art. 1. a pracodawca – do zatrudniania.')
    expect(clean(['Art. 1. a pracodawca -\ndo zatrudniania.'])).toBe('Art. 1. a pracodawca - do zatrudniania.')
  })
  it('does NOT merge when a digit precedes the hyphen', () => {
    expect(clean(['Art. 1. w art. 5-\n7 ustawy.'])).toBe('Art. 1. w art. 5- 7 ustawy.')
  })
  it('keeps the hyphen of a compound repeated at the start of the next line ("cywilno-" / "-prawny")', () => {
    expect(clean(['Art. 1. umowa cywilno-\n-prawna.'])).toBe('Art. 1. umowa cywilno-prawna.')
  })
  it('keeps the hyphen when the next part starts with a capital ("Oszczędnościowo-" / "Kredytowej")', () => {
    expect(clean(['Art. 1. Kasie Oszczędnościowo-\nKredytowej.'])).toBe('Art. 1. Kasie Oszczędnościowo-Kredytowej.')
    expect(clean(['Art. 1. Kasie Oszczędnoś-\nciowo-Kredytowej.'])).toBe('Art. 1. Kasie Oszczędnościowo-Kredytowej.')
  })
  it('keeps the hyphen of a compound known from the same act ("społeczno-gospodarczym")', () => {
    const r = cleanActText(['Art. 1. cel społeczno-gospodarczy.\nArt. 2. przeznaczenie społeczno-\ngospodarcze.'])
    expect(r.cleanText).toBe('Art. 1. cel społeczno-gospodarczy.\nArt. 2. przeznaczenie społeczno-gospodarcze.')
    expect(r.stats.compoundHyphensKept).toBe(1)
  })
  it('merges when the joined form is also known ("pracodawca" written both ways is a division)', () => {
    expect(clean(['Art. 1. Praco-\ndawca i pracodawca.'])).toBe('Art. 1. Pracodawca i pracodawca.')
  })
  it('does NOT merge with a following lettered point', () => {
    expect(clean(['Art. 1. Wyrazy:\n1) foo-\na) bar.'])).toBe('Art. 1. Wyrazy:\n1) foo- a) bar.')
  })
})

describe('superscript indices', () => {
  it('converts [n] after article / paragraph numbers', () => {
    expect(clean(['Art. 22[1]. § 1[2]. Tekst art. 18[3a] § 1 i art. 94[3ca] oraz § 1[12].'])).toBe(
      'Art. 22¹. § 1². Tekst art. 18³ᵃ § 1 i art. 94³ᶜᵃ oraz § 1¹².',
    )
  })
  it('does NOT convert a stand-alone bracket ("[1]" citation marker)', () => {
    expect(clean(['Art. 1. Zob. [1] oraz [2a].\n[3] Tekst.'])).toBe('Art. 1. Zob. [1] oraz [2a]. [3] Tekst.')
  })
  it('leaves unmappable indices and warns', () => {
    const r = cleanActText(['Art. 22[q]. Tekst.'])
    expect(r.cleanText).toBe('Art. 22[q]. Tekst.')
    expect(r.warnings.join()).toContain('22[q]')
  })
})

describe('footnotes', () => {
  it('extracts referenced footnotes from the bottom of the page', () => {
    const r = cleanActText([
      'USTAWA\nz dnia 1 stycznia 2026 r.\nKodeks pracy1)\nArt. 1. Tekst.2)\nArt. 2. Wylicza:\n1) wejścia w życie;\n2) ogłoszenia.\n1) Niniejsza ustawa wdraża dyrektywy.\n2) W brzmieniu ustalonym przez art. 1\nustawy z dnia 2 lutego 2026 r.',
    ])
    expect(r.cleanText).toBe(
      'USTAWA\nz dnia 1 stycznia 2026 r.\nKodeks pracy¹⁾\nArt. 1. Tekst.²⁾\nArt. 2. Wylicza:\n1) wejścia w życie;\n2) ogłoszenia.',
    )
    expect(r.footnotes).toEqual([
      { label: '1', page: 1, pages: [1], text: 'Niniejsza ustawa wdraża dyrektywy.' },
      { label: '2', page: 1, pages: [1], text: 'W brzmieniu ustalonym przez art. 1 ustawy z dnia 2 lutego 2026 r.' },
    ])
  })
  it('does NOT treat an unreferenced capitalised point as a footnote', () => {
    const r = cleanActText(['Art. 1. Wylicza:\n1) Pierwszy punkt.\n2) Drugi punkt.'])
    expect(r.footnotes).toEqual([])
    expect(r.cleanText).toBe('Art. 1. Wylicza:\n1) Pierwszy punkt.\n2) Drugi punkt.')
  })
  it('does NOT treat a lower-case point as a footnote even if referenced', () => {
    const r = cleanActText(['Art. 1. Tekst1) wylicza:\n1) wejścia w życie;\n2) ogłoszenia.\n1) Przypis.'])
    expect(r.footnotes.map((f) => f.text)).toEqual(['Przypis.'])
    expect(r.cleanText).toBe('Art. 1. Tekst¹⁾ wylicza:\n1) wejścia w życie;\n2) ogłoszenia.')
  })
  it('does NOT convert "N)" that is not a reference ("pkt 1–3)", "(poz. 25)", "CO2)")', () => {
    const r = cleanActText(['Art. 1. Tekst1) (pkt 1–3) (poz. 25) (CO2) art. 22[1]).\n1) Przypis.'])
    expect(r.cleanText).toBe('Art. 1. Tekst¹⁾ (pkt 1–3) (poz. 25) (CO2) art. 22¹).')
  })
  it('handles letter footnotes of the announcement ("zm.a))")', () => {
    const r = cleanActText(['Art. 1. (Dz. U. z 2024 r. poz. 1, z późn. zm.a)) albo (wibracji)\na) Zmiany tekstu jednolitego.'])
    expect(r.cleanText).toBe('Art. 1. (Dz. U. z 2024 r. poz. 1, z późn. zm.ᵃ⁾) albo (wibracji)')
    expect(r.footnotes).toEqual([{ label: 'a', page: 1, pages: [1], text: 'Zmiany tekstu jednolitego.' }])
  })
  it('resumes the numbering after a missed footnote (DU/2025/1490, art. 4)', () => {
    const r = cleanActText([
      'Art. 4. Użyte w ustawie określenia oznaczają:\n1)3) krajowy transport drogowy – podejmowanie działalności;\n' +
        '2) międzynarodowy transport drogowy – wykonywanie działalności.\n' +
        '3) W brzmieniu ustalonym przez art. 1 pkt 2 lit. a ustawy z dnia 21 listopada 2024 r.',
    ])
    expect(r.cleanText).toBe(
      'Art. 4. Użyte w ustawie określenia oznaczają:\n1)³⁾ krajowy transport drogowy – podejmowanie działalności;\n' +
        '2) międzynarodowy transport drogowy – wykonywanie działalności.',
    )
    expect(r.footnotes.map((f) => f.label)).toEqual(['3'])
  })
  it('recognises references after ":" and in a series, and a footnote with its own footnote', () => {
    const r = cleanActText([
      'o zawodach lekarza i lekarza dentysty1), 2)\nArt. 1. Przysługują, w przypadku gdy:3)\n1) pierwszy;\n2) drugi.\n' +
        '1)I) Niniejsza ustawa w zakresie swojej regulacji wdraża dyrektywę.\n2) Przypis drugi.\n3) Przypis trzeci.',
    ])
    expect(r.cleanText).toBe(
      'o zawodach lekarza i lekarza dentysty¹⁾, ²⁾\nArt. 1. Przysługują, w przypadku gdy:³⁾\n1) pierwszy;\n2) drugi.',
    )
    expect(r.footnotes.map((f) => f.text)).toEqual([
      'I) Niniejsza ustawa w zakresie swojej regulacji wdraża dyrektywę.',
      'Przypis drugi.',
      'Przypis trzeci.',
    ])
  })
  it('keeps a capitalised point in the body when the real footnote follows (DU/2026/20, art. 2)', () => {
    const r = cleanActText([
      'o krajowym systemie cyberbezpieczeństwa1)\nArt. 2. Użyte w ustawie określenia oznaczają:2)\n' +
        '1) CSIRT GOV – Zespół prowadzony przez Szefa ABW;\n2) CSIRT MON – Zespół prowadzony przez Ministra.\n' +
        '1) Niniejsza ustawa w zakresie swojej regulacji wdraża dyrektywę.\n' +
        '2) Ze zmianą wprowadzoną przez art. 58 pkt 1 ustawy z dnia 12 lipca 2024 r.',
    ])
    expect(r.cleanText).toContain('\n1) CSIRT GOV – Zespół prowadzony przez Szefa ABW;\n2) CSIRT MON – Zespół')
    expect(r.footnotes.map((f) => f.text.slice(0, 16))).toEqual(['Niniejsza ustawa', 'Ze zmianą wprowa'])
  })
  it('does NOT take a point for a footnote when articles follow it', () => {
    const r = cleanActText(['Art. 1. Tekst1) wylicza:\n1) Minister;\n2) Prezes.\nArt. 2. Dalszy przepis.'])
    expect(r.footnotes).toEqual([])
    expect(r.cleanText).toContain('Art. 2. Dalszy przepis.')
  })
  it('joins a footnote list continued on the next page', () => {
    const r = cleanActText([
      'Kodeks pracy1)\n1) Wdraża dyrektywy:\n1) dyrektywy A,\n2) dyrektywy B,',
      'Dziennik Ustaw – 2 – Poz. 1\nArt. 1. Tekst.\n3) dyrektywy C.\nDane dotyczące ogłoszenia.',
    ])
    expect(r.cleanText).toBe('Kodeks pracy¹⁾\nArt. 1. Tekst.')
    expect(r.footnotes).toEqual([
      {
        label: '1',
        page: 1,
        pages: [1, 2],
        text: 'Wdraża dyrektywy:\n1) dyrektywy A,\n2) dyrektywy B,\n3) dyrektywy C. Dane dotyczące ogłoszenia.',
      },
    ])
  })
  it('warns when an unfinished footnote has no detectable continuation', () => {
    const r = cleanActText(['Art. 1. Tekst1)\n1) Przypis bez końca,', 'Dziennik Ustaw – 2 – Poz. 1\nArt. 2. Tekst.'])
    expect(r.warnings.join()).toMatch(/Przypis 1\) ze strony 1 może być kontynuowany/)
  })
  it('can be disabled', () => {
    const r = cleanActText(['Art. 1. Tekst1)\n1) Przypis.'], { extractFootnotes: false })
    expect(r.footnotes).toEqual([])
    expect(r.cleanText).toBe('Art. 1. Tekst1) 1) Przypis.')
  })
})

describe('joining lines into paragraphs', () => {
  it('joins soft wraps and breaks before units', () => {
    expect(clean(['Art. 1. § 1. Tekst\nciąg dalszy.\n§ 2. Nowy paragraf, o którym mowa w\n§ 1 i 2, stosuje się.'])).toBe(
      'Art. 1. § 1. Tekst ciąg dalszy.\n§ 2. Nowy paragraf, o którym mowa w § 1 i 2, stosuje się.',
    )
  })
  it('does NOT break before "§ 2." when the previous line does not end a sentence (warns)', () => {
    const r = cleanActText(['Art. 1. Stosuje się art. 133\n§ 2. Ponadto tekst.'])
    expect(r.cleanText).toBe('Art. 1. Stosuje się art. 133 § 2. Ponadto tekst.')
    expect(r.stats.unitLikeLinesJoined).toBe(1)
    expect(r.warnings.join()).toContain('§ 2. Ponadto')
  })
  it('does NOT break after an abbreviation ("poz.")', () => {
    expect(clean(['Art. 1. (Dz. U. poz.\n123) oraz tekst.'])).toBe('Art. 1. (Dz. U. poz. 123) oraz tekst.')
  })
  it('breaks before points after ":", ";", "," and list conjunctions', () => {
    expect(clean(['Art. 1. Wylicza:\n1) pierwszy albo\n2) drugi,\n3) trzeci lub\na) litera;\nb) litera\n– część wspólna.'])).toBe(
      'Art. 1. Wylicza:\n1) pierwszy albo\n2) drugi,\n3) trzeci lub\na) litera;\nb) litera\n– część wspólna.',
    )
  })
  it('breaks after repealed units and keeps ranges', () => {
    expect(clean(['§ 1. (uchylony)\n§ 2–4. (uchylone)\nArt. 266–280. (uchylone)\n1–3) (uchylone)'])).toBe(
      '§ 1. (uchylony)\n§ 2–4. (uchylone)\nArt. 266–280. (uchylone)\n1–3) (uchylone)',
    )
  })
  it('handles headings and their (wrapped) titles', () => {
    expect(clean(['DZIAŁ DRUGI\nStosunek pracy\nRozdział IIb\nNadzór i kontrola przestrzegania\nprawa pracy\nArt. 18[4]. § 1. Tekst.'])).toBe(
      'DZIAŁ DRUGI\nStosunek pracy\nRozdział IIb\nNadzór i kontrola przestrzegania prawa pracy\nArt. 18⁴. § 1. Tekst.',
    )
  })
  it('handles the act header, letter-spaced act type and a numbered first unit', () => {
    expect(clean(['OB W IE S Z CZ E N I E\nz dnia 1 września 2026 r.\nw sprawie ogłoszenia jednolitego\ntekstu ustawy\n1. Na podstawie art. 16.\nMarszałek Sejmu: W. Czarzasty'])).toBe(
      'OBWIESZCZENIE\nz dnia 1 września 2026 r.\nw sprawie ogłoszenia jednolitego tekstu ustawy\n1. Na podstawie art. 16.\nMarszałek Sejmu: W. Czarzasty',
    )
    expect(clean(['M AR S ZA ŁK A S EJ MU'])).toBe('MARSZAŁKA SEJMU')
  })
  it('splits letter-spaced issuer headings into words (known names + words of the act)', () => {
    expect(clean(['RA DY M I NI S TR ÓW'])).toBe('RADY MINISTRÓW')
    expect(clean(['M AR S ZA ŁK A S EJ MU RZ E C ZY POS PO LI T EJ POL SK I EJ'])).toBe(
      'MARSZAŁKA SEJMU RZECZYPOSPOLITEJ POLSKIEJ',
    )
    expect(clean(['M IN I S TR A R OD Z IN Y, PRA CY I PO L I TYK I SPO Ł EC Z N EJ'])).toBe(
      'MINISTRA RODZINY, PRACY I POLITYKI SPOŁECZNEJ',
    )
    // słowo spoza listy organów, ale obecne w tekście aktu
    expect(clean(['M IN I S TR A K OS MO SU\nArt. 1. Minister Kosmosu określa.'])).toBe(
      'MINISTRA KOSMOSU\nArt. 1. Minister Kosmosu określa.',
    )
    // nie da się podzielić w całości – bez zmian
    expect(clean(['M IN I S TR A XQ Z W'])).toBe('M IN I S TR A XQ Z W')
    // zwykły nagłówek wielkimi literami – bez zmian
    expect(clean(['DZIAŁ DRUGI\nArt. 1. A.'])).toBe('DZIAŁ DRUGI\nArt. 1. A.')
  })
  it('extracts the issuer footnote referenced as "ZDROWIA 1)" and converts the reference', () => {
    const r = cleanActText([
      'ROZPORZĄDZENIE\nM IN I S TR A ZD RO WI A 1)\nz dnia 1 grudnia 2026 r.\nw sprawie badań\n§ 1. Tekst.\n' +
        '1) Minister Zdrowia kieruje działem administracji rządowej – zdrowie.',
    ])
    expect(r.cleanText).toBe('ROZPORZĄDZENIE\nMINISTRA ZDROWIA¹⁾\nz dnia 1 grudnia 2026 r.\nw sprawie badań\n§ 1. Tekst.')
    expect(r.footnotes).toEqual([
      { label: '1', page: 1, pages: [1], text: 'Minister Zdrowia kieruje działem administracji rządowej – zdrowie.' },
    ])
  })
  it('fixes the glued first-page masthead and starts the legal basis in a new paragraph', () => {
    expect(
      clean([
        'DZIENNIK USTAW\nRZECZYPOSPOLITEJ POLSKIEJWarszawa, dnia 15 grudnia 2026 r.\nPoz. 17041704\nROZPORZĄDZENIE\n' +
          'RADY MINISTRÓW\nz dnia 15 grudnia 2026 r.\nw sprawie wydatków budżetu państwa, które nie wygasają z upływem 2026 r.\n' +
          'Na podstawie art. 181 ust. 2 ustawy zarządza się, co następuje:\n§ 1. Tekst.',
      ]),
    ).toBe(
      'DZIENNIK USTAW\nRZECZYPOSPOLITEJ POLSKIEJ\nWarszawa, dnia 15 grudnia 2026 r.\nPoz. 1704\nROZPORZĄDZENIE\nRADY MINISTRÓW\n' +
        'z dnia 15 grudnia 2026 r.\nw sprawie wydatków budżetu państwa, które nie wygasają z upływem 2026 r.\n' +
        'Na podstawie art. 181 ust. 2 ustawy zarządza się, co następuje:\n§ 1. Tekst.',
    )
  })
  it('does NOT break before an ordinal inside a sentence ("do upływu\\n8. tygodnia")', () => {
    expect(clean(['Art. 1. do upływu\n8. tygodnia po porodzie;'])).toBe('Art. 1. do upływu 8. tygodnia po porodzie;')
  })
  it('breaks before quoted new wording after ":"', () => {
    expect(clean(['a) zdanie otrzymuje brzmienie:\n„Przed przesłuchaniem.”'])).toBe('a) zdanie otrzymuje brzmienie:\n„Przed przesłuchaniem.”')
  })
  it('keeps original lines with unwrapLines: false', () => {
    expect(cleanActText(['Art. 1. wykony-\nwania pracy.'], { unwrapLines: false }).cleanText).toBe('Art. 1. wykony-\nwania pracy.')
  })
})

describe('page offsets', () => {
  it('maps pages to ranges of the clean text (incl. empty pages and words split across pages)', () => {
    const r = cleanActText(['Art. 1. Ala ma', 'kota.', '', 'Art. 2. Pies.'], { removePageHeaders: false })
    expect(r.cleanText).toBe('Art. 1. Ala ma kota.\nArt. 2. Pies.')
    expect(r.pageOffsets).toEqual([
      { page: 1, start: 0, end: 14 },
      { page: 2, start: 15, end: 20 },
      { page: 3, start: 20, end: 20 },
      { page: 4, start: 21, end: 34 },
    ])
    const split = cleanActText(['Art. 1. wykony-', 'wania pracy.'], { removePageHeaders: false })
    expect(split.cleanText).toBe('Art. 1. wykonywania pracy.')
    expect(split.pageOffsets).toEqual([
      { page: 1, start: 0, end: 14 },
      { page: 2, start: 14, end: 26 },
    ])
  })
  it('handles no pages', () => {
    expect(cleanActText([])).toMatchObject({ cleanText: '', pageOffsets: [], footnotes: [] })
  })
})

describe('determinism', () => {
  it('has a version and gives the same output for the same input', () => {
    expect(CLEANER_VERSION).toMatch(/^clean@\d+\.\d+\.\d+$/)
    const input = ['Art. 1. Tekst1)\n1) Przypis.', 'Dziennik Ustaw – 2 – Poz. 1\nArt. 2[1]. wykony-\nwania.']
    expect(cleanActText(input)).toEqual(cleanActText(input))
  })
})
