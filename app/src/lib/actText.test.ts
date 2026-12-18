import { describe, expect, it } from 'vitest';

import actTexts from '../data/mock/fixtures/act_texts.json';
import { actTextLines, collapsedLineCount, footnoteMark, pagesLabel } from './actText';

// Tekst z PDF Dz.U. 2026 poz. 1657 (data/samples/eli/act_DU_2026_1657.pdf → _shared/text/clean.ts).
const KPK = (actTexts as Record<string, { clean_text: string }>)['DU/2026/1657']!.clean_text;
const EWIDENCJA = (actTexts as Record<string, { clean_text: string }>)['DU/2026/1656']!.clean_text;

describe('actTextLines – prawdziwy tekst ustawy (Dz.U. 2026 poz. 1657)', () => {
  const lines = actTextLines(KPK);

  it('rozpoznaje nagłówek Dziennika Ustaw, rodzaj i tytuł aktu', () => {
    expect(lines.slice(0, 7).map((l) => l.kind)).toEqual([
      'masthead',
      'masthead',
      'masthead',
      'masthead',
      'heading',
      'title',
      'title',
    ]);
    expect(lines[4]!.text).toBe('USTAWA');
    expect(lines[6]!.text).toBe('o zmianie ustawy – Kodeks postępowania karnego');
  });

  it('wyróżnia artykuły i zostawia odnośniki przypisów w tekście', () => {
    const arts = lines.filter((l) => l.kind === 'article');
    expect(arts.map((l) => l.lead)).toEqual(['Art. 1.', 'Art. 2.', 'Art. 3.', 'Art. 4.', 'Art. 5.']);
    expect(arts[0]!.text).toContain('z późn. zm.¹⁾');
    expect(arts[4]!.text).toBe('Ustawa wchodzi w życie z dniem 1 marca 2027 r.');
  });

  it('punkty i litery z wcięciem, brzmienie nowelizowane w cudzysłowie', () => {
    const pkt1 = lines.find((l) => l.text.startsWith('w art. 16 dodaje się § 4'))!;
    expect(pkt1).toMatchObject({ kind: 'text', lead: '1)', indent: 1, quoted: false });
    const lit = lines.find((l) => l.text === '§ 5 otrzymuje brzmienie:')!;
    expect(lit).toMatchObject({ lead: 'b)', indent: 2, quoted: false });
    const par4 = lines.find((l) => l.lead === '„§ 4.' && l.text.startsWith('Wzory pouczeń'))!;
    expect(par4).toMatchObject({ indent: 0, quoted: true });
    // wiersze w środku cytatu (bez „ na początku) też są cytatem
    const inner = lines.find((l) => l.text.startsWith('wzór pisemnego:'))!;
    expect(inner).toMatchObject({ lead: '1)', quoted: true });
    const par8 = lines.find((l) => l.lead === '§ 8.' && l.text.startsWith('Minister Sprawiedliwości określi, w drodze rozporządzenia, wzór pisemnego pouczenia, o którym mowa w § 1,'))!;
    expect(par8.quoted).toBe(true);
    // po zamknięciu cytatu wracamy do tekstu ustawy
    const pkt6 = lines.find((l) => l.lead === '6)' && l.text === 'w art. 339:')!;
    expect(pkt6.quoted).toBe(false);
  });

  it('podpis na końcu', () => {
    expect(lines.at(-1)).toMatchObject({ kind: 'signature', text: 'Prezydent Rzeczypospolitej Polskiej: K. Nawrocki' });
  });

  it('nie gubi ani nie zmienia treści', () => {
    const joined = lines.map((l) => (l.lead ? `${l.lead} ${l.text}` : l.text)).join('\n');
    expect(joined.replace(/\s+/g, '')).toBe(KPK.replace(/\s+/g, ''));
  });
});

