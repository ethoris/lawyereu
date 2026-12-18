import { describe, expect, it } from 'vitest';

import {
  articlePreview,
  articlesLabel,
  consolidatedTextLabel,
  articleView,
  explainTargets,
  headingTitle,
  searchStems,
  splitLines,
  stripArticleLabel,
  stripFootnoteMarkers,
  type ArticleUnit,
} from './codeText';

// Fragmenty prawdziwych jednostek z bazy (KP – tekst jednolity Dz.U. 2026 poz. 1245, KPC – Dz.U. 2026 poz. 468).
const ART_22 =
  'Art. 22. § 1. Przez nawiązanie stosunku pracy pracownik zobowiązuje się do wykonywania pracy określonego rodzaju na rzecz pracodawcy i pod jego kierownictwem oraz w miejscu i czasie wyznaczonym przez pracodawcę, a pracodawca – do zatrudniania pracownika za wynagrodzeniem.\n' +
  '§ 1¹. Zatrudnienie w warunkach określonych w § 1 jest zatrudnieniem na podstawie stosunku pracy, bez względu na nazwę zawartej przez strony umowy.\n' +
  '§ 2. (uchylony)';

let nextId = 1;
const unit = (p: Partial<ArticleUnit> & Pick<ArticleUnit, 'unit_type' | 'label' | 'path' | 'text'>): ArticleUnit => ({
  id: nextId++,
  parent_id: null,
  ordinal: nextId,
  is_repealed: false,
  variant: null,
  content_hash: 'h',
  ...p,
});

describe('stripFootnoteMarkers', () => {
  it('removes superscript footnote references (KP)', () => {
    expect(stripFootnoteMarkers('Art. 94³.²⁸⁾ § 1. Pracodawca')).toBe('Art. 94³. § 1. Pracodawca');
    expect(stripFootnoteMarkers('§ 5. (uchylony)⁴⁾')).toBe('§ 5. (uchylony)');
  });

  it('removes plain-digit references glued to a dot or parenthesis (KPC)', () => {
    expect(stripFootnoteMarkers('§ 1.29) W razie niemożności')).toBe('§ 1. W razie niemożności');
    expect(stripFootnoteMarkers('§ 1³. (uchylony)35) § 1⁴.36) W toku')).toBe('§ 1³. (uchylony) § 1⁴. W toku');
  });

  it('keeps points and numbers', () => {
    expect(stripFootnoteMarkers('1) upokarzanie,\n2) uwłaczanie,')).toBe('1) upokarzanie,\n2) uwłaczanie,');
    expect(stripFootnoteMarkers('w art. 22 § 1 pkt 2) i 3)')).toBe('w art. 22 § 1 pkt 2) i 3)');
  });
});

describe('labels and previews', () => {
  it('strips the article label', () => {
    expect(stripArticleLabel('Art. 3¹. § 1. Za pracodawcę')).toBe('§ 1. Za pracodawcę');
    expect(stripArticleLabel('Art. 94³ᵃ. § 1. Pracodawca')).toBe('§ 1. Pracodawca');
    expect(stripArticleLabel('Art. 1. Kodeks pracy określa')).toBe('Kodeks pracy określa');
  });

  it('builds a one-line preview', () => {
    expect(articlePreview('Art. 4. (uchylony)')).toBe('(uchylony)');
    expect(articlePreview('Art. 94³.²⁸⁾ § 1. Pracodawca jest obowiązany przeciwdziałać mobbingowi.\n§ 2. Mobbing')).toBe(
      'Pracodawca jest obowiązany przeciwdziałać mobbingowi. § 2. Mobbing',
    );
    const long = articlePreview(ART_22, 60);
    expect(long.endsWith('…')).toBe(true);
    expect(long.length).toBeLessThanOrEqual(61);
    expect(long.startsWith('Przez nawiązanie stosunku pracy')).toBe(true);
  });

  it('formats headings', () => {
    expect(headingTitle('DZIAŁ PIERWSZY', 'Przepisy ogólne')).toBe('DZIAŁ PIERWSZY · Przepisy ogólne');
    expect(headingTitle('Rozdział IIa', '')).toBe('Rozdział IIa');
  });
});

describe('splitLines', () => {
  it('indents points, letters and tirets', () => {
    const lines = splitLines('§ 4. Przejawami mobbingu są w szczególności:\n1) upokarzanie,\n2) uwłaczanie,\na) lit,\n– tiret');
    expect(lines.map((l) => [l.lead, l.indent])).toEqual([
      ['§ 4.', 0],
      ['1)', 1],
      ['2)', 1],
      ['a)', 2],
      ['–', 3],
    ]);
    expect(lines[0]!.text).toBe('Przejawami mobbingu są w szczególności:');
  });

  it('recognises numbered paragraphs (ust.) and plain lines', () => {
    expect(splitLines('1. Ustęp pierwszy.\nzdanie bez oznaczenia')).toEqual([
      { lead: '1.', text: 'Ustęp pierwszy.', indent: 0 },
      { lead: '', text: 'zdanie bez oznaczenia', indent: 0 },
    ]);
  });
});

