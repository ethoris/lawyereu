// HTML aktu / tekstu jednolitego z API ELI (`/eli/acts/{DU}/{rok}/{poz}/text.html`, akty do 2024 r.)
// → clean_text w formacie tekstu z PDF (text/clean.ts, app/src/lib/actText.ts): jeden akapit / jednostka
// redakcyjna na wiersz – „Art. 1. …”, „§ 1. …”, „1. …”, „1) …”, „a) …”, „– …”; nagłówki („Rozdział 1”)
// i ich tytuły w osobnych wierszach; przypisy (odnośniki ISAP) wycięte do `footnotes`, w tekście „¹⁾”.
//
// Struktura HTML (próbki: data/samples/eli/all/tj_DU_1996_390_text.html, data/samples/eli/all/html/):
//   <h1><span class="head-type">…</span><span class="head-date">…</span><span class="head-title">…</span></h1>
//   <div id="toc">…</div>                                    – spis treści (pomijamy)
//   <section id="part_N"><h2 class="part">…</h2>             – część („Treść obwieszczenia”, „Załącznik – Tekst jednolity …”)
//   <div class="unit unit_arti|unit_pass|unit_pint|unit_lett|unit_chpt|unit_bran …">
//     <h3>Art.&nbsp;1.</h3> <div class="unit-inner"> <div data-template="xText">treść</div> …jednostki podrzędne… </div>
//   <ul class="enum"><li><div> - </div><div>treść</div></li></ul>   – tiret
//   <div class="cite-box"><div class="qmark-opn">„</div><div class="cite-body">…</div>
//     <div class="qmark-cls">”</div><div class="trailer">;</div></div>   – cytowane brzmienie (nowelizacje)
//   <a class="gloss-link tooltip"><sup>3)</sup><span class="tooltip-text"><span class="pro-gloss-inner">przypis</span></span></a>
//   <div class="gloss-section"><div class="gloss"><div>a)</div><div>przypis</div></div></div>
//
// CZYSTY moduł: bez paczek npm i API Node/Deno. Ten sam HTML + ta sama wersja = ten sam wynik.

export const HTML_CLEANER_VERSION = 'law-html@1';

export interface HtmlFootnote {
  /** Oznaczenie przypisu jak w tekście: '1', '14', 'a'. */
  label: string;
  /** HTML nie ma stron – null (pole dla zgodności z przypisami z PDF: {label, page, pages, text}). */
  page: null;
  pages: number[];
  text: string;
}

export interface HtmlTextResult {
  cleanText: string;
  footnotes: HtmlFootnote[];
  /**
   * HTML nie zawiera treści aktu – ISAP wstawia tylko odnośnik „patrz oryginał” do PDF (np. tekst umowy
   * międzynarodowej), a w tekście nie ma ani jednego artykułu ani paragrafu. Wtedy tekst trzeba wziąć z PDF.
   * (Pojedyncze „patrz oryginał” w załącznikach z rysunkami nie czynią tekstu niepełnym.)
   */
  incomplete: boolean;
  /** articles – jednostki „Art.”, provisions – „Art.” albo „§” (rozporządzenia). */
  stats: { lines: number; articles: number; provisions: number; originalLinks: number };
}

// ---------------------------------------------------------------------------
// Drzewo HTML (minimalny parser – HTML z ISAP jest generowany, regularny)
// ---------------------------------------------------------------------------

export interface El {
  tag: string;
  cls: string[];
  id: string;
  href: string;
  attrs: string;
  children: Node[];
  parent: El | null;
}
export type Node = El | string;

const VOID_TAGS = new Set(['br', 'img', 'meta', 'link', 'hr', 'input', 'col', 'area', 'base', 'wbr', 'source']);
const RAW_TEXT_TAGS = new Set(['script', 'style']);
const TOKEN_RE = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<![^>]*>|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+|</g;

function attr(attrs: string, name: string): string {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '') : '';
}

