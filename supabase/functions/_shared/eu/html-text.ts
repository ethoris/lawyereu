// Tekst aktu UE z CELLAR (Urząd Publikacji UE, język polski) → clean_text w formacie katalogu „Prawo”: jeden akapit /
// jednostka redakcyjna na wiersz. Brzmienie zostaje urzędowe („Artykuł 6”, „1. …”, „a) …”, „(1) …” – motywy preambuły).
//
// Trzy odmiany dokumentu (próbki: data/samples/eurlex/):
// 1. wersja skonsolidowana (CELEX 0…-RRRRMMDD) – <div class="eli-container">, p.title-article-norm, div.norm z
//    span.no-parag („1.”), div.grid-list (etykieta | treść), p.modref („▼M3” – znacznik aktu zmieniającego, usuwamy),
//    przypisy p.footnote poza kontenerem;
// 2. tekst z Dziennika Urzędowego od 2004 r. – klasy z przedrostkiem oj- (p.oj-normal, p.oj-ti-art), etykiety „a)”
//    w dwukolumnowych tabelach, przypisy p.oj-note;
// 3. starszy HTML (przed 2004 r., text/html) – <div id="TexteOnly"> z samych <p>, przypisy „[1] Dz.U. …” na końcu,
//    tabele jako „a | b |”.
//
// CZYSTY moduł: bez paczek npm i API Node/Deno.

import {
  collapse,
  decodeEntities,
  type El,
  findFirst,
  footnoteRef,
  hasClass,
  type HtmlFootnote,
  isEl,
  mapChars,
  type Node,
  parseHtml,
  rawText,
  SUBSCRIPT_MAP,
  SUPERSCRIPT_MAP,
} from '../law/html-text.ts';

export const EU_HTML_CLEANER_VERSION = 'eu-html@2';

/** Wzór albo rysunek, którego nie ma w tekście – czytelnik musi wiedzieć, że coś pominięto. */
export const GRAPHIC_MARK = '[grafika – zob. oryginał]';

export interface EuTextResult {
  cleanText: string;
  footnotes: HtmlFootnote[];
  stats: { lines: number; articles: number; graphics: number };
}

/** Elementy, które nie są treścią aktu: nagłówek Dziennika, zastrzeżenie, spis treści, znaczniki zmian. */
const SKIP_CLASSES = new Set([
  'oj-hd-date', 'oj-hd-lg', 'oj-hd-ti', 'oj-hd-oj', 'oj-hd-coll', 'oj-hd-uniq',
  'reference', 'disclaimer', 'arrow', 'modref', 'hd-modifiers', 'title-fam-member', 'title-fam-member-star',
  'toc-1', 'toc-2', 'toc-3', 'toc-item', 'hd-toc-1', 'hd-toc-2', 'hd-toc-3', 'title-toc', 'title-doc-oj-reference',
  'bglang', 'bgtool',
]);
const SKIP_TAGS = new Set(['script', 'style', 'head', 'hr', 'button', 'colgroup', 'col']);
const BLOCK_TAGS = new Set(['p', 'div', 'table', 'ul', 'ol', 'dl', 'section', 'article', 'blockquote', 'h1', 'h2', 'h3', 'h4', 'txt_te']);

