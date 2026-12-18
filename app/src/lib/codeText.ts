// Tekst przepisów do wyświetlenia: odnośniki przypisów, podział artykułu na bloki (§ / ust. / pkt), wcięcia
// punktów i liter, krótkie podglądy w spisie treści. Treść przepisu się nie zmienia – usuwamy tylko
// znaczniki przypisów redakcyjnych tekstu jednolitego (samych przypisów aplikacja nie pokazuje).

import { SUP_CHARS } from './provisions';

export type UnitType =
  | 'czesc'
  | 'ksiega'
  | 'tytul'
  | 'dzial'
  | 'rozdzial'
  | 'oddzial'
  | 'art'
  | 'par'
  | 'ust'
  | 'pkt'
  | 'lit'
  | 'tiret';

export const HEADING_TYPES: readonly UnitType[] = ['czesc', 'ksiega', 'tytul', 'dzial', 'rozdzial', 'oddzial'];

export function isHeadingType(t: string): boolean {
  return (HEADING_TYPES as readonly string[]).includes(t);
}

// Odnośnik przypisu: w KP indeks górny z nawiasem („Art. 94³.²⁸⁾”, „(uchylony)⁴⁾”), w części tekstów zwykłe cyfry
// doklejone bez spacji za kropką lub nawiasem („§ 1.29) W razie…”, „(uchylony)35)”).
const SUP_FOOTNOTE_RE = new RegExp(`[${SUP_CHARS.slice(0, 10)}]+⁾`, 'g');
const PLAIN_FOOTNOTE_RE = /([.)])\d{1,3}\)(?=\s|$)/g;

/** Usuwa odnośniki przypisów redakcyjnych. */
export function stripFootnoteMarkers(text: string): string {
  return text.replace(SUP_FOOTNOTE_RE, '').replace(PLAIN_FOOTNOTE_RE, '$1');
}

const ART_LABEL_RE = new RegExp(`^Art\\.\\s*\\d+[a-z]*[${SUP_CHARS}]*\\.\\s*`);

/** „Art. 22. § 1. Przez…” → „§ 1. Przez…” (etykieta artykułu jest w nagłówku ekranu). */
export function stripArticleLabel(text: string): string {
  return text.replace(ART_LABEL_RE, '');
}