export function parseHtml(html: string): El {
  const root: El = { tag: '#root', cls: [], id: '', href: '', attrs: '', children: [], parent: null };
  let cur = root;
  TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = TOKEN_RE.exec(html)) !== null) {
    const tok = m[0];
    if (m[2] === undefined) {
      if (tok.startsWith('<!') || tok.startsWith('<!--')) continue;
      cur.children.push(tok);
      continue;
    }
    const tag = m[2].toLowerCase();
    if (m[1] === '/') {
      // zamknięcie: do najbliższego otwartego elementu o tej nazwie (tolerancja na brakujące zamknięcia)
      for (let e: El | null = cur; e && e !== root; e = e.parent) {
        if (e.tag === tag) {
          cur = e.parent ?? root;
          break;
        }
      }
      continue;
    }
    const attrs = m[3] ?? '';
    const el: El = {
      tag,
      cls: attr(attrs, 'class').split(/\s+/).filter(Boolean),
      id: attr(attrs, 'id'),
      href: attr(attrs, 'href'),
      attrs,
      children: [],
      parent: cur,
    };
    cur.children.push(el);
    if (RAW_TEXT_TAGS.has(tag)) {
      const end = html.toLowerCase().indexOf(`</${tag}`, TOKEN_RE.lastIndex);
      TOKEN_RE.lastIndex = end < 0 ? html.length : end;
      continue;
    }
    if (VOID_TAGS.has(tag) || /\/\s*$/.test(attrs)) continue;
    cur = el;
  }
  return root;
}

export const hasClass = (el: El, c: string): boolean => el.cls.includes(c);
export const isEl = (n: Node): n is El => typeof n !== 'string';

// ---------------------------------------------------------------------------
// Tekst w wierszu (inline)
// ---------------------------------------------------------------------------

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', sect: '§', ndash: '–', mdash: '—',
  bdquo: '„', rdquo: '”', ldquo: '“', laquo: '«', raquo: '»', shy: '', hellip: '…', deg: '°', middot: '·',
  oacute: 'ó', Oacute: 'Ó', sup2: '²', sup3: '³', frac12: '½', times: '×',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? ENTITIES[e.toLowerCase()] ?? m;
  });
}

// Indeksy górne – ta sama tabela co text/clean.ts (SUPERSCRIPT_MAP), żeby „Art. 22¹.” wyglądał jak z PDF.
export const SUPERSCRIPT_MAP: Readonly<Record<string, string>> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ',
  m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ',
  z: 'ᶻ',
};
export const SUBSCRIPT_MAP: Readonly<Record<string, string>> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
};

export function mapChars(s: string, map: Readonly<Record<string, string>>): string | null {
  let out = '';
  for (const ch of s) {
    const mapped = map[ch];
    if (mapped === undefined) return null;
    out += mapped;
  }
  return out;
}

/** '3' → '³⁾' (odnośnik przypisu jak w tekście z PDF). */
export function footnoteRef(label: string): string {
  return `${mapChars(label, SUPERSCRIPT_MAP) ?? label}⁾`;
}

const SUP_CHARS = Object.values(SUPERSCRIPT_MAP).join('');
const FOOTNOTE_GAP_RE = new RegExp(`\\s+(?=[${SUP_CHARS}]+⁾)`, 'gu');

export const collapse = (s: string): string => s.replace(/[\s ​]+/g, ' ').trim();

class Collector {
  readonly footnotes = new Map<string, HtmlFootnote>();
  /** Odnośniki „patrz oryginał” (do text.pdf) – fragmenty, których HTML nie zawiera. */
  originalLinks = 0;

  addFootnote(label: string, text: string): void {
    const l = label.replace(/\)\s*$/, '').trim();
    const t = collapse(text);
    if (!l || !t) return;
    const key = `${l}\u0000${t}`;
    if (!this.footnotes.has(key)) this.footnotes.set(key, { label: l, page: null, pages: [], text: t });
  }
}

export function rawText(n: Node): string {
  if (!isEl(n)) return decodeEntities(n);
  return n.children.map(rawText).join('');
}

export function findFirst(el: El, pred: (e: El) => boolean): El | null {
  for (const c of el.children) {
    if (!isEl(c)) continue;
    if (pred(c)) return c;
    const f = findFirst(c, pred);
    if (f) return f;
  }
  return null;
}

