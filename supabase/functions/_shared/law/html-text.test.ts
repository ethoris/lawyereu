import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readSampleText } from '../eli/test-helpers.ts';
import { decodeEntities, footnoteRef, htmlToActText } from './html-text.ts';

const sample = (path: string) => htmlToActText(readSampleText(`data/samples/eli/${path}`));
const lines = (text: string) => text.split('\n');

describe('htmlToActText – obwieszczenie z tekstem jednolitym (DU/1996/390)', () => {
  const r = sample('all/tj_DU_1996_390_text.html');
  const ls = lines(r.cleanText);

  it('nagłówek jak w PDF: rodzaj aktu wielkimi literami, data, przedmiot', () => {
    expect(ls.slice(0, 3)).toEqual([
      'OBWIESZCZENIE MINISTRA ROLNICTWA I GOSPODARKI ŻYWNOŚCIOWEJ',
      'z dnia 12 lipca 1996 r.',
      'w sprawie ogłoszenia jednolitego tekstu ustawy o pracowniczych ogrodach działkowych',
    ]);
    // etykieta ISAP „Treść obwieszczenia” i spis treści nie są tekstem aktu
    expect(r.cleanText).not.toContain('Treść obwieszczenia');
    expect(r.cleanText).not.toContain('Spis treści');
  });

  it('jedna jednostka na wiersz; artykuł z pierwszym ustępem w jednym wierszu', () => {
    expect(ls).toContain('Art. 1. Ustawa reguluje zasady zakładania i prowadzenia pracowniczych ogrodów działkowych oraz zasady zrzeszania się użytkowników działek w Polskim Związku Działkowców.');
    expect(ls.find((l) => l.startsWith('Art. 2. 1. Pracownicze ogrody działkowe zapewniają'))).toBeDefined();
    expect(ls).toContain('2. Pracownicze ogrody działkowe są urządzeniami użyteczności publicznej.');
    expect(ls.find((l) => l.startsWith('1) art. 24 ustawy z dnia 14 marca 1985 r.'))).toBeDefined();
    // żaden wiersz nie zawiera dwóch artykułów
    for (const l of ls) expect(l.slice(1)).not.toMatch(/\. Art\. \d+[a-z]*\. [A-ZŁŚŻ]/);
    expect(r.stats.articles).toBe(45);
  });

  it('nagłówki rozdziałów i ich tytuły w osobnych wierszach; załącznik z TJ', () => {
    const i = ls.indexOf('Rozdział 1');
    expect(i).toBeGreaterThan(0);
    expect(ls[i + 1]).toBe('Przepisy ogólne');
    expect(ls[i - 1]).toBe('Załącznik – Tekst jednolity ustawy z dnia 6 maja 1981 r. o pracowniczych ogrodach działkowych');
  });

  it('cytowane brzmienie w cudzysłowie zamknięte z „;” na końcu', () => {
    expect(ls).toContain('„Art. 7. Ustawa wchodzi w życie z dniem ogłoszenia.”;');
  });

  it('przypisy: odnośnik „¹⁾” w tekście, treść w footnotes; indeks górny artykułu', () => {
    expect(ls).toContain('Art. 5. (skreślony)¹⁾.');
    expect(r.footnotes[0]).toEqual({
      label: '1',
      page: null,
      pages: [],
      text: 'Przez art. 1 pkt 1 ustawy z dnia 23 czerwca 1995 r. o zmianie ustawy o pracowniczych ogrodach działkowych (Dz. U. Nr 99, poz. 486), która weszła w życie z dniem 9 września 1995 r.',
    });
    expect(r.footnotes.length).toBe(19);
    expect(ls.find((l) => l.startsWith('Art. 12¹.⁸⁾ 1. Polski Związek Działkowców'))).toBeDefined();
    expect(r.cleanText).toContain('od 300 do 500 m²');
    expect(r.incomplete).toBe(false);
  });

  it('bez znaczników i encji HTML, bez pustych wierszy i podwójnych spacji', () => {
    expect(r.cleanText).not.toMatch(/<|&nbsp;|&[a-z]+;/);
    expect(r.cleanText).not.toMatch(/\n\n| {2}/);
  });
});

describe('htmlToActText – kodeks pracy (oryginał 1974, §)', () => {
  const r = sample('kp_text.html');
  const ls = lines(r.cleanText);
  it('artykuły z § w osobnych wierszach, działy/rozdziały/oddziały z tytułami', () => {
    expect(ls).toContain('Art. 19. § 1. Pracownicy mają prawo zrzeszania się w związkach zawodowych.');
    const i = ls.indexOf('Oddział 1');
    expect(ls[i + 1]).toBe('Zawarcie umowy o pracę');
    expect(ls).toContain('Dział drugi');
    expect(r.stats.articles).toBeGreaterThan(300);
    expect(ls.filter((l) => /^§ \d+\. /.test(l)).length).toBeGreaterThan(250);
  });
});

