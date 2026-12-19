import { describe, expect, it } from 'vitest';

import lawEu from '../data/mock/fixtures/law_eu.json';
import { cjeuCaseNumber, euCitation, euTextSourceLabel, euTitleHead } from './euLaw';
import { euTextLines } from './euText';
import { findArticleLine, lineSegments, lineText } from './law';

// Wersja skonsolidowana 561/2006 z CELLAR (supabase/functions/_shared/eu/html-text.ts).
const R561 = lawEu.texts['EU/32006R0561'].clean_text;

describe('euTextLines – rozporządzenie (WE) nr 561/2006', () => {
  const lines = euTextLines(R561);

  it('tytuł aktu, rozdział z tytułem, artykuł w osobnym wierszu', () => {
    expect(lines.slice(0, 7).map((l) => l.kind)).toEqual(['heading', 'title', 'title', 'title', 'heading', 'title', 'article']);
    expect(lines[6]).toMatchObject({ lead: 'Artykuł 1', text: '' });
    expect(lines[7]).toMatchObject({ kind: 'text', lead: '' });
    expect(lines.filter((l) => l.kind === 'article').length).toBeGreaterThan(28);
  });

  it('wcięcia: ustęp, litera (także „i)” po „h)”), podpunkt rzymski, tiret', () => {
    const at = (start: string) => lines.find((l) => lineText(l).startsWith(start))!;
    expect(at('1. Niniejsze rozporządzenie ma zastosowanie')).toMatchObject({ lead: '1.', indent: 0 });
    expect(at('aa) pojazdami lub zespołami')).toMatchObject({ lead: 'aa)', indent: 1 });
    expect(at('(i) przewozu materiałów')).toMatchObject({ lead: '(i)', indent: 2 });
    expect(at('i) pojazdami użytkowymi o statusie')).toMatchObject({ lead: 'i)', indent: 1 });
    expect(at('i) „tydzień” oznacza')).toMatchObject({ lead: 'i)', indent: 1 });
    expect(at('— „ciągnik”')).toMatchObject({ lead: '—', indent: 2 });
  });

  it('przejdź do artykułu i podświetlenie samego oznaczenia', () => {
    const i = findArticleLine(lines, 'art. 7');
    expect(lines[i]).toMatchObject({ kind: 'article', lead: 'Artykuł 7' });
    expect(findArticleLine(lines, '999')).toBe(-1);
    expect(lineSegments(lines[i]!, '')).toEqual([{ text: 'Artykuł 7', lead: true, hit: false }]);
  });

  it('nie gubi ani nie zmienia treści', () => {
    expect(lines.map(lineText).join('').replace(/\s+/g, '')).toBe(R561.replace(/\s+/g, ''));
  });
});

describe('euTextLines – tekst z Dziennika Urzędowego', () => {
  const lines = euTextLines(
    [
      'DYREKTYWA PARLAMENTU EUROPEJSKIEGO I RADY (UE) 2020/1057',
      'z dnia 15 lipca 2020 r.',
      'ustanawiająca przepisy szczególne',
      'PARLAMENT EUROPEJSKI I RADA UNII EUROPEJSKIEJ,',
      'uwzględniając wniosek Komisji Europejskiej,',
      '(1) W celu utworzenia bezpiecznego sektora.',
      'Artykuł 8',
      'Szkolenia',
      'Państwa członkowskie współpracują ze sobą.',
      'Artykuł 9',
      '1) „kierowca” oznacza:',
      'i) osobę prowadzącą pojazd;',
      'Sporządzono w Brukseli dnia 15 lipca 2020 r.',
      'W imieniu Rady',
      'J. KLOECKNER',
      'Przewodniczący',
      'ZAŁĄCZNIK I',
      'Wykaz dokumentów',
      'Artykuł 1 | Artykuł 2',
    ].join('\n'),
  );

  it('preambuła, tytuł artykułu, podpisy, załącznik, tabela zgodności', () => {
    expect(lines.map((l) => l.kind)).toEqual([
      'heading', 'title', 'title', 'heading', 'text', 'text',
      'article', 'articleTitle', 'text',
      'article', 'text', 'text',
      'signature', 'signature', 'signature', 'signature',
      'heading', 'title', 'text',
    ]);
    expect(lines[5]).toMatchObject({ lead: '(1)', indent: 0 });
    expect(lines[11]).toMatchObject({ lead: 'i)', indent: 2 });
  });
});

describe('etykiety prawa UE', () => {
  it('źródło tekstu, numer do SAOS, sygnatura TSUE', () => {
    expect(euTextSourceLabel({ source_kind: 'tj', source_eli: 'EU/02006R0561-20241231' })).toBe(
      'wersja skonsolidowana z 31 grudnia 2024 r. (EUR-Lex)',
    );
    expect(euTextSourceLabel({ source_kind: 'act', source_eli: 'EU/32020L1057' })).toBe(
      'tekst ogłoszony w Dzienniku Urzędowym UE (EUR-Lex)',
    );
    expect(euCitation({ eli: 'EU/32006R0561', display_address: '(WE) nr 561/2006' })).toBe('561/2006');
    expect(euCitation({ eli: 'EU/31996L0071', display_address: '96/71/WE' })).toBe('96/71/WE');
    expect(euCitation({ eli: 'EU/32020R1055', display_address: null })).toBe('2020/1055');
    expect(euCitation({ eli: 'DU/1997/602', display_address: 'Dz.U. 1997 nr 98 poz. 602' })).toBeNull();
    const act = lawEu.acts[0]!;
    expect(euTitleHead(act.title, act.subject)).toBe(
      'Rozporządzenie (WE) nr 561/2006 Parlamentu Europejskiego i Rady z dnia 15 marca 2006 r.',
    );
    expect(euTitleHead('Tytuł', 'inny przedmiot')).toBe('Tytuł');
    expect(cjeuCaseNumber('62023CJ0164')).toBe('C-164/23');
    expect(cjeuCaseNumber('62015TJ0122')).toBe('T-122/15');
    expect(cjeuCaseNumber('32006R0561')).toBeNull();
  });
});
