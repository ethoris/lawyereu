import { describe, expect, it } from 'vitest';

import lawTexts from '../data/mock/fixtures/law_texts.json';
import { actTextLines } from './actText';
import {
  COURT_FILTERS,
  LAW_TYPE_FILTERS,
  caseLawSearchParams,
  courtTypeLabel,
  findArticleLine,
  findTextMatches,
  foldPl,
  formatCount,
  fragmentAround,
  highlightRanges,
  judgmentTypeLabel,
  judgmentsCountLabel,
  lawActPath,
  lawEntryLabel,
  lineSegments,
  sortAmendmentsAfterTj,
  lawKindsFor,
  lawListMeta,
  lawStatusLabel,
  lawTextSourceLabel,
  normalizeLawQuery,
  parseArticleInput,
  toLawTextResult,
} from './law';

/** Tekst jednolity ustawy o pracowniczych ogrodach działkowych (HTML DU/1996/390 → wiersze). */
const ogrody = actTextLines((lawTexts as Record<string, { clean_text: string }>)['DU/1981/58']!.clean_text);

describe('filtry wyszukiwarki', () => {
  it('typy aktów i rodzaje', () => {
    expect(LAW_TYPE_FILTERS.map((f) => f.label)).toEqual([
      'Wszystko',
      'Ustawy',
      'Rozporządzenia',
      'Prawo UE',
      'Umowy międzynarodowe',
      'Orzeczenia',
    ]);
    expect(LAW_TYPE_FILTERS.find((f) => f.key === 'umowy')!.types).toEqual(['Umowa międzynarodowa', 'Konwencja', 'Traktat']);
    expect(lawKindsFor(false)).toEqual(['base']);
    expect(lawKindsFor(true)).toEqual(['base', 'amending', 'ratification']);
  });

  it('zapytanie: spacje zwinięte, 1 znak = brak zapytania', () => {
    expect(normalizeLawQuery('  ruchu   drogowym ')).toBe('ruchu drogowym');
    expect(normalizeLawQuery('a')).toBeNull();
    expect(normalizeLawQuery('   ')).toBeNull();
  });

  it('ścieżka ekranu aktu', () => {
    expect(lawActPath('DU/1997/483')).toBe('/prawo/DU/1997/483');
  });
});

describe('etykiety', () => {
  it('status ISAP', () => {
    expect(lawStatusLabel('obowiązujący')).toBe('obowiązuje');
    expect(lawStatusLabel('akt posiada tekst jednolity')).toBe('obowiązuje (ma tekst jednolity)');
    expect(lawStatusLabel('bez statusu')).toBe('bez statusu');
    expect(lawStatusLabel(null)).toBeNull();
  });

  it('wiersz pod tytułem', () => {
    expect(
      lawListMeta({ type: 'Ustawa', display_address: 'Dz.U. 1997 nr 98 poz. 602', eli: 'DU/1997/602', status: 'akt posiada tekst jednolity' }),
    ).toBe('Ustawa · Dz.U. 1997 nr 98 poz. 602 · obowiązuje (ma tekst jednolity)');
    expect(lawListMeta({ type: 'Rozporządzenie', display_address: null, eli: 'DU/2026/1710', status: null })).toBe(
      'Rozporządzenie · Dz.U. 2026 poz. 1710',
    );
  });

  it('źródło tekstu', () => {
    expect(lawTextSourceLabel({ source_kind: 'tj', source_eli: 'DU/2024/1251' }, '2024-06-21')).toBe(
      'tekst jednolity Dz.U. 2024 poz. 1251 z 21 czerwca 2024 r.',
    );
    expect(lawTextSourceLabel({ source_kind: 'tj', source_eli: 'DU/2024/1251' })).toBe('tekst jednolity Dz.U. 2024 poz. 1251');
    expect(lawTextSourceLabel({ source_kind: 'act', source_eli: 'DU/2026/1003' })).toBe('tekst aktu (Dz.U. 2026 poz. 1003)');
    expect(
      lawTextSourceLabel({
        source_kind: 'act',
        source_eli: 'DU/1997/483',
        source_url: 'https://api.sejm.gov.pl/eli/acts/DU/1997/483/text/U/D19970483Lj.pdf',
      }),
    ).toBe('tekst ujednolicony ISAP (Kancelaria Sejmu) – Dz.U. 1997 poz. 483 ze zmianami; nie jest to tekst urzędowy');
  });

  it('liczby i odmiana', () => {
    expect(formatCount(10175)).toBe('10 175');
    expect(formatCount(546917)).toBe('546 917');
    expect(formatCount(999)).toBe('999');
    expect(judgmentsCountLabel(1)).toBe('1 orzeczenie');
    expect(judgmentsCountLabel(3)).toBe('3 orzeczenia');
    expect(judgmentsCountLabel(12)).toBe('12 orzeczeń');
    expect(judgmentsCountLabel(22)).toBe('22 orzeczenia');
    expect(judgmentsCountLabel(10175)).toBe('10 175 orzeczeń');
  });

  it('sądy i rodzaje orzeczeń', () => {
    expect(COURT_FILTERS.map((c) => c.label)).toEqual([
      'Wszystkie',
      'Sąd Najwyższy',
      'Trybunał Konstytucyjny',
      'Sądy powszechne',
      'KIO',
    ]);
    expect(courtTypeLabel('COMMON')).toBe('Sąd powszechny');
    expect(courtTypeLabel('NATIONAL_APPEAL_CHAMBER')).toBe('Krajowa Izba Odwoławcza');
    expect(courtTypeLabel('ADMINISTRATIVE')).toBe('Sąd');
    expect(judgmentTypeLabel('REASONS')).toBe('Uzasadnienie');
    expect(judgmentTypeLabel('X')).toBe('Orzeczenie');
  });
});