describe('htmlToActText – rozporządzenie z załącznikami-rysunkami (DU/2024/1973)', () => {
  const r = sample('all/html/DU_2024_1973.html');
  it('„patrz oryginał” w załącznikach nie czyni tekstu niepełnym (są paragrafy)', () => {
    expect(r.stats.originalLinks).toBeGreaterThan(0);
    expect(r.stats.provisions).toBeGreaterThan(10);
    expect(r.incomplete).toBe(false);
  });
  it('odnośnik przypisu w tytule doklejony bez spacji', () => {
    expect(lines(r.cleanText)[2]).toBe('w sprawie oznaczania wyrobów akcyzowych znakami akcyzy¹⁾');
    expect(lines(r.cleanText)).toContain('§ 1. Rozporządzenie określa:');
  });
});

describe('htmlToActText – umowa międzynarodowa bez treści w HTML (DU/2022/2634)', () => {
  const r = sample('all/html/DU_2022_2634.html');
  it('incomplete → tekst trzeba wziąć z PDF', () => {
    expect(r.incomplete).toBe(true);
    expect(lines(r.cleanText)[0]).toBe('UMOWA');
  });
  it('tiret z listy „enum” → „– …”', () => {
    expect(lines(r.cleanText)).toContain('– jest przyjęta, ratyfikowana i potwierdzona,');
    expect(r.cleanText).toContain('Dodatek – Tekst Umowy w języku duńskim');
  });
});

describe('htmlToActText – wyrok TK i oświadczenie rządowe', () => {
  it('wyrok TK (DU/2024/300): akapity bez jednostek', () => {
    const r = sample('all/html/DU_2024_300.html');
    expect(lines(r.cleanText).slice(0, 3)).toEqual([
      'WYROK TRYBUNAŁU KONSTYTUCYJNEGO',
      'z dnia 27 lutego 2024 r.',
      'Trybunał Konstytucyjny w składzie:',
    ]);
    expect(lines(r.cleanText)).toContain('orzeka:');
    expect(r.incomplete).toBe(false);
  });
  it('oświadczenie rządowe (DU/2023/2034): przypisy', () => {
    const r = sample('all/html/DU_2023_2034.html');
    expect(r.footnotes.length).toBe(4);
    expect(lines(r.cleanText)).toContain('1) Poprawki do Załącznika I wchodzą w życie dnia 1 stycznia 2024 r.,');
  });
});

const BIG = 'data/samples/eli/all/html/DU_2024_1251.html';
describe.skipIf(!existsSync(new URL(`../../../../${BIG}`, import.meta.url)))('TJ Prawa o ruchu drogowym (4 MB, plik lokalny)', () => {
  it('działy, artykuły z literami, litery a), przypisy w oznaczeniach; czas < 1 s', () => {
    const t0 = performance.now();
    const r = htmlToActText(readSampleText(BIG));
    expect(performance.now() - t0).toBeLessThan(1000);
    const ls = lines(r.cleanText);
    const i = ls.indexOf('Dział I');
    expect(ls[i + 1]).toBe('Przepisy ogólne');
    expect(ls[i + 2]).toBe('Art. 1. 1. Ustawa określa:');
    expect(ls).toContain('2) (uchylony)');
    expect(ls.some((l) => /^Art\. 100af\.¹⁴¹⁾ 1\. /.test(l))).toBe(true);
    expect(ls.some((l) => /^a\) /.test(l))).toBe(true);
    expect(r.incomplete).toBe(false);
    expect(r.footnotes.length).toBeGreaterThan(150);
  });
});

describe('pomocnicze', () => {
  it('decodeEntities', () => {
    expect(decodeEntities('a&nbsp;b &sect; 1 &#8222;x&#x201D; &amp;')).toBe('a b § 1 „x” &');
  });
  it('footnoteRef', () => {
    expect(footnoteRef('12')).toBe('¹²⁾');
    expect(footnoteRef('a')).toBe('ᵃ⁾');
  });
  it('minimalny HTML: tabela → wiersz z „|”, br w akapicie → spacja', () => {
    const r = htmlToActText(
      '<html><body><div data-template="xText">Tekst<br>dalej</div><table><tr><td>A</td><td>B</td></tr></table></body></html>',
    );
    expect(r.cleanText).toBe('Tekst dalej\nA | B');
  });
});