/**
 * Tekst elementu w jednym wierszu. Odnośniki przypisów („gloss-link”) → „³⁾” + wpis w przypisach;
 * <sup> → indeks górny, <sub> cyfry → indeks dolny; bloki wewnątrz wiersza rozdziela spacja.
 * `refs` – gdy podane, odnośniki trafiają tam zamiast do tekstu (oznaczenia jednostek w <h3>).
 */
function inlineText(n: Node, c: Collector, refs?: string[]): string {
  if (!isEl(n)) return decodeEntities(n);
  const el = n;
  if (RAW_TEXT_TAGS.has(el.tag) || el.tag === 'button' || el.tag === 'img') return '';
  if (el.tag === 'br') return ' ';
  if (el.tag === 'a' && hasClass(el, 'gloss-link')) {
    const sup = findFirst(el, (e) => e.tag === 'sup');
    const label = collapse(sup ? rawText(sup) : '').replace(/\)\s*$/, '');
    const body = findFirst(el, (e) => hasClass(e, 'pro-gloss-inner')) ?? findFirst(el, (e) => hasClass(e, 'tooltip-text'));
    if (label && body) c.addFootnote(label, inlineText(body, c));
    if (!label) return '';
    if (refs) {
      refs.push(footnoteRef(label));
      return '';
    }
    return footnoteRef(label);
  }
  if (el.tag === 'a' && (/\/text\.pdf$/i.test(el.href) || /patrz\s+orygina/i.test(rawText(el)))) {
    c.originalLinks++;
  }
  const inner = el.children.map((ch) => inlineText(ch, c, refs)).join('');
  if (el.tag === 'sup') {
    const t = collapse(inner);
    return mapChars(t, SUPERSCRIPT_MAP) ?? t;
  }
  if (el.tag === 'sub') {
    const t = collapse(inner);
    return mapChars(t, SUBSCRIPT_MAP) ?? t;
  }
  if (el.tag === 'p' || el.tag === 'div' || el.tag === 'li' || el.tag === 'td' || el.tag === 'th') return ` ${inner} `;
  return inner;
}

// ---------------------------------------------------------------------------
// Bloki → wiersze
// ---------------------------------------------------------------------------

const HEADING_LABEL_RE = /^(?:Rozdział|Dział|Oddział|Tytuł|Księga|Część|ROZDZIAŁ|DZIAŁ|ODDZIAŁ|TYTUŁ|KSIĘGA|CZĘŚĆ)\b/u;
const TIRET_RE = /^[-–—]$/;
/** Etykiety części dodawane przez ISAP („Treść obwieszczenia”, „Treść ustawy”) – nie są tekstem aktu. */
const PART_LABEL_RE = /^Treść\s+\p{L}+$/u;

class Writer {
  readonly lines: string[] = [];
  /** Oznaczenie jednostki czekające na pierwszy wiersz treści („Art. 1.” + „1. Ustawa określa:”). */
  private prefix = '';
  /** Cudzysłów otwierający cytowane brzmienie – dokleja się do następnego wiersza. */
  private quote = '';

  /** Jednostka bez własnej treści przed pierwszą podrzędną („Art. 1.” → „1.”) – oznaczenia w jednym wierszu. */
  setPrefix(p: string): void {
    this.prefix = this.prefix ? `${this.prefix} ${p}` : p;
  }

  takePrefix(): string {
    const p = this.prefix;
    this.prefix = '';
    return p;
  }

  hasPrefix(): boolean {
    return this.prefix !== '';
  }

  openQuote(q: string): void {
    this.quote += q;
  }

  /** Samotne oznaczenie (jednostka bez treści) – osobny wiersz. */
  flushPrefix(): void {
    if (this.prefix) {
      const p = this.prefix;
      this.prefix = '';
      this.push(p);
    }
  }

  push(text: string): void {
    let line = collapse(text);
    if (this.prefix) {
      const p = this.takePrefix();
      line = line ? `${p} ${line}` : p;
    }
    // „akcyzy ¹⁾” → „akcyzy¹⁾” (odnośnik przypisu w HTML bywa oddzielony spacją)
    line = line.replace(FOOTNOTE_GAP_RE, '');
    if (!line) return;
    if (this.quote) {
      line = `${this.quote}${line}`;
      this.quote = '';
    }
    this.lines.push(line);
  }