describe('orzecznictwo – zapytanie i fragment', () => {
  it('parametry funkcji law-case-law', () => {
    expect(caseLawSearchParams('DU/1997/602')).toBe('eli=DU%2F1997%2F602&page=0');
    expect(caseLawSearchParams('DU/1997/602', { court: 'SUPREME', q: ' art.  10 ', page: 2 })).toBe(
      'eli=DU%2F1997%2F602&court=SUPREME&q=art.%2010&page=2',
    );
    expect(caseLawSearchParams('DU/1997/602', { court: null, q: '  ', page: -1 })).toBe('eli=DU%2F1997%2F602&page=0');
  });

  it('fragment wokół frazy, po słowach, ≤ 400 znaków', () => {
    const text = `${'Lorem ipsum dolor sit amet. '.repeat(30)}Zgodnie z art. 10 ustawy Prawo o ruchu drogowym kierujący ${'consectetur adipiscing elit. '.repeat(30)}`;
    const f = fragmentAround(text, 'art. 10')!;
    expect(f).toContain('art. 10 ustawy');
    expect(f.startsWith('…')).toBe(true);
    expect(f.endsWith('…')).toBe(true);
    expect(f.length).toBeLessThanOrEqual(402);
    // brak frazy → początek tekstu
    expect(fragmentAround(text, 'nie ma tego')!.startsWith('Lorem ipsum')).toBe(true);
    expect(fragmentAround('Krótki tekst.', null)).toBe('Krótki tekst.');
    expect(fragmentAround('   ', 'x')).toBeNull();
    // bez polskich znaków
    expect(fragmentAround('Sąd Rejonowy w Bełchatowie', 'belchatowie')).toBe('Sąd Rejonowy w Bełchatowie');
  });
});

describe('odpowiedź funkcji law-text', () => {
  const pdf = 'https://api.sejm.gov.pl/eli/acts/DU/1964/93/text.pdf';
  it('ready / deferred / unavailable', () => {
    const text = { eli: 'DU/1981/58', source_eli: 'DU/1996/390', source_kind: 'tj', format: 'html', source_url: 'x', fetched_at: null, clean_text: 'Art. 1. A' };
    expect(toLawTextResult({ status: 'ready', text }, pdf)).toEqual({ status: 'ready', text: { ...text, footnotes: [] } });
    expect(toLawTextResult({ status: 'deferred', pdf_url: 'https://a/b.pdf' }, pdf)).toEqual({ status: 'deferred', pdf_url: 'https://a/b.pdf' });
    expect(toLawTextResult({ status: 'deferred' }, pdf)).toEqual({ status: 'deferred', pdf_url: pdf });
    expect(toLawTextResult({ status: 'unavailable', reason: 'HTTP 404' }, null)).toEqual({
      status: 'unavailable',
      reason: 'HTTP 404',
      pdf_url: null,
    });
  });

  it('nieznany kształt → null', () => {
    expect(toLawTextResult(null, pdf)).toBeNull();
    expect(toLawTextResult('błąd', pdf)).toBeNull();
    expect(toLawTextResult({ status: 'ready' }, pdf)).toBeNull();
    expect(toLawTextResult({ status: 'other' }, pdf)).toBeNull();
  });
});

