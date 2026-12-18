import { describe, expect, it } from 'vitest';

import { articleView } from '../../lib/codeText';
import { buildTocTree, findArticle, visibleRows } from '../../lib/codeToc';
import { ExplainFailure } from '../../lib/explain';
import { fixtures } from './fixtures';
import { expandUnits, mockArticle, mockSearch, mockToc, type CompactUnit } from './mockCodes';
import { MockRepository } from './mockRepository';

const KP = 'DU/1974/141';
const kp = fixtures.codeTexts[KP]!;

describe('expandUnits', () => {
  it('rebuilds parent texts from their parts', () => {
    const units: CompactUnit[] = [
      { id: 1, parent_id: null, unit_type: 'art', label: 'Art. 1', path: 'art=1', ordinal: 0, is_repealed: false, variant: null, content_hash: 'a', text_prefix: 'Art. 1. ', text_suffix: '\n– koniec' },
      { id: 2, parent_id: 1, unit_type: 'par', label: '§ 1', path: 'art=1/par=1', ordinal: 1, is_repealed: false, variant: null, content_hash: 'b', text_prefix: '§ 1. Wstęp:\n', text_suffix: '' },
      { id: 3, parent_id: 2, unit_type: 'pkt', label: 'pkt 1', path: 'art=1/par=1/pkt=1', ordinal: 2, is_repealed: false, variant: null, content_hash: 'c', text: '1) jeden,' },
      { id: 4, parent_id: 1, unit_type: 'par', label: '§ 2', path: 'art=1/par=2', ordinal: 3, is_repealed: false, variant: null, content_hash: 'd', text: '§ 2. Dwa.' },
    ];
    const out = expandUnits(units);
    expect(out[0]!.text).toBe('Art. 1. § 1. Wstęp:\n1) jeden,\n§ 2. Dwa.\n– koniec');
    expect(out[1]!.text).toBe('§ 1. Wstęp:\n1) jeden,');
    expect(out[0]).not.toHaveProperty('text_prefix');
  });
});

describe('Kodeks pracy in fixtures', () => {
  it('lists all 8 codes and has the text of a fragment of the Labour Code', () => {
    expect(fixtures.codes.map((c) => c.slug)).toEqual(['kp', 'kc', 'kk', 'kw', 'kro', 'kpc', 'kpk', 'kpa']);
    expect(kp.info.tj_eli).toBe('DU/2026/1245');
    expect(kp.info.fetched_at).toBeTruthy();
    expect(kp.units.length).toBeGreaterThan(300);
  });

  it('rebuilds art. 22 exactly as in the database', () => {
    const art = kp.units.find((u) => u.path === 'art=22')!;
    expect(art.text).toBe(
      'Art. 22. § 1. Przez nawiązanie stosunku pracy pracownik zobowiązuje się do wykonywania pracy określonego rodzaju na rzecz pracodawcy i pod jego kierownictwem oraz w miejscu i czasie wyznaczonym przez pracodawcę, a pracodawca – do zatrudniania pracownika za wynagrodzeniem.\n' +
        '§ 1¹. Zatrudnienie w warunkach określonych w § 1 jest zatrudnieniem na podstawie stosunku pracy, bez względu na nazwę zawartej przez strony umowy.\n' +
        '§ 1². Nie jest dopuszczalne zastąpienie umowy o pracę umową cywilnoprawną przy zachowaniu warunków wykonywania pracy, określonych w § 1.\n' +
        '§ 2. Pracownikiem może być osoba, która ukończyła 18 lat. Na warunkach określonych w dziale dziewiątym pracownikiem może być również osoba, która nie ukończyła 18 lat.\n' +
        '§ 3. Osoba ograniczona w zdolności do czynności prawnych może bez zgody przedstawiciela ustawowego nawiązać stosunek pracy oraz dokonywać czynności prawnych, które dotyczą tego stosunku. Jednakże gdy stosunek pracy sprzeciwia się dobru tej osoby, przedstawiciel ustawowy za zezwoleniem sądu opiekuńczego może stosunek pracy rozwiązać.',
    );
  });

  it('every rebuilt parent text contains the texts of its parts', () => {
    const byParent = new Map<number, string[]>();
    for (const u of kp.units) if (u.parent_id !== null) byParent.set(u.parent_id, [...(byParent.get(u.parent_id) ?? []), u.text]);
    for (const u of kp.units) {
      if (u.unit_type !== 'art' && u.unit_type !== 'par') continue;
      for (const part of byParent.get(u.id) ?? []) expect(u.text).toContain(part);
    }
  });
});