  /** Dopisuje do ostatniego wiersza bez spacji (zamknięcie cudzysłowu, „;” po cytacie). */
  append(text: string): void {
    this.flushPrefix();
    const t = collapse(text);
    if (!t || this.lines.length === 0) return;
    this.lines[this.lines.length - 1] += t;
  }
}

function isUnit(el: El): boolean {
  return el.tag === 'div' && hasClass(el, 'unit');
}

function childH3(el: El): El | null {
  return (el.children.find((c) => isEl(c) && c.tag === 'h3') as El | undefined) ?? null;
}

function unitInner(el: El): El | null {
  return (el.children.find((c) => isEl(c) && hasClass(c, 'unit-inner')) as El | undefined) ?? null;
}

/** Oznaczenie jednostki z <h3>: „Art. 5a.” + odnośniki przypisów przeniesione za oznaczenie („60)³⁾”). */
function unitLabel(h3: El, c: Collector): string {
  const refs: string[] = [];
  const label = collapse(inlineText(h3, c, refs));
  return label + refs.join('');
}

/** Nagłówek z tytułem: <h3><p>Rozdział 1</p><p><b>Przepisy ogólne</b></p></h3> → dwa wiersze. */
function headingLines(h3: El, c: Collector): string[] {
  const ps = h3.children.filter((x): x is El => isEl(x) && x.tag === 'p');
  if (ps.length === 0) {
    const t = collapse(inlineText(h3, c));
    return t ? [t] : [];
  }
  return ps.map((p) => collapse(inlineText(p, c))).filter(Boolean);
}

function renderUnit(el: El, c: Collector, w: Writer, stats: { articles: number; provisions: number }): void {
  const h3 = childH3(el);
  const inner = unitInner(el);
  const blocks = inner ? inner.children : el.children.filter((x) => x !== h3);
  if (h3) {
    const probe = collapse(rawText(h3));
    if (hasClass(el, 'with-title') || HEADING_LABEL_RE.test(probe)) {
      w.flushPrefix();
      for (const line of headingLines(h3, c)) w.push(line);
    } else {
      const label = unitLabel(h3, c);
      if (hasClass(el, 'unit_arti') || /^Art\.\s/.test(label)) stats.articles++;
      if (hasClass(el, 'unit_arti') || /^(?:Art\.|§)\s/.test(label)) stats.provisions++;
      if (label) w.setPrefix(label);
    }
  }
  renderBlocks(blocks, c, w, stats);
  w.flushPrefix();
}

function renderEnum(el: El, c: Collector, w: Writer, stats: { articles: number; provisions: number }): void {
  for (const li of el.children) {
    if (!isEl(li) || li.tag !== 'li') continue;
    const parts = li.children.filter(isEl);
    const markerEl = parts[0];
    const marker = markerEl ? collapse(inlineText(markerEl, c)) : '';
    const looksLikeMarker = marker.length > 0 && marker.length <= 6 && !/\s/.test(marker);
    if (looksLikeMarker) {
      w.setPrefix(TIRET_RE.test(marker) ? '–' : marker);
      renderBlocks(parts.slice(1), c, w, stats);
    } else {
      w.setPrefix('–');
      renderBlocks(li.children, c, w, stats);
    }
    w.flushPrefix();
  }
}

function renderTable(el: El, c: Collector, w: Writer): void {
  const rows: El[] = [];
  const collect = (e: El): void => {
    for (const ch of e.children) {
      if (!isEl(ch)) continue;
      if (ch.tag === 'tr') rows.push(ch);
      else if (ch.tag !== 'table') collect(ch);
    }
  };
  collect(el);
  for (const tr of rows) {
    const cells = tr.children
      .filter((x): x is El => isEl(x) && (x.tag === 'td' || x.tag === 'th'))
      .map((td) => collapse(inlineText(td, c)))
      .filter(Boolean);
    if (cells.length) w.push(cells.join(' | '));
  }
}