// „►M1 … ◄”, „▼B” w środku wiersza – znaczniki wersji skonsolidowanej, nie treść aktu
const MODIFIER_RE = /[►▼]\s*(?:[ABCMRT]\d*)?\s*|\s*◄/gu;
const DASHES_RE = /^[-–—_─]{3,}$/;
/** Oznaczenie w osobnej komórce: „a)”, „(1)”, „1.”, „1.2.”, „iv)”, „—”, „•”. */
const LABEL_RE = /^(?:[„"]?\(?(?:\d+(?:\.\d+)*|[a-z]{1,4}|[IVXL]+)[a-z]?(?:\.\)|\)|\.)|[-–—•▪◦*])$/iu;
const FOOTNOTE_HREF_RE = /^#(?:E\d|ntr|src\.|ntc)/;

class Ctx {
  readonly lines: string[] = [];
  readonly footnotes = new Map<string, HtmlFootnote>();
  graphics = 0;
  private prefix = '';

  addPrefix(p: string): void {
    const t = tidy(p);
    if (t) this.prefix = this.prefix ? `${this.prefix} ${t}` : t;
  }

  push(raw: string): void {
    const t = tidy(raw);
    if (!t) return;
    const line = this.prefix ? `${this.prefix} ${t}` : t;
    this.prefix = '';
    this.lines.push(line);
  }

  /** Etykieta bez treści (np. pusty punkt) – osobny wiersz, nie może przejść do następnej jednostki. */
  flush(): void {
    if (!this.prefix) return;
    this.lines.push(this.prefix);
    this.prefix = '';
  }

  addFootnote(label: string, text: string): void {
    const l = label.replace(/[()[\]]/g, '').trim();
    const t = tidy(text);
    if (!l || !t) return;
    const key = `${l}\u0000${t}`;
    if (!this.footnotes.has(key)) this.footnotes.set(key, { label: l, page: null, pages: [], text: t });
  }
}

function tidy(s: string): string {
  return collapse(s.replace(MODIFIER_RE, ' '))
    .replace(/\s+([,;:.)”])/gu, '$1')
    .replace(/([(„])\s+/gu, '$1');
}

const skipped = (el: El): boolean => SKIP_TAGS.has(el.tag) || el.cls.some((c) => SKIP_CLASSES.has(c));

const isSup = (el: El): boolean => el.tag === 'sup' || hasClass(el, 'superscript') || hasClass(el, 'oj-super');
const isSub = (el: El): boolean => el.tag === 'sub' || hasClass(el, 'subscript') || hasClass(el, 'oj-sub');

/** Odnośnik do przypisu: <a href="#E0002"><span class="superscript">2</span></a>, <a href="#ntr1-…">(…1…)</a>. */
function footnoteLink(el: El): string | null {
  if (el.tag !== 'a' || !FOOTNOTE_HREF_RE.test(el.href)) return null;
  const label = collapse(rawText(el)).replace(/[()\s]/g, '');
  return label && label.length <= 6 ? label : null;
}

function inline(n: Node, c: Ctx): string {
  if (!isEl(n)) return decodeEntities(n);
  if (skipped(n)) return '';
  if (n.tag === 'br') return ' ';
  if (n.tag === 'img') {
    c.graphics++;
    return ` ${GRAPHIC_MARK} `;
  }
  const note = footnoteLink(n);
  if (note) return footnoteRef(note);
  const inner = n.children.map((ch) => inline(ch, c)).join('');
  if (isSup(n)) return mapChars(collapse(inner), SUPERSCRIPT_MAP) ?? inner;
  if (isSub(n)) return mapChars(collapse(inner), SUBSCRIPT_MAP) ?? inner;
  return BLOCK_TAGS.has(n.tag) || n.tag === 'td' || n.tag === 'li' ? ` ${inner} ` : inner;
}

/** „(¹⁾)” – nawias wokół odnośnika, który w oryginale jest „(1)” w indeksie → „¹⁾”. */
function inlineText(n: Node, c: Ctx): string {
  return inline(n, c).replace(/\s*\(\s*([^\s()]+⁾)\s*\)/gu, '$1');
}

const hasBlockChild = (el: El): boolean =>
  el.children.some((ch) => isEl(ch) && !skipped(ch) && (BLOCK_TAGS.has(ch.tag) || hasBlockChild(ch)));

/** Przypis: <p class="footnote">(<a id="E0002"><span>2</span></a>) Dz.U. …</p> – etykieta z odnośnika, reszta to tekst. */
function footnoteBlock(el: El, c: Ctx): void {
  const a = findFirst(el, (e) => e.tag === 'a' && FOOTNOTE_HREF_RE.test(e.href));
  const label = a ? collapse(rawText(a)).replace(/[()\s]/g, '') : '';
  const whole = collapse(
    el.children
      .filter((ch) => ch !== a)
      .map((ch) => inline(ch, c))
      .join(''),
  );
  c.addFootnote(label || '*', whole.replace(/^\(\s*\)\s*/, ''));
}

function elements(el: El): El[] {
  return el.children.filter(isEl);
}

function rowsOf(table: El): El[][] {
  const rows: El[][] = [];
  const walk = (el: El) => {
    for (const ch of elements(el)) {
      if (ch.tag === 'tr') rows.push(elements(ch).filter((td) => td.tag === 'td' || td.tag === 'th'));
      else if (ch.tag !== 'table') walk(ch);
    }
  };
  walk(table);
  return rows;
}

/**
 * Nagłówek dokumentu w tabeli, nie treść aktu: logo i seria Dziennika (nowe akty) albo lista „►B ROZPORZĄDZENIE …,
 * zmienione przez: ►M1 …” na początku starszych wersji skonsolidowanych (tytuł aktu jest pod nią jeszcze raz).
 */
function headerRow(cells: El[]): boolean {
  const has = (el: El, test: (cls: string) => boolean) => findFirst(el, (e) => e.cls.some(test)) !== null;
  if (cells.some((td) => has(td, (cls) => cls.startsWith('oj-hd-')))) return true;
  return (
    cells.length >= 2 &&
    has(cells[0]!, (cls) => cls === 'arrow') &&
    has(cells[1]!, (cls) => cls === 'title-doc-first' || cls.startsWith('title-fam-member'))
  );
}

/** Tabela: układ „etykieta | treść” (wyliczenia w Dzienniku) → jednostka; dane → wiersz „komórka | komórka”. */
function tableBlock(table: El, c: Ctx): void {
  for (const cells of rowsOf(table)) {
    if (headerRow(cells)) continue;
    const plain = cells.map((td) => collapse(rawText(td)));
    const label = plain[0]?.replace(MODIFIER_RE, '').trim() ?? '';
    if (cells.length === 2 && LABEL_RE.test(label) && plain[1]) {
      c.flush();
      c.addPrefix(label);
      blocks(cells[1]!, c);
      c.flush();
      continue;
    }
    if (cells.length === 1) {
      blocks(cells[0]!, c);
      continue;
    }
    const texts = cells.map((td) => tidy(inlineText(td, c)));
    if (!texts.some(Boolean)) continue;
    c.flush();
    c.push(texts.map((t) => t || '–').join(' | '));
  }
}

function blocks(el: El, c: Ctx): void {
  let run = '';
  const flushRun = () => {
    if (run.trim()) c.push(run.replace(/\s*\(\s*([^\s()]+⁾)\s*\)/gu, '$1'));
    run = '';
  };
  for (const ch of el.children) {
    if (!isEl(ch)) {
      run += decodeEntities(ch);
      continue;
    }
    if (skipped(ch)) continue;
    if (ch.tag === 'table') {
      flushRun();
      tableBlock(ch, c);
      continue;
    }
    if (hasClass(ch, 'footnote') || hasClass(ch, 'oj-note')) {
      flushRun();
      footnoteBlock(ch, c);
      continue;
    }
    if (hasClass(ch, 'grid-container')) {
      flushRun();
      gridBlock(ch, c);
      continue;
    }
    if (hasClass(ch, 'no-parag')) {
      flushRun();
      c.flush();
      c.addPrefix(inlineText(ch, c));
      continue;
    }
    if (BLOCK_TAGS.has(ch.tag) || hasBlockChild(ch)) {
      flushRun();
      if (hasBlockChild(ch)) blocks(ch, c);
      else if (findFirst(ch, (e) => hasClass(e, 'no-parag'))) blocks(ch, c);
      else c.push(inlineText(ch, c));
      continue;
    }
    run += inline(ch, c);
  }
  flushRun();
}

/** <div class="grid-container"><div column-1>a)</div><div column-2>treść…</div></div> */
function gridBlock(grid: El, c: Ctx): void {
  const [first, ...rest] = elements(grid);
  if (!first) return;
  c.flush();
  c.addPrefix(inlineText(first, c));
  for (const r of rest) blocks(r, c);
  c.flush();
}

// --- starszy HTML -----------------------------------------------------------

function legacyText(root: El, c: Ctx): void {
  const raw: string[] = [];
  const walk = (el: El) => {
    for (const ch of elements(el)) {
      if (skipped(ch)) continue;
      if (ch.tag === 'p' && !hasBlockChild(ch)) raw.push(tidy(inlineText(ch, c)));
      else if (ch.tag === 'table') {
        const before = c.lines.length;
        tableBlock(ch, c);
        raw.push(...c.lines.splice(before));
      } else walk(ch);
    }
  };
  walk(root);
  for (const l of raw) {
    const note = /^\[(\d{1,3})\]\s*(.+)$/u.exec(l);
    if (note) {
      c.addFootnote(note[1]!, note[2]!);
      continue;
    }
    if (DASHES_RE.test(l)) continue;
    if (/^\++\s*TIFF\s*\++$/i.test(l)) {
      c.graphics++;
      c.push(GRAPHIC_MARK);
      continue;
    }
    c.push(l.replace(/\s*\|\s*$/, '').replace(/\s*\[(\d{1,3})\]/gu, (_, n: string) => footnoteRef(n)));
  }
}

const ARTICLE_LINE_RE = /^Artykuł\s+\d+/u;

/** HTML/XHTML z CELLAR → tekst wierszami + przypisy. Nie rzuca; pusty dokument → pusty tekst. */
export function euHtmlToText(html: string): EuTextResult {
  const root = parseHtml(html);
  const body = findFirst(root, (e) => e.tag === 'body') ?? root;
  const c = new Ctx();
  const legacy = findFirst(body, (e) => e.id === 'TexteOnly');
  if (legacy) legacyText(legacy, c);
  else {
    // Wersja skonsolidowana: przed kontenerem są tabele „zmienione przez:” – bierzemy sam kontener i przypisy za nim.
    const consolidated = findFirst(body, (e) => e.tag === 'p' && hasClass(e, 'disclaimer')) !== null;
    const container = consolidated ? findFirst(body, (e) => hasClass(e, 'eli-container')) : null;
    if (container) {
      blocks(container, c);
      for (const ch of elements(body)) if (hasClass(ch, 'footnote')) footnoteBlock(ch, c);
    } else blocks(body, c);
  }
  c.flush();
  const lines = c.lines.map((l) => (DASHES_RE.test(l) ? '—————' : l));
  return {
    cleanText: lines.join('\n'),
    footnotes: [...c.footnotes.values()],
    stats: { lines: lines.length, articles: lines.filter((l) => ARTICLE_LINE_RE.test(l)).length, graphics: c.graphics },
  };
}
