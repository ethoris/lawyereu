// Kodeksy w trybie bez serwera: to samo, co RPC code_toc / code_article / search_code
// (supabase/migrations/20261218140000_codes_app_rpc.sql), liczone w pamięci na jednostkach z danych przykładowych.

import { searchStems, type ArticleUnit } from '../../lib/codeText';
import type { TocItem } from '../../lib/codeToc';
import { baseArticlePath } from '../../lib/provisions';
import type { CodeArticle, CodeInfo, CodeSearchHit, CodeToc } from '../types';

const TOC_TYPES = ['czesc', 'ksiega', 'tytul', 'dzial', 'rozdzial', 'oddzial', 'art'];

/** Jednostka w pliku danych: tekst albo (dla jednostek z częściami) tylko to, co jest poza częściami. */
export type CompactUnit = Omit<ArticleUnit, 'text'> & { text?: string; text_prefix?: string; text_suffix?: string };

/** Składa pełne teksty jednostek (od najgłębszych – części mają wyższy ordinal niż rodzic). */
export function expandUnits(units: readonly CompactUnit[]): ArticleUnit[] {
  const children = new Map<number, CompactUnit[]>();
  for (const u of units) {
    if (u.parent_id == null) continue;
    const list = children.get(u.parent_id) ?? [];
    list.push(u);
    children.set(u.parent_id, list);
  }
  const texts = new Map<number, string>();
  for (const u of [...units].sort((a, b) => b.ordinal - a.ordinal)) {
    if (u.text !== undefined) {
      texts.set(u.id, u.text);
      continue;
    }
    const parts = (children.get(u.id) ?? []).sort((a, b) => a.ordinal - b.ordinal).map((c) => texts.get(c.id) ?? '');
    texts.set(u.id, `${u.text_prefix ?? ''}${parts.join('\n')}${u.text_suffix ?? ''}`);
  }
  return [...units]
    .sort((a, b) => a.ordinal - b.ordinal)
    .map(({ text_prefix: _p, text_suffix: _s, ...u }) => ({ ...u, text: texts.get(u.id) ?? '' }));
}

export interface MockCode {
  info: CodeInfo;
  /** Opis zakresu danych przykładowych (np. „dział I …”). */
  fragment: string;
  units: ArticleUnit[];
}

export function mockToc(code: MockCode): CodeToc {
  const paths = new Set(code.units.map((u) => u.path));
  const items: TocItem[] = code.units
    .filter((u) => TOC_TYPES.includes(u.unit_type) && u.variant === null)
    .map((u) => {
      const item: TocItem = {
        id: u.id,
        unit_type: u.unit_type,
        label: u.label,
        path: u.path,
        text: u.unit_type === 'art' ? u.text.slice(0, 110) : u.text,
      };
      if (u.parent_id !== null) item.parent_id = u.parent_id;
      if (u.is_repealed) item.is_repealed = true;
      if (paths.has(`${u.path}@future`)) item.has_future = true;
      return item;
    });
  return { code: code.info, items };
}

export function mockArticle(code: MockCode, articlePath: string): CodeArticle {
  const base = baseArticlePath(articlePath);
  const subtree = (p: string) => code.units.filter((u) => u.path === p || u.path.startsWith(`${p}/`));
  const art = code.units.find((u) => u.path === base && u.unit_type === 'art');
  if (!art) return { code: code.info, article: [], future: [], ancestors: [], prev: null, next: null };

  const byId = new Map(code.units.map((u) => [u.id, u]));
  const ancestors: CodeArticle['ancestors'] = [];
  for (let p = art.parent_id !== null ? byId.get(art.parent_id) : undefined; p; p = p.parent_id !== null ? byId.get(p.parent_id) : undefined) {
    ancestors.unshift({ unit_type: p.unit_type, label: p.label, text: p.text, path: p.path });
  }
  const articles = code.units.filter((u) => u.unit_type === 'art' && u.variant === null);
  const i = articles.findIndex((u) => u.id === art.id);
  const link = (u: ArticleUnit | undefined) => (u ? { path: u.path, label: u.label } : null);
  return {
    code: code.info,
    article: subtree(base),
    future: subtree(`${base}@future`),
    ancestors,
    prev: link(articles[i - 1]),
    next: link(articles[i + 1]),
  };
}

/** Jak search_code: wszystkie rdzenie słów (searchStems), bez wielkości liter, nagłówki i artykuły. */
export function mockSearch(code: MockCode, query: string, limit = 50): CodeSearchHit[] {
  const words = searchStems(query);
  if (words.length === 0) return [];
  const longest = words[0]!;
  return code.units
    .filter((u) => TOC_TYPES.includes(u.unit_type))
    .filter((u) => {
      const t = u.text.toLowerCase();
      return words.every((w) => t.includes(w));
    })
    .slice(0, Math.min(Math.max(limit, 1), 200))
    .map((u) => {
      const pos = Math.max(u.text.toLowerCase().indexOf(longest), 0);
      const start = Math.max(pos - 60, 0);
      const snippet =
        (start > 0 ? '…' : '') +
        u.text.slice(start, start + 200).replace(/\s+/g, ' ') +
        (start + 200 < u.text.length ? '…' : '');
      return {
        path: u.path,
        unit_type: u.unit_type,
        label: u.label,
        is_repealed: u.is_repealed,
        variant: u.variant,
        ordinal: u.ordinal,
        snippet,
      };
    });
}