describe('mockToc / mockArticle / mockSearch', () => {
  it('builds the table of contents like code_toc', () => {
    const toc = mockToc(kp);
    const tree = buildTocTree(toc.items);
    expect(tree.roots.map((r) => r.item.label)).toEqual(['DZIAŁ PIERWSZY', 'DZIAŁ DRUGI', 'DZIAŁ CZWARTY']);
    expect(visibleRows(tree, new Set())).toHaveLength(3);
    expect(findArticle(tree, 'art=94^3')?.has_future).toBe(true);
    expect(toc.items.some((i) => i.path.includes('@future'))).toBe(false);
    expect(toc.items.every((i) => i.unit_type !== 'par')).toBe(true);
  });

  it('returns an article with its future wording and neighbours', () => {
    const a = mockArticle(kp, 'art=94^3/par=2');
    expect(a.article[0]!.path).toBe('art=94^3');
    expect(a.future[0]!.path).toBe('art=94^3@future');
    expect(a.future.some((u) => u.path === 'art=94^3@future/par=4/pkt=7')).toBe(true);
    expect(a.prev?.label).toBe('Art. 94²');
    expect(a.next?.label).toBe('Art. 94³ᵃ');
    expect(a.ancestors.map((h) => h.label)).toEqual(['DZIAŁ CZWARTY', 'Rozdział I']);
    expect(articleView(a.article)!.blocks.map((b) => b.label)).toEqual(['§ 1', '§ 2', '§ 3', '§ 4', '§ 5']);
  });

  it('returns an empty article for an unknown path', () => {
    expect(mockArticle(kp, 'art=9999').article).toEqual([]);
  });

  it('finds articles containing all words', () => {
    const hits = mockSearch(kp, 'mobbing pracownik');
    expect(hits.map((h) => h.path)).toContain('art=94^3');
    expect(hits.every((h) => h.unit_type === 'art' || h.unit_type.length > 3)).toBe(true);
    // fragment wokół najdłuższego słowa zapytania (jak search_code)
    expect(hits[0]!.snippet.toLowerCase()).toContain('pracownik');
    expect(mockSearch(kp, 'ab')).toEqual([]);
  });
});

describe('MockRepository – codes', () => {
  const repo = new MockRepository();

  it('serves case law for an article', async () => {
    const list = await repo.listArticleExplanations(KP, 'art=22');
    expect(list).toHaveLength(3);
    expect(list.every((e) => e.kind === 'case_law' && e.source_url?.startsWith('https://www.saos.org.pl/'))).toBe(true);
    expect(await repo.listArticleExplanations(KP, 'art=1')).toEqual([]);
  });

  it('serves the example AI explanation only for art. 22', async () => {
    const ex = await repo.explainProvision(KP, 'art=22');
    expect(ex.example).toBe(true);
    expect(ex.disclaimer).toContain('nie jest poradą prawną');
    await expect(repo.explainProvision(KP, 'art=30')).rejects.toBeInstanceOf(ExplainFailure);
  });

  it('returns empty text for codes without fixture text', async () => {
    const toc = await repo.getCodeToc('DU/1964/296');
    expect(toc?.code.slug).toBe('kpc');
    expect(toc?.items).toEqual([]);
    expect(await repo.getCodeToc('DU/1900/1')).toBeNull();
  });
});
