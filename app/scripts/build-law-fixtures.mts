// Generuje dane przykładowe zakładki „Prawo” (src/data/mock/fixtures/law_*.json) z prawdziwych próbek
// w data/samples/eli/all/ i data/samples/saos/all/ (zwiad 2026-12-19). Kształt wierszy – wg kontraktu
// docs/decyzje/002-cale-prawo.md (tabele law_acts / law_texts, odpowiedź funkcji law-case-law).
//
// Uruchomienie (z katalogu app/, Node >= 23.6):
//   npm run fixtures:law
//
// Uproszczenia względem backendu (to tylko dane przykładowe): subject/kind liczone prostymi wyrażeniami,
// tekst jednolity tylko dla DU/1981/58 (HTML obwieszczenia DU/1996/390 przerobiony na wiersze),
// orzeczenia – pierwsze wyniki wyszukiwania SAOS (textContent w próbkach jest ucięty do 800 znaków).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { htmlToText } from '../../supabase/functions/_shared/saos/case-law.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const eliDir = join(repo, 'data', 'samples', 'eli', 'all');
const saosDir = join(repo, 'data', 'samples', 'saos', 'all');
const outDir = join(here, '..', 'src', 'data', 'mock', 'fixtures');

/** Próbki pobrano 2026-12-19 (data/sources.md, „Całe prawo”). */
const FETCHED_AT = '2026-12-19T05:50:00Z';

const readJson = <T>(dir: string, file: string): T => JSON.parse(readFileSync(join(dir, file), 'utf8')) as T;

interface EliRef {
  id: string;
  date?: string;
  art?: string;
}
interface EliItem {
  ELI: string;
  address: string;
  publisher: string;
  year: number;
  pos: number;
  title: string;
  type: string;
  status: string;
  inForce: string;
  announcementDate?: string;
  promulgation?: string;
  entryIntoForce?: string;
  displayAddress: string;
  keywords?: string[];
  textHTML: boolean;
  changeDate?: string;
  references?: Record<string, EliRef[]>;
}

const ustawy = readJson<{ items: EliItem[] }>(eliDir, 'ustawy_inforce_all_pages.json').items;
const obwieszczenia = readJson<{ items: EliItem[] }>(eliDir, 'obwieszczenia_inforce_all_pages.json').items;
const codes = readJson<{ code_eli: string; slug: string }[]>(outDir, 'codes.json');
const topics = readJson<{ slug: string; name: string }[]>(outDir, 'topics.json');

// ---------------------------------------------------------------------------
// Przedmiot aktu i rodzaj (kontrakt: „subject”, „kind”)
// ---------------------------------------------------------------------------

const MONTHS = 'stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|września|października|listopada|grudnia';
const DATE_RE = new RegExp(`\\s*z dnia \\d{1,2} (?:${MONTHS}) \\d{4} r\\.?`);

function subjectOf(title: string, type: string): string {
  const t = title.trim().replace(/\.$/, '');
  const at = DATE_RE.exec(t);
  if (!at) return t;
  if (at.index > 0 && type === 'Ustawa' && !/^Ustawa\b/.test(t)) return t.slice(0, at.index).trim(); // Konstytucja
  const rest = t
    .slice(at.index + at[0].length)
    .replace(/^\s*[-–]\s*/, '')
    .trim();
  return rest || t;
}

function kindOf(subject: string): 'base' | 'amending' | 'ratification' {
  if (/^(o zmianie\b|zmieniając[aey]\b)/i.test(subject)) return 'amending';
  if (/^o ratyfikacji\b/i.test(subject)) return 'ratification';
  return 'base';
}

const SKIPPED_STATUS = new Set(['akt objęty tekstem jednolitym', 'akt jednorazowy', 'uchylony', 'wygaśnięcie aktu']);

// ---------------------------------------------------------------------------
// Najnowszy tekst jednolity: obwieszczenie z „Tekst jednolity dla aktu” → akt bazowy; max(rok, poz.)
// ---------------------------------------------------------------------------

const tjByBase = new Map<string, EliItem>();
for (const o of obwieszczenia) {
  for (const r of o.references?.['Tekst jednolity dla aktu'] ?? []) {
    const prev = tjByBase.get(r.id);
    if (!prev || o.year > prev.year || (o.year === prev.year && o.pos > prev.pos)) tjByBase.set(r.id, o);
  }
}

