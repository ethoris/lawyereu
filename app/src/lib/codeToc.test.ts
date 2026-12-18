import { describe, expect, it } from 'vitest';

import { allHeadingIds, ancestorIds, buildTocTree, findArticle, visibleRows, type TocItem } from './codeToc';

// Początek spisu KP (kształt odpowiedzi RPC code_toc – pola false pominięte).
const ITEMS: TocItem[] = [
  { id: 1, unit_type: 'dzial', label: 'DZIAŁ PIERWSZY', path: 'dzial=PIERWSZY', text: 'Przepisy ogólne' },
  { id: 2, parent_id: 1, unit_type: 'rozdzial', label: 'Rozdział I', path: 'dzial=PIERWSZY/rozdzial=I', text: 'Przepisy wstępne' },
  { id: 3, parent_id: 2, unit_type: 'art', label: 'Art. 1', path: 'art=1', text: 'Art. 1. Kodeks pracy określa prawa i obowiązki pracowników i pracodawców.' },
  { id: 4, parent_id: 2, unit_type: 'art', label: 'Art. 4', path: 'art=4', text: 'Art. 4. (uchylony)', is_repealed: true },
  { id: 5, parent_id: 1, unit_type: 'rozdzial', label: 'Rozdział II', path: 'dzial=PIERWSZY/rozdzial=II', text: 'Podstawowe zasady prawa pracy' },
  { id: 6, parent_id: 5, unit_type: 'art', label: 'Art. 10', path: 'art=10', text: 'Art. 10. § 1. Każdy ma prawo do swobodnie wybranej pracy.' },
  { id: 7, unit_type: 'dzial', label: 'DZIAŁ CZWARTY', path: 'dzial=CZWARTY', text: 'Obowiązki pracodawcy i pracownika' },
  { id: 8, parent_id: 7, unit_type: 'art', label: 'Art. 94³', path: 'art=94^3', text: 'Art. 94³.²⁸⁾ § 1. Pracodawca jest obowiązany przeciwdziałać mobbingowi.', has_future: true },
];

describe('buildTocTree', () => {
  const tree = buildTocTree(ITEMS);

  it('nests headings and articles and counts articles', () => {
    expect(tree.roots.map((n) => n.item.label)).toEqual(['DZIAŁ PIERWSZY', 'DZIAŁ CZWARTY']);
    expect(tree.roots[0]!.articleCount).toBe(3);
    expect(tree.roots[0]!.children.map((n) => n.articleCount)).toEqual([2, 1]);
    expect(tree.articles.map((a) => a.path)).toEqual(['art=1', 'art=4', 'art=10', 'art=94^3']);
  });

  it('shows only top-level rows when nothing is expanded', () => {
    const rows = visibleRows(tree, new Set());
    expect(rows.map((r) => r.title)).toEqual([
      'DZIAŁ PIERWSZY · Przepisy ogólne',
      'DZIAŁ CZWARTY · Obowiązki pracodawcy i pracownika',
    ]);
    expect(rows.every((r) => r.kind === 'heading' && !r.expanded)).toBe(true);
  });

  it('shows contents of expanded headings with depth', () => {
    const rows = visibleRows(tree, new Set([1, 2]));
    expect(rows.map((r) => [r.item.label, r.depth])).toEqual([
      ['DZIAŁ PIERWSZY', 0],
      ['Rozdział I', 1],
      ['Art. 1', 2],
      ['Art. 4', 2],
      ['Rozdział II', 1],
      ['DZIAŁ CZWARTY', 0],
    ]);
    expect(rows[2]!.title).toBe('Kodeks pracy określa prawa i obowiązki pracowników i pracodawców.');
    expect(rows[3]!.item.is_repealed).toBe(true);
  });

  it('expands everything and finds ancestors', () => {
    expect([...allHeadingIds(tree)].sort()).toEqual([1, 2, 5, 7]);
    expect(visibleRows(tree, allHeadingIds(tree))).toHaveLength(ITEMS.length);
    expect(ancestorIds(tree, 6)).toEqual([5, 1]);
    expect(ancestorIds(tree, 1)).toEqual([]);
  });

  it('finds articles by provision path', () => {
    expect(findArticle(tree, 'art=10/par=1')?.id).toBe(6);
    expect(findArticle(tree, 'art=94^3@future/par=2')?.id).toBe(8);
    expect(findArticle(tree, 'art=999')).toBeUndefined();
  });

  it('puts orphans at top level', () => {
    const t = buildTocTree([{ id: 9, parent_id: 123, unit_type: 'art', label: 'Art. 9', path: 'art=9', text: 'Art. 9. Tekst' }]);
    expect(t.roots).toHaveLength(1);
  });
});