/** Podgląd artykułu w spisie treści: bez etykiety, bez „§ 1.”, jedna linia, do `max` znaków. */
export function articlePreview(text: string, max = 90): string {
  const flat = stripFootnoteMarkers(stripArticleLabel(stripFootnoteMarkers(text)))
    .replace(new RegExp(`^§\\s*1[${SUP_CHARS}]*\\.\\s*`), '')
    .replace(/\s+/g, ' ')
    .trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:–-]+$/, '')}…`;
}

/** Nagłówek części kodeksu: „DZIAŁ PIERWSZY” + „Przepisy ogólne”. */
export function headingTitle(label: string, text: string): string {
  const t = stripFootnoteMarkers(text).replace(/\s+/g, ' ').trim();
  return t ? `${label} · ${t}` : label;
}

// ---------------------------------------------------------------------------
// Linie przepisu z wcięciami
// ---------------------------------------------------------------------------

export interface TextLine {
  /** Oznaczenie na początku linii („§ 1.”, „1)”, „a)”, „–”) – wyróżniane w UI; '' gdy brak. */
  lead: string;
  text: string;
  /** 0 – paragraf/ustęp, 1 – punkt, 2 – litera, 3 – tiret. */
  indent: number;
}

const LEADS: readonly [RegExp, number][] = [
  [new RegExp(`^(§\\s*\\d+[a-z]*[${SUP_CHARS}]*\\.)\\s*`), 0],
  [new RegExp(`^(\\d+[a-z]*[${SUP_CHARS}]*\\.)\\s+`), 0], // ustęp: „1. Treść”
  [new RegExp(`^(\\d+[a-z]*[${SUP_CHARS}]*\\))\\s*`), 1], // punkt: „1) treść”
  [new RegExp(`^([a-z]{1,2}[${SUP_CHARS}]*\\))\\s*`), 2], // litera: „a) treść”
  [/^([–-])\s+/, 3], // tiret
];

export function splitLines(text: string): TextLine[] {
  return stripFootnoteMarkers(text)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .map((line) => {
      for (const [re, indent] of LEADS) {
        const m = re.exec(line);
        if (m) return { lead: m[1]!, text: line.slice(m[0].length), indent };
      }
      return { lead: '', text: line, indent: 0 };
    });
}

// ---------------------------------------------------------------------------
// Artykuł → bloki
// ---------------------------------------------------------------------------

export interface ArticleUnit {
  id: number;
  parent_id: number | null;
  unit_type: string;
  label: string;
  path: string;
  ordinal: number;
  text: string;
  is_repealed: boolean;
  variant: string | null;
  content_hash: string;
}

export interface ArticleBlock {
  /** Ścieżka jednostki (do objaśnienia AI i do linku); null dla wstępu artykułu. */
  path: string | null;
  label: string;
  lines: TextLine[];
  is_repealed: boolean;
}

export interface ArticleView {
  article: ArticleUnit;
  blocks: ArticleBlock[];
}

/**
 * Artykuł (jednostki poddrzewa w kolejności tekstu) → bloki do wyświetlenia:
 * bezpośrednie części artykułu (§, ust. albo pkt) – każda z własnym tekstem (z punktami i literami w środku),
 * poprzedzone wstępem artykułu, jeśli jest (np. „Art. 5. Ilekroć w kodeksie jest mowa o:” przed punktami).
 * Artykuł bez części = jeden blok z całym tekstem.
 */
export function articleView(units: readonly ArticleUnit[]): ArticleView | null {
  const article = units.find((u) => u.unit_type === 'art');
  if (!article) return null;
  const children = units.filter((u) => u.parent_id === article.id).sort((a, b) => a.ordinal - b.ordinal);
  const body = stripArticleLabel(stripFootnoteMarkers(article.text));
  const partText = (u: ArticleUnit) => stripFootnoteMarkers(u.text);

  if (children.length === 0) {
    return {
      article,
      blocks: [{ path: article.path, label: article.label, lines: splitLines(body), is_repealed: article.is_repealed }],
    };
  }

  const blocks: ArticleBlock[] = [];
  const firstStart = body.indexOf(partText(children[0]!).slice(0, 40));
  const intro = firstStart > 0 ? body.slice(0, firstStart).trim() : '';
  if (intro) blocks.push({ path: null, label: 'wstęp', lines: splitLines(intro), is_repealed: false });
  for (const c of children) {
    blocks.push({ path: c.path, label: c.label, lines: splitLines(c.text), is_repealed: c.is_repealed });
  }
  // tekst po ostatniej części (tzw. część wspólna po punktach)
  const last = children[children.length - 1]!;
  const lastText = partText(last);
  const lastStart = body.lastIndexOf(lastText.slice(0, 40));
  if (lastStart >= 0) {
    const tail = body.slice(lastStart + lastText.length).trim();
    if (tail) blocks.push({ path: null, label: 'część wspólna', lines: splitLines(tail), is_repealed: false });
  }
  return { article, blocks };
}

/** Części artykułu, które można objaśnić osobno (nieuchylone bezpośrednie części), w kolejności tekstu. */
export function explainTargets(view: ArticleView): { path: string; label: string }[] {
  const parts = view.blocks
    .filter((b): b is ArticleBlock & { path: string } => b.path !== null && b.path !== view.article.path && !b.is_repealed)
    .map((b) => ({ path: b.path, label: b.label }));
  return [{ path: view.article.path, label: 'Cały artykuł' }, ...parts];
}

// ---------------------------------------------------------------------------
// Etykiety
// ---------------------------------------------------------------------------

/** 1 artykuł, 2 artykuły, 5 artykułów, 22 artykuły, 112 artykułów. */
export function articlesLabel(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  const word =
    n === 1 ? 'artykuł' : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? 'artykuły' : 'artykułów';
  return `${n} ${word}`;
}

/**
 * Opis tekstu jednolitego: „Dz.U. 2026 poz. 1245 (obwieszczenie z 1 września 2026 r.)”.
 * code_versions.valid_from to data obwieszczenia Marszałka Sejmu o tekście jednolitym.
 */
export function consolidatedTextLabel(tjDisplay: string, obwieszczenieDate: string | null): string {
  return obwieszczenieDate ? `${tjDisplay} (obwieszczenie z ${obwieszczenieDate} r.)` : tjDisplay;
}

// ---------------------------------------------------------------------------
// Wyszukiwanie po tekście
// ---------------------------------------------------------------------------

/**
 * Słowa zapytania → rdzenie do wyszukiwania (ta sama reguła co RPC search_code): małe litery, bez znaków
 * interpunkcyjnych na brzegach, słowa ≥ 2 znaki, końcówka odcięta (≥ 7 znaków – 2, 5–6 znaków – 1), bez powtórzeń,
 * najdłuższe pierwsze, najwyżej 6. Pusta lista = zapytanie zbyt ogólne (najdłuższe słowo < 3 znaki).
 */
export function searchStems(query: string): string[] {
  const stems = new Set<string>();
  for (const raw of query.slice(0, 200).toLowerCase().split(/\s+/)) {
    const w = raw.replace(/^[^\p{L}\p{N}§]+|[^\p{L}\p{N}§]+$/gu, '');
    if (w.length < 2) continue;
    stems.add(w.length >= 7 ? w.slice(0, -2) : w.length >= 5 ? w.slice(0, -1) : w);
  }
  const sorted = [...stems].sort((a, b) => b.length - a.length || a.localeCompare(b)).slice(0, 6);
  return sorted.length > 0 && sorted[0]!.length >= 3 ? sorted : [];
}