const topicByKeyword: Record<string, string[]> = {};
{
  // Tematy z próbek (topics.json ma slug i nazwę; isap_keywords są w seed.sql – tu wystarczy kilka par).
  const pairs: [string, string][] = [
    ['podatki', 'podatek dochodowy od osób fizycznych'],
    ['transport', 'ruch drogowy'],
    ['praca', 'prawo pracy'],
  ];
  for (const [slug, kw] of pairs) if (topics.some((t) => t.slug === slug)) (topicByKeyword[kw] ??= []).push(slug);
}

function lawActRow(a: EliItem) {
  const subject = subjectOf(a.title, a.type);
  const refs = a.references ?? {};
  const tj = tjByBase.get(a.ELI) ?? null;
  const code = codes.find((c) => c.code_eli === a.ELI);
  const keywords = a.keywords ?? [];
  return {
    eli: a.ELI,
    publisher: a.publisher,
    year: a.year,
    position: a.pos,
    title: a.title,
    subject,
    type: a.type,
    status: a.status,
    in_force: a.inForce,
    kind: kindOf(subject),
    announcement_date: a.announcementDate ?? null,
    promulgation_date: a.promulgation ?? null,
    entry_into_force: a.entryIntoForce ?? null,
    display_address: a.displayAddress,
    keywords,
    topics: [...new Set(keywords.flatMap((k) => topicByKeyword[k] ?? []))],
    has_html: a.textHTML,
    tj_eli: tj?.ELI ?? null,
    tj_display: tj?.displayAddress ?? null,
    tj_announcement_date: tj?.announcementDate ?? null,
    tj_has_html: tj ? tj.textHTML : null,
    amendments_after_tj: tj
      ? (tj.references?.['Nowelizacje po tekście jednolitym'] ?? []).map((r) => ({ eli: r.id, date: r.date ?? null }))
      : [],
    amending_count: refs['Akty zmieniające']?.length ?? 0,
    tk_rulings: (refs['Orzeczenie TK'] ?? []).map((r) => ({ eli: r.id })),
    executive_count: refs['Akty wykonawcze']?.length ?? 0,
    code_slug: code?.slug ?? null,
    saos_code: `${a.year}/${a.pos}`,
    source_url: `https://api.sejm.gov.pl/eli/acts/${a.ELI}`,
    isap_url: `https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=${a.address}`,
    change_date: a.changeDate ?? null,
    fetched_at: FETCHED_AT,
  };
}

type LawActRow = ReturnType<typeof lawActRow>;

// ---------------------------------------------------------------------------
// Wybór aktów
// ---------------------------------------------------------------------------

const PICK = [
  'DU/1997/483', // Konstytucja
  ...codes.map((c) => c.code_eli),
  'DU/1997/602', // Prawo o ruchu drogowym – TJ, zmiany po TJ, orzeczenia TK, SAOS
  'DU/1981/58', // pracownicze ogrody działkowe – tekst jednolity w HTML (DU/1996/390)
  'DU/1991/350', // PIT – SAOS
  'DU/1994/83', // prawo autorskie – SAOS
];

const byEli = new Map(ustawy.map((a) => [a.ELI, a]));
const picked = new Map<string, LawActRow>();
for (const eli of PICK) {
  const a = byEli.get(eli);
  if (!a) throw new Error(`Brak ${eli} w ustawy_inforce_all_pages.json`);
  picked.set(eli, lawActRow(a));
}

const candidates = ustawy
  .filter((a) => !SKIPPED_STATUS.has(a.status))
  .sort((x, y) => (y.promulgation ?? '').localeCompare(x.promulgation ?? '') || y.pos - x.pos)
  .map(lawActRow);
const take = (kind: string, n: number) => {
  for (const row of candidates.filter((r) => r.kind === kind && !picked.has(r.eli)).slice(0, n)) picked.set(row.eli, row);
};
take('base', 24);
take('amending', 6);
take('ratification', 2);

// Akty zmieniające z listy „Nowelizacje po tekście jednolitym” Prawa o ruchu drogowym (link z ramki).
for (const r of picked.get('DU/1997/602')!.amendments_after_tj.slice(0, 3)) {
  const a = byEli.get(r.eli);
  if (a && !picked.has(a.ELI)) picked.set(a.ELI, lawActRow(a));
}