describe('articleView', () => {
  it('splits an article into its paragraphs', () => {
    const art = unit({ unit_type: 'art', label: 'Art. 22', path: 'art=22', text: ART_22 });
    const units = [
      art,
      unit({ unit_type: 'par', label: '§ 1', path: 'art=22/par=1', parent_id: art.id, text: ART_22.split('\n')[0]!.slice(9) }),
      unit({ unit_type: 'par', label: '§ 1¹', path: 'art=22/par=1^1', parent_id: art.id, text: ART_22.split('\n')[1]! }),
      unit({ unit_type: 'par', label: '§ 2', path: 'art=22/par=2', parent_id: art.id, text: '§ 2. (uchylony)', is_repealed: true }),
    ];
    const view = articleView(units)!;
    expect(view.blocks.map((b) => b.path)).toEqual(['art=22/par=1', 'art=22/par=1^1', 'art=22/par=2']);
    expect(view.blocks[0]!.lines[0]!.lead).toBe('§ 1.');
    expect(explainTargets(view)).toEqual([
      { path: 'art=22', label: 'Cały artykuł' },
      { path: 'art=22/par=1', label: '§ 1' },
      { path: 'art=22/par=1^1', label: '§ 1¹' },
    ]);
  });

  it('keeps the intro before points', () => {
    const text = 'Art. 5. Ilekroć w kodeksie jest mowa o:\n1) pracodawcy – rozumie się\n2) pracowniku – rozumie się';
    const art = unit({ unit_type: 'art', label: 'Art. 5', path: 'art=5', text });
    const units = [
      art,
      unit({ unit_type: 'pkt', label: 'pkt 1', path: 'art=5/pkt=1', parent_id: art.id, text: '1) pracodawcy – rozumie się' }),
      unit({ unit_type: 'pkt', label: 'pkt 2', path: 'art=5/pkt=2', parent_id: art.id, text: '2) pracowniku – rozumie się' }),
    ];
    const view = articleView(units)!;
    expect(view.blocks[0]).toMatchObject({ path: null, label: 'wstęp' });
    expect(view.blocks[0]!.lines[0]!.text).toBe('Ilekroć w kodeksie jest mowa o:');
    expect(view.blocks[1]!.lines[0]).toEqual({ lead: '1)', text: 'pracodawcy – rozumie się', indent: 1 });
  });

  it('shows an article without parts as one block', () => {
    const art = unit({ unit_type: 'art', label: 'Art. 4', path: 'art=4', text: 'Art. 4. (uchylony)', is_repealed: true });
    const view = articleView([art])!;
    expect(view.blocks).toHaveLength(1);
    expect(view.blocks[0]!.lines[0]!.text).toBe('(uchylony)');
    expect(explainTargets(view)).toEqual([{ path: 'art=4', label: 'Cały artykuł' }]);
  });

  it('returns null without an article unit', () => {
    expect(articleView([])).toBeNull();
  });
});

describe('labels', () => {
  it('declines „artykuł”', () => {
    expect([1, 2, 4, 5, 12, 14, 22, 25, 112, 484, 487].map(articlesLabel)).toEqual([
      '1 artykuł',
      '2 artykuły',
      '4 artykuły',
      '5 artykułów',
      '12 artykułów',
      '14 artykułów',
      '22 artykuły',
      '25 artykułów',
      '112 artykułów',
      '484 artykuły',
      '487 artykułów',
    ]);
  });

  it('describes the consolidated text', () => {
    expect(consolidatedTextLabel('Dz.U. 2026 poz. 1245', '1 września 2026')).toBe(
      'Dz.U. 2026 poz. 1245 (obwieszczenie z 1 września 2026 r.)',
    );
    expect(consolidatedTextLabel('Dz.U. 2026 poz. 1245', null)).toBe('Dz.U. 2026 poz. 1245');
  });
});

describe('searchStems', () => {
  it('cuts Polish endings like search_code', () => {
    expect(searchStems('urlop wypoczynkowy')).toEqual(['wypoczynko', 'urlo']);
    expect(searchStems('„Mobbing”,')).toEqual(['mobbi']);
    expect(searchStems('Umowa o pracę')).toEqual(['prac', 'umow']);
    expect(searchStems('sąd sąd')).toEqual(['sąd']);
  });

  it('rejects too general queries', () => {
    expect(searchStems('o i w')).toEqual([]);
    expect(searchStems('ab')).toEqual([]);
    expect(searchStems('')).toEqual([]);
  });
});