describe('szukaj w tekście aktu', () => {
  it('foldPl zachowuje długość', () => {
    expect(foldPl('Łódź, ŻÓŁĆ')).toBe('lodz, zolc');
    expect(foldPl('Łódź').length).toBe(4);
  });

  it('trafienia bez wielkości liter i polskich znaków (prawdziwy tekst jednolity)', () => {
    expect(ogrody.length).toBeGreaterThan(100);
    const hits = findTextMatches(ogrody, 'polski zwiazek dzialkowcow');
    expect(hits.length).toBeGreaterThan(5);
    for (const i of hits) expect(foldPl(`${ogrody[i]!.lead} ${ogrody[i]!.text}`)).toContain('polski zwiazek dzialkowcow');
    expect(findTextMatches(ogrody, 'x')).toEqual([]);
    expect(findTextMatches(ogrody, 'nie występuje w ustawie')).toEqual([]);
  });

  it('podświetlenie: zakresy w oryginalnym napisie', () => {
    const text = 'Polski Związek Działkowców i Polskiego Związku';
    const ranges = highlightRanges(text, 'polski');
    expect(ranges).toEqual([
      [0, 6],
      [29, 35],
    ]);
    expect(text.slice(...ranges[0]!)).toBe('Polski');
    expect(highlightRanges(text, 'ZWIĄZ').map(([a, b]) => text.slice(a, b))).toEqual(['Związ', 'Związ']);
  });
});

describe('przejdź do artykułu', () => {
  it('numer z pola → oznaczenie jak w tekście', () => {
    expect(parseArticleInput('10')).toBe('10');
    expect(parseArticleInput('art. 10a')).toBe('10a');
    expect(parseArticleInput('Art 22^1')).toBe('22¹');
    expect(parseArticleInput('22(1)')).toBe('22¹');
    expect(parseArticleInput('22¹')).toBe('22¹');
    expect(parseArticleInput('12.')).toBe('12');
    expect(parseArticleInput('§ 2')).toBeNull();
    expect(parseArticleInput('')).toBeNull();
  });

  it('wiersz artykułu w prawdziwym tekście (także z indeksem i przypisem)', () => {
    const i8 = findArticleLine(ogrody, '8');
    expect(ogrody[i8]!.lead).toBe('Art. 8.');
    const i12a = findArticleLine(ogrody, '12^1');
    expect(ogrody[i12a]!.lead).toBe('Art. 12¹.');
    expect(i12a).toBeGreaterThan(findArticleLine(ogrody, '12'));
    expect(findArticleLine(ogrody, '36')).toBe(ogrody.length - 1);
    expect(findArticleLine(ogrody, '999')).toBe(-1);
  });
});

describe('nagłówek aktu i ramka zmian', () => {
  it('wejście w życie', () => {
    expect(lawEntryLabel('1997-10-17', '2026-12-19')).toBe('W życie od 17 października 1997 r.');
    expect(lawEntryLabel('2027-01-01', '2026-12-19')).toBe('Wchodzi w życie 1 stycznia 2027 (za 13 dni)');
    expect(lawEntryLabel(null, '2026-12-19')).toBeNull();
  });

  it('zmiany po tekście jednolitym od najnowszych', () => {
    expect(
      sortAmendmentsAfterTj([
        { eli: 'DU/2025/820', date: '2025-05-09' },
        { eli: 'DU/2026/1466', date: '2026-10-08' },
        { eli: 'DU/2026/9', date: null },
        { eli: 'DU/2026/180', date: '2026-01-23' },
      ]).map((a) => a.eli),
    ).toEqual(['DU/2026/1466', 'DU/2026/180', 'DU/2025/820', 'DU/2026/9']);
  });
});

describe('wiersz z podświetleniem', () => {
  it('oznaczenie pogrubione, trafienia osobno', () => {
    const segs = lineSegments({ lead: 'Art. 4.', text: 'Ogrody zakłada Polski Związek Działkowców.' }, 'polski')
    expect(segs).toEqual([
      { text: 'Art. 4. ', lead: true, hit: false },
      { text: 'Ogrody zakłada ', lead: false, hit: false },
      { text: 'Polski', lead: false, hit: true },
      { text: ' Związek Działkowców.', lead: false, hit: false },
    ]);
    expect(segs.map((s) => s.text).join('')).toBe('Art. 4. Ogrody zakłada Polski Związek Działkowców.');
  });

  it('trafienie w oznaczeniu i bez zapytania', () => {
    expect(lineSegments({ lead: 'Art. 12¹.', text: 'Treść' }, 'art. 12')).toEqual([
      { text: 'Art. 12', lead: true, hit: true },
      { text: '¹. ', lead: true, hit: false },
      { text: 'Treść', lead: false, hit: false },
    ]);
    expect(lineSegments({ lead: '', text: 'Rozdział 1' }, '')).toEqual([{ text: 'Rozdział 1', lead: false, hit: false }]);
  });
});