describe('actTextLines – inne układy', () => {
  it('cytowany artykuł (Dz.U. 2026 poz. 1656) nie jest artykułem ustawy', () => {
    const lines = actTextLines(EWIDENCJA);
    expect(lines.filter((l) => l.kind === 'article').map((l) => l.lead)).toEqual(['Art. 1.', 'Art. 2.', 'Art. 3.']);
    expect(lines.find((l) => l.lead === '„Art. 49a.')?.quoted).toBe(true);
  });

  it('rozporządzenie: organ, tytuł, podstawa prawna, paragrafy, rozdziały, załącznik', () => {
    const text = [
      'DZIENNIK USTAW',
      'RZECZYPOSPOLITEJ POLSKIEJ',
      'Warszawa, dnia 1 grudnia 2026 r.',
      'Poz. 1600',
      'ROZPORZĄDZENIE',
      'MINISTRA FINANSÓW¹⁾',
      'z dnia 25 listopada 2026 r.',
      'w sprawie zwolnień z obowiązku prowadzenia ewidencji',
      'Na podstawie art. 111 ust. 8 ustawy z dnia 11 marca 2004 r. zarządza się, co następuje:',
      'Rozdział 1',
      'Przepisy ogólne',
      '§ 1. Rozporządzenie określa:',
      '1) przypadki zwolnień;',
      'a) dla podatników,',
      '– w pierwszym roku,',
      '§ 2. Rozporządzenie wchodzi w życie z dniem 1 stycznia 2027 r.',
      'Minister Finansów: A. Domański',
      'Załącznik do rozporządzenia Ministra Finansów z dnia 25 listopada 2026 r. (poz. 1600)',
    ].join('\n');
    const lines = actTextLines(text);
    expect(lines.map((l) => l.kind)).toEqual([
      'masthead',
      'masthead',
      'masthead',
      'masthead',
      'heading',
      'heading',
      'title',
      'title',
      'text',
      'heading',
      'title',
      'text',
      'text',
      'text',
      'text',
      'text',
      'signature',
      'heading',
    ]);
    expect(lines.slice(11, 15).map((l) => [l.lead, l.indent])).toEqual([
      ['§ 1.', 0],
      ['1)', 1],
      ['a)', 2],
      ['–', 3],
    ]);
  });

  it('nagłówek pliku ISAP i sklejone wiersze nagłówka (prawdziwe pliki z bazy)', () => {
    const isap = actTextLines(
      '©Kancelaria Sejmu s. 1/11 2026-12-18 Dz. U. 2026 poz. 1713\nUSTAWA\nz dnia 19 listopada 2026 r.\no zmianie ustawy¹⁾\nArt. 1. W ustawie…',
    );
    expect(isap.map((l) => l.kind)).toEqual(['masthead', 'heading', 'title', 'title', 'article']);
    const glued = actTextLines(
      'DZIENNIK USTAW\nRZECZYPOSPOLITEJ POLSKIEJWarszawa, dnia 15 grudnia 2026 r.\nPoz. 17041704\nROZPORZĄDZENIE\nRADY MINISTRÓW\nz dnia 15 grudnia 2026 r.\nw sprawie wydatków\n§ 1. Rozporządzenie ustala:',
    );
    expect(glued.map((l) => l.kind)).toEqual(['masthead', 'masthead', 'masthead', 'heading', 'heading', 'title', 'title', 'text']);
  });

  it('pusty tekst', () => {
    expect(actTextLines('')).toEqual([]);
    expect(actTextLines('\n \n')).toEqual([]);
  });
});

describe('collapsedLineCount', () => {
  const line = (n: number) => ({ lead: '', text: 'x'.repeat(n) });

  it('krótki tekst – bez zwijania', () => {
    expect(collapsedLineCount([line(100), line(200)])).toBe(2);
    expect(collapsedLineCount(actTextLines(EWIDENCJA))).toBe(actTextLines(EWIDENCJA).length);
  });

  it('długi tekst – tyle wierszy, by zmieścić budżet', () => {
    const lines = Array.from({ length: 100 }, () => line(299));
    expect(collapsedLineCount(lines, 2500, 3)).toBe(9); // 9 × 300 ≥ 2500
    expect(collapsedLineCount(lines, 100, 8)).toBe(8); // co najmniej minLines
    const kpk = actTextLines(KPK);
    const n = collapsedLineCount(kpk);
    expect(n).toBeGreaterThanOrEqual(8);
    expect(n).toBeLessThan(kpk.length);
  });
});

describe('footnoteMark', () => {
  it('jak odnośnik w tekście', () => {
    expect(footnoteMark('1')).toBe('¹⁾');
    expect(footnoteMark('14')).toBe('¹⁴⁾');
    expect(footnoteMark('a')).toBe('a)');
  });
});

describe('pagesLabel', () => {
  it('odmiana', () => {
    expect([1, 2, 5, 12, 22, 112].map(pagesLabel)).toEqual(['1 strona', '2 strony', '5 stron', '12 stron', '22 strony', '112 stron']);
  });
});