// Rozporządzenia: z danych „Weszło” (acts.json – wiersze tabeli acts), bez referencji ISAP.
interface ActRow {
  eli: string;
  publisher: string;
  year: number;
  position: number;
  title: string;
  type: string | null;
  status: string | null;
  in_force: string | null;
  announcement_date: string | null;
  promulgation_date: string | null;
  entry_into_force: string | null;
  display_address: string | null;
  keywords: string[];
  topics: string[];
  source_url: string;
  isap_url: string | null;
  change_date: string | null;
}
const weszlo = readJson<ActRow[]>(outDir, 'acts.json');
for (const a of weszlo.filter((x) => x.type === 'Rozporządzenie' && x.status === 'obowiązujący').slice(0, 12)) {
  const subject = subjectOf(a.title, a.type ?? '');
  picked.set(a.eli, {
    eli: a.eli,
    publisher: a.publisher,
    year: a.year,
    position: a.position,
    title: a.title,
    subject,
    type: a.type ?? 'Rozporządzenie',
    status: a.status ?? 'obowiązujący',
    in_force: a.in_force ?? 'IN_FORCE',
    kind: kindOf(subject),
    announcement_date: a.announcement_date,
    promulgation_date: a.promulgation_date,
    entry_into_force: a.entry_into_force,
    display_address: a.display_address ?? a.eli,
    keywords: a.keywords,
    topics: a.topics,
    has_html: false,
    tj_eli: null,
    tj_display: null,
    tj_announcement_date: null,
    tj_has_html: null,
    amendments_after_tj: [],
    amending_count: 0,
    tk_rulings: [],
    executive_count: 0,
    code_slug: null,
    saos_code: `${a.year}/${a.position}`,
    source_url: a.source_url,
    isap_url: a.isap_url,
    change_date: a.change_date,
    fetched_at: FETCHED_AT,
  });
}

// ---------------------------------------------------------------------------
// Tekst jednolity DU/1981/58 z HTML obwieszczenia DU/1996/390 → clean_text (jeden przepis na wiersz)
// ---------------------------------------------------------------------------

const SUP: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
const sup = (s: string) => [...s].map((c) => SUP[c] ?? c).join('');

function tjHtmlToText(html: string): { text: string; footnotes: { label: string; text: string }[] } {
  const start = html.indexOf('<section id="part_2"');
  const part = start >= 0 ? html.slice(start) : html;
  const glossAt = part.indexOf('<div class="gloss-section">'); // lista przypisów na końcu – mamy je z dymków
  let body = (glossAt >= 0 ? part.slice(0, glossAt) : part).replace(/\s+/g, ' ');
  const footnotes = new Map<string, string>();
  body = body
    .replace(
      /<A class="gloss-link tooltip"[^>]*><sup>(\d+)\)<\/sup><span class="tooltip-text"><span class="pro-gloss-inner">([\s\S]*?)<\/span><\/span><\/A>/gi,
      (_m, n: string, note: string) => {
        if (!footnotes.has(n)) footnotes.set(n, htmlToText(note));
        return `⟦${n}⟧`; // znacznik przypisu – na indeks górny po ustawieniu oznaczeń artykułów
      },
    )
    .replace(/<span class="xHidden"[\s\S]*?<\/span>/gi, '')
    .replace(/<SUP>(\d+)<\/SUP>/gi, (_m, d: string) => sup(d))
    .replace(/<div class="unit /gi, '\n<div class="unit ')
    .replace(/<P\b/gi, '\n<P')
    .replace(/<h2\b/gi, '\n<h2');
  const lines = body
    .split('\n')
    .map((l) => htmlToText(l).replace(/\s+([.,;:)])/g, '$1').trim())
    .filter((l) => l.length > 0)
    .map((l) => l.replace(/^Załącznik - /, ''));
  // „Art. 2.” w osobnym wierszu, a pod nim „1. …” → „Art. 2. 1. …” (jak w tekście ogłoszonym).
  const merged: string[] = [];
  for (const l of lines) {
    const prev = merged[merged.length - 1];
    if (prev && /^Art\.\s*\S+\.$/.test(prev) && /^1\.\s/.test(l)) merged[merged.length - 1] = `${prev} ${l}`;
    else if (prev && /^Art\.\s*\S+\.$/.test(prev)) merged[merged.length - 1] = `${prev} ${l}`;
    else merged.push(l);
  }
  // Przypis przy oznaczeniu („Art. 8⁴⁾.”) – za kropką, żeby „Art. 12¹” nie zlało się z przypisem 8.
  const text = merged
    .map((l) => l.replace(/^(Art\.\s*\d+[a-z]*[⁰¹²³⁴⁵⁶⁷⁸⁹]*)⟦(\d+)⟧\./, '$1.⟦$2⟧'))
    .join('\n')
    .replace(/\s*⟦(\d+)⟧/g, (_m, n: string) => `${sup(n)}⁾`);
  return { text, footnotes: [...footnotes].map(([label, text]) => ({ label, text })) };
}

