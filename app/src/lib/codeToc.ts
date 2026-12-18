// Spis treści kodeksu: płaska lista z RPC code_toc (nagłówki + artykuły w kolejności tekstu) → drzewo
// → wiersze widoczne przy danym zestawie rozwiniętych nagłówków (wirtualizowana lista).

import { articlePreview, headingTitle, isHeadingType } from './codeText';
import { baseArticlePath } from './provisions';

/** Pozycja spisu (RPC code_toc). Klucze z wartością false/null serwer pomija – stąd pola opcjonalne. */
export interface TocItem {
  id: number;
  parent_id?: number | null;
  unit_type: string;
  label: string;
  path: string;
  /** Nagłówek: tytuł części; artykuł: początek tekstu (do 110 znaków). */
  text: string;
  is_repealed?: boolean;
  /** Artykuł ma też drugie, przyszłe brzmienie. */
  has_future?: boolean;
}

export interface TocNode {
  item: TocItem;
  children: TocNode[];
  /** Liczba artykułów w poddrzewie (dla nagłówków). */
  articleCount: number;
}

export interface TocTree {
  roots: TocNode[];
  byId: Map<number, TocNode>;
  parentOf: Map<number, number | null>;
  /** Artykuły w kolejności tekstu (poprzedni/następny, wyszukiwanie numeru). */
  articles: TocItem[];
  articleByPath: Map<string, TocItem>;
}

export function buildTocTree(items: readonly TocItem[]): TocTree {
  const byId = new Map<number, TocNode>();
  const parentOf = new Map<number, number | null>();
  const roots: TocNode[] = [];
  const articles: TocItem[] = [];
  const articleByPath = new Map<string, TocItem>();

  for (const item of items) byId.set(item.id, { item, children: [], articleCount: 0 });
  for (const item of items) {
    const node = byId.get(item.id)!;
    const parent = item.parent_id != null ? byId.get(item.parent_id) : undefined;
    // rodzic spoza spisu (nie powinno się zdarzyć) → pozycja trafia na najwyższy poziom
    parentOf.set(item.id, parent ? parent.item.id : null);
    (parent ? parent.children : roots).push(node);
    if (item.unit_type === 'art') {
      articles.push(item);
      articleByPath.set(item.path, item);
    }
  }
  const count = (node: TocNode): number => {
    let n = node.item.unit_type === 'art' ? 1 : 0;
    for (const c of node.children) n += count(c);
    node.articleCount = n;
    return n;
  };
  roots.forEach(count);
  return { roots, byId, parentOf, articles, articleByPath };
}

export interface TocRow {
  key: string;
  kind: 'heading' | 'article';
  item: TocItem;
  depth: number;
  /** Nagłówek: czy rozwinięty. */
  expanded: boolean;
  /** Nagłówek: liczba artykułów w środku. */
  articleCount: number;
  /** Tekst do wyświetlenia: tytuł nagłówka albo podgląd artykułu. */
  title: string;
}

function toRow(node: TocNode, depth: number, expanded: boolean): TocRow {
  const { item } = node;
  const heading = isHeadingType(item.unit_type);
  return {
    key: String(item.id),
    kind: heading ? 'heading' : 'article',
    item,
    depth,
    expanded,
    articleCount: node.articleCount,
    title: heading ? headingTitle(item.label, item.text) : articlePreview(item.text),
  };
}

/** Wiersze widoczne: nagłówki najwyższego poziomu + zawartość rozwiniętych nagłówków (w kolejności tekstu). */
export function visibleRows(tree: TocTree, expanded: ReadonlySet<number>): TocRow[] {
  const rows: TocRow[] = [];
  const walk = (nodes: readonly TocNode[], depth: number) => {
    for (const node of nodes) {
      const open = expanded.has(node.item.id);
      rows.push(toRow(node, depth, open));
      if (open && node.children.length > 0) walk(node.children, depth + 1);
    }
  };
  walk(tree.roots, 0);
  return rows;
}

/** Wszystkie nagłówki (do „Rozwiń wszystko”). */
export function allHeadingIds(tree: TocTree): Set<number> {
  const out = new Set<number>();
  for (const node of tree.byId.values()) if (node.children.length > 0) out.add(node.item.id);
  return out;
}

/** Nagłówki nad pozycją (od najbliższego) – do rozwinięcia spisu na danym artykule. */
export function ancestorIds(tree: TocTree, id: number): number[] {
  const out: number[] = [];
  let cur = tree.parentOf.get(id) ?? null;
  while (cur !== null && !out.includes(cur)) {
    out.push(cur);
    cur = tree.parentOf.get(cur) ?? null;
  }
  return out;
}

/** Artykuł ze spisu dla ścieżki przepisu ('art=22/par=1' → Art. 22) albo undefined. */
export function findArticle(tree: TocTree, path: string): TocItem | undefined {
  return tree.articleByPath.get(baseArticlePath(path));
}
