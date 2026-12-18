// Ścieżki przepisów kodeksu (code_units.path) – ta sama składnia co backend
// (supabase/functions/_shared/codes/path.ts, numbers.ts):
//   'art=22^1/par=1/pkt=2'  ↔  'art. 22¹ § 1 pkt 2'
//   'art=94^3@future'       →  drugie (przyszłe) brzmienie artykułu 94³
// Do tego: adresy ekranów, rozpoznawanie numeru przepisu wpisanego w wyszukiwarkę, linki do ISAP.

const TO_SUP: Readonly<Record<string, string>> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ',
  m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ',
};
const FROM_SUP: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(TO_SUP).map(([k, v]) => [v, k]),
);
/** Wszystkie znaki indeksu górnego używane w tekstach kodeksów (do klas znaków w wyrażeniach). */
export const SUP_CHARS = Object.values(TO_SUP).join('');

export function toSuperscript(ascii: string): string {
  let out = '';
  for (const ch of ascii) out += TO_SUP[ch] ?? ch;
  return out;
}

export function fromSuperscript(sup: string): string {
  let out = '';
  for (const ch of sup) out += FROM_SUP[ch] ?? ch;
  return out;
}

// ---------------------------------------------------------------------------
// Ścieżki
// ---------------------------------------------------------------------------

const NUM = '\\d+[a-z]*(?:\\^[0-9a-z]+)?';
const VALUE = `${NUM}(?:-${NUM})?`;
const MARKS = '(?:@future)?(?:~\\d+)?';
const SEGMENT = `(?:art|par|ust|pkt|lit|tiret)=(?:${VALUE}|[a-z]{1,2}(?:\\^[0-9a-z]+)?)${MARKS}`;
const CONTENT_PATH_RE = new RegExp(`^art=${VALUE}${MARKS}(?:/${SEGMENT})*$`);

/** Ścieżka jednostki treści (artykuł i niżej), np. 'art=22^1/par=1/pkt=2'. */
export function isContentPath(path: string): boolean {
  return path.length <= 120 && CONTENT_PATH_RE.test(path);
}

/** Ścieżka artykułu z wariantem: 'art=94^3@future/par=1' → 'art=94^3@future'. */
export function articlePathOf(path: string): string {
  return path.split('/')[0] ?? path;
}

/** Ścieżka artykułu bez wariantu (klucz w spisie treści i w RPC code_article): 'art=94^3@future' → 'art=94^3'. */
export function baseArticlePath(path: string): string {
  return articlePathOf(path).replace(/@future/g, '');
}

export function isFuturePath(path: string): boolean {
  return path.includes('@future');
}

/** Zamienia ścieżkę jednostki brzmienia przyszłego na odpowiednik w brzmieniu obowiązującym i odwrotnie. */
export function withVariant(path: string, future: boolean): string {
  const [art, ...rest] = path.split('/');
  const base = (art ?? '').replace(/@future/g, '');
  return [future ? `${base}@future` : base, ...rest].join('/');
}

/** '22^1' → '22¹', '18^3a' → '18³ᵃ', '266-280' → '266–280'. */
export function pathValueToDisplay(value: string): string {
  return value
    .split('-')
    .map((part) => {
      const i = part.indexOf('^');
      return i < 0 ? part : part.slice(0, i) + toSuperscript(part.slice(i + 1));
    })
    .join('–');
}

const PREFIX: Record<string, (v: string) => string> = {
  art: (v) => `art. ${v}`,
  par: (v) => `§ ${v}`,
  ust: (v) => `ust. ${v}`,
  pkt: (v) => `pkt ${v}`,
  lit: (v) => `lit. ${v}`,
  tiret: (v) => `tiret ${v}`,
};

/** Oznaczenie przepisu do cytowania, np. 'art. 22¹ § 1 pkt 2'. Nieznany format → sama ścieżka. */
export function pathToCitation(path: string): string {
  const future = path.includes('@future');
  const clean = path.replace(/@future/g, '').replace(/~\d+/g, '');
  const parts: string[] = [];
  for (const seg of clean.split('/')) {
    const eq = seg.indexOf('=');
    const fmt = PREFIX[seg.slice(0, eq)];
    if (eq < 0 || !fmt) return path;
    parts.push(fmt(pathValueToDisplay(seg.slice(eq + 1))));
  }
  return parts.join(' ') + (future ? ' (brzmienie przyszłe)' : '');
}

/** Oznaczenie części artykułu względem artykułu: 'art=22/par=1/pkt=2' → '§ 1 pkt 2'; sam artykuł → 'cały artykuł'. */
export function relativeCitation(path: string): string {
  const rest = path.replace(/@future/g, '').split('/').slice(1).join('/');
  if (!rest) return 'cały artykuł';
  const full = pathToCitation(`art=0/${rest}`);
  return full.replace(/^art\. 0 /, '');
}

// ---------------------------------------------------------------------------
// Adresy ekranów: /kodeks/kp, /kodeks/kp/art=22^1/par=1
// ---------------------------------------------------------------------------

export function codeScreenPath(slug: string): `/kodeks/${string}` {
  return `/kodeks/${slug}`;
}

/** Każdy segment ścieżki kodowany osobno ('^' i '@' w adresie), ukośniki zostają. */
export function provisionScreenPath(slug: string, path: string): `/kodeks/${string}` {
  return `/kodeks/${slug}/${path.split('/').map(encodeURIComponent).join('/')}`;
}

/** Parametr trasy `kodeks/[slug]/[...path]` → ścieżka przepisu albo null (nieprawidłowa). */
export function provisionPathFromRouteParam(param: string | string[] | undefined): string | null {
  if (param === undefined) return null;
  const segments = Array.isArray(param) ? param : param.split('/');
  let decoded: string;
  try {
    decoded = segments.map((s) => decodeURIComponent(s)).join('/');
  } catch {
    return null;
  }
  const path = decoded.replace(/^\/+|\/+$/g, '');
  return isContentPath(path) ? path : null;
}