const tjEli = 'DU/1996/390';
const tj = tjHtmlToText(readFileSync(join(eliDir, 'tj_DU_1996_390_text.html'), 'utf8'));
const lawTexts = {
  'DU/1981/58': {
    eli: 'DU/1981/58',
    source_eli: tjEli,
    source_kind: 'tj',
    format: 'html',
    source_url: `https://api.sejm.gov.pl/eli/acts/${tjEli}/text.html`,
    fetched_at: FETCHED_AT,
    clean_text: tj.text,
    footnotes: tj.footnotes,
  },
};

// ---------------------------------------------------------------------------
// Orzecznictwo: wyniki wyszukiwania SAOS (lawJournalEntryCode aktu bazowego)
// ---------------------------------------------------------------------------

interface SaosItem {
  id: number;
  courtType: string;
  courtCases: { caseNumber: string }[];
  judgmentType: string;
  judgmentDate: string;
  keywords: string[];
  division?: { name?: string; court?: { name?: string } };
  textContent?: string;
}
const COURT_NAMES: Record<string, string> = {
  SUPREME: 'Sąd Najwyższy',
  CONSTITUTIONAL_TRIBUNAL: 'Trybunał Konstytucyjny',
  NATIONAL_APPEAL_CHAMBER: 'Krajowa Izba Odwoławcza',
};

const caseLaw: Record<string, unknown> = {};
for (const [eli, file] of [
  ['DU/1997/602', 'search_ruchu_drogowego_1997_602.json'],
  ['DU/1974/141', 'search_code_1974_141.json'],
  ['DU/1991/350', 'search_code_1991_350.json'],
  ['DU/1994/83', 'search_code_1994_83.json'],
] as const) {
  const s = readJson<{ info: { totalResults: number }; links: { rel: string; href: string }[]; items: SaosItem[] }>(
    saosDir,
    file,
  );
  caseLaw[eli] = {
    total: s.info.totalResults,
    source_url: s.links.find((l) => l.rel === 'self')?.href ?? 'https://www.saos.org.pl',
    fetched_at: FETCHED_AT,
    items: s.items.map((j) => ({
      id: j.id,
      url: `https://www.saos.org.pl/judgments/${j.id}`,
      court_type: j.courtType,
      court_name: j.division?.court?.name ?? COURT_NAMES[j.courtType] ?? 'Sąd',
      case_numbers: j.courtCases.map((c) => c.caseNumber),
      judgment_date: j.judgmentDate,
      judgment_type: j.judgmentType,
      keywords: j.keywords,
      // Tylko w danych przykładowych: tekst (ucięty w próbce) do filtrowania po frazie i fragmentu.
      text: htmlToText(j.textContent ?? ''),
    })),
  };
}

// ---------------------------------------------------------------------------

mkdirSync(outDir, { recursive: true });
const write = (name: string, data: unknown) => {
  writeFileSync(join(outDir, name), `${JSON.stringify(data, null, 1)}\n`);
  console.log(`${name}: ${Array.isArray(data) ? data.length : Object.keys(data as object).length}`);
};
write('law_acts.json', [...picked.values()]);
write('law_texts.json', lawTexts);
write('law_case_law.json', caseLaw);
console.log(`DU/1981/58: ${tj.text.split('\n').length} wierszy, ${tj.footnotes.length} przypisów`);