function renderBlocks(nodes: readonly Node[], c: Collector, w: Writer, stats: { articles: number; provisions: number }): void {
  let inline = '';
  const flushInline = (): void => {
    if (collapse(inline)) w.push(inline);
    inline = '';
  };
  for (const n of nodes) {
    if (!isEl(n)) {
      inline += decodeEntities(n);
      continue;
    }
    const el = n;
    const t = el.tag;
    if (RAW_TEXT_TAGS.has(t) || t === 'button' || t === 'head' || t === 'img' || t === 'nav') continue;
    if (el.id === 'toc' || el.id === 'show-all' || hasClass(el, 'toc') || hasClass(el, 'show-all')) continue;
    if (hasClass(el, 'gloss-section')) {
      flushInline();
      harvestGlossSection(el, c);
      continue;
    }
    // elementy w wierszu (span, b, i, a, sup…) – zbieramy do bieżącego akapitu
    if (['span', 'b', 'i', 'u', 'em', 'strong', 'a', 'sup', 'sub', 'small', 'font', 'br'].includes(t)) {
      inline += inlineText(el, c);
      continue;
    }
    flushInline();
    if (t === 'h1') {
      renderTitle(el, c, w);
    } else if (t === 'h2' && hasClass(el, 'part')) {
      const label = collapse(inlineText(el, c));
      if (label && !PART_LABEL_RE.test(label)) w.push(label.replace(/\s+-\s+/, ' – '));
    } else if (isUnit(el)) {
      renderUnit(el, c, w, stats);
    } else if (t === 'ul' || t === 'ol') {
      renderEnum(el, c, w, stats);
    } else if (t === 'table') {
      renderTable(el, c, w);
    } else if (hasClass(el, 'qmark-opn')) {
      w.openQuote(collapse(inlineText(el, c)) || '„');
    } else if (hasClass(el, 'qmark-cls') || hasClass(el, 'trailer')) {
      w.append(inlineText(el, c));
    } else if (attr(el.attrs, 'data-template') === 'xText' || t === 'p' || t === 'h2' || t === 'h3' || t === 'h4') {
      w.push(inlineText(el, c));
    } else {
      renderBlocks(el.children, c, w, stats);
    }
  }
  flushInline();
}

/** <h1>: rodzaj aktu wielkimi literami (jak w PDF: „USTAWA”, „OBWIESZCZENIE MINISTRA …”), data, przedmiot. */
function renderTitle(h1: El, c: Collector, w: Writer): void {
  const span = (cls: string): string => {
    const el = findFirst(h1, (e) => hasClass(e, cls));
    return el ? collapse(inlineText(el, c)) : '';
  };
  const type = span('head-type');
  const date = span('head-date');
  const title = span('head-title');
  if (!type && !date && !title) {
    w.push(inlineText(h1, c));
    return;
  }
  if (type) w.push(type.toLocaleUpperCase('pl'));
  if (date) w.push(date);
  if (title) w.push(title);
}

function harvestGlossSection(el: El, c: Collector): void {
  const visit = (e: El): void => {
    for (const ch of e.children) {
      if (!isEl(ch)) continue;
      if (hasClass(ch, 'gloss')) {
        const divs = ch.children.filter(isEl);
        const label = divs[0] ? collapse(rawText(divs[0])) : '';
        const body = divs.slice(1).map((d) => inlineText(d, c)).join(' ');
        c.addFootnote(label, body);
      } else visit(ch);
    }
  };
  visit(el);
}

// ---------------------------------------------------------------------------
// API
// ---------------------------------------------------------------------------

/** HTML z API ELI → tekst w formacie clean_text + przypisy. */
export function htmlToActText(html: string): HtmlTextResult {
  const root = parseHtml(html);
  const body = findFirst(root, (e) => e.tag === 'body') ?? root;
  const c = new Collector();
  const w = new Writer();
  const stats = { articles: 0, provisions: 0 };
  renderBlocks(body.children, c, w, stats);
  w.flushPrefix();
  const lines = w.lines.filter((l) => l.trim() !== '');
  return {
    cleanText: lines.join('\n'),
    footnotes: [...c.footnotes.values()],
    incomplete: c.originalLinks > 0 && stats.provisions === 0,
    stats: { lines: lines.length, articles: stats.articles, provisions: stats.provisions, originalLinks: c.originalLinks },
  };
}