// ---------------------------------------------------------------------------
// Numer przepisu wpisany w wyszukiwarkę: „22¹”, „art. 94”, „art. 22 § 1”, „art 18^3a”, „art. 22(1) par. 2”
// ---------------------------------------------------------------------------

// liczba: cyfry, litery („41a”), indeks górny jako „¹ᵃ”, „^1a” albo „(1)” (zapis SAOS / klawiatura)
const Q_NUM = `(\\d+)([a-z]*)(?:([${SUP_CHARS}]+)|\\^([0-9a-z]+)|\\(([0-9a-z]+)\\))?`;
const Q_PART = new RegExp(`^(§|par\\.?|ust\\.?|pkt\\.?|lit\\.?)\\s*(?:${Q_NUM}|([a-z]{1,2})(?:\\)|(?=\\s|$)))`, 'i');
const Q_ART = new RegExp(`^(?:art(?:ykuł|ykul)?\\.?\\s*)?${Q_NUM}(?=\\s|$|§)`, 'i');
const PART_KEY: Record<string, string> = { '§': 'par', par: 'par', ust: 'ust', pkt: 'pkt', lit: 'lit' };

function numberValue(m: RegExpExecArray, offset: number): string {
  const digits = m[offset]!;
  const letters = (m[offset + 1] ?? '').toLowerCase();
  const sup = m[offset + 2] ? fromSuperscript(m[offset + 2]!) : (m[offset + 3] ?? m[offset + 4] ?? '').toLowerCase();
  return `${digits}${letters}${sup ? `^${sup}` : ''}`;
}

/**
 * Zapytanie wyglądające na numer przepisu → ścieżka (bez sprawdzania, czy przepis istnieje), inaczej null.
 * „22¹” → 'art=22^1'; „art. 22 § 1” → 'art=22/par=1'; „art. 3 ust. 1 pkt 2 lit. a)” → 'art=3/ust=1/pkt=2/lit=a'.
 */
export function parseProvisionQuery(query: string): string | null {
  let rest = query.trim().replace(/\s+/g, ' ');
  const art = Q_ART.exec(rest);
  if (!art) return null;
  const parts = [`art=${numberValue(art, 1)}`];
  rest = rest.slice(art[0].length).trim();
  while (rest.length > 0) {
    const m = Q_PART.exec(rest);
    if (!m) return null;
    const key = PART_KEY[m[1]!.toLowerCase().replace('.', '')];
    if (!key) return null;
    const value = m[7] ? m[7].toLowerCase() : numberValue(m, 2);
    parts.push(`${key}=${value}`);
    rest = rest.slice(m[0].length).replace(/^[.)]/, '').trim();
  }
  const path = parts.join('/');
  return isContentPath(path) ? path : null;
}

// ---------------------------------------------------------------------------
// ISAP
// ---------------------------------------------------------------------------

const ISAP_DOC = 'https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=';

/**
 * Kodeksy: slug (adres ekranu) → akt bazowy (ELI) i jego adres ISAP. Ta sama lista co tabela `codes`
 * i supabase/functions/_shared/codes/catalog.ts. Adresy ISAP z docs/PLAN.md („Kodeksy na start”) – przed 2012 r.
 * adres zawiera numer Dziennika, więc nie wynika z ELI. Strona ISAP aktu bazowego zawiera wszystkie teksty
 * jednolite i akty zmieniające.
 */
export const CODE_CATALOG: readonly { slug: string; codeEli: string; name: string; isapAddress: string }[] = [
  { slug: 'kp', name: 'Kodeks pracy', codeEli: 'DU/1974/141', isapAddress: 'WDU19740240141' },
  { slug: 'kc', name: 'Kodeks cywilny', codeEli: 'DU/1964/93', isapAddress: 'WDU19640160093' },
  { slug: 'kk', name: 'Kodeks karny', codeEli: 'DU/1997/553', isapAddress: 'WDU19970880553' },
  { slug: 'kw', name: 'Kodeks wykroczeń', codeEli: 'DU/1971/114', isapAddress: 'WDU19710120114' },
  { slug: 'kro', name: 'Kodeks rodzinny i opiekuńczy', codeEli: 'DU/1964/59', isapAddress: 'WDU19640090059' },
  { slug: 'kpc', name: 'Kodeks postępowania cywilnego', codeEli: 'DU/1964/296', isapAddress: 'WDU19640430296' },
  { slug: 'kpk', name: 'Kodeks postępowania karnego', codeEli: 'DU/1997/555', isapAddress: 'WDU19970890555' },
  { slug: 'kpa', name: 'Kodeks postępowania administracyjnego', codeEli: 'DU/1960/168', isapAddress: 'WDU19600300168' },
];

/** 'kp' → 'DU/1974/141'; nieznany slug → null. */
export function codeEliForSlug(slug: string | null | undefined): string | null {
  const s = (slug ?? '').trim().toLowerCase();
  return CODE_CATALOG.find((c) => c.slug === s)?.codeEli ?? null;
}

/** Kodeks o danym akcie bazowym (np. obserwowany „akt” DU/1974/141 to Kodeks pracy) albo null. */
export function codeByEli(eli: string): { slug: string; name: string } | null {
  const entry = CODE_CATALOG.find((c) => c.codeEli === eli);
  return entry ? { slug: entry.slug, name: entry.name } : null;
}

export function codeIsapUrl(codeEli: string): string | null {
  const entry = CODE_CATALOG.find((c) => c.codeEli === codeEli);
  return entry ? ISAP_DOC + entry.isapAddress : null;
}
