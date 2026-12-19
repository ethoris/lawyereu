// Tekst aktu z PDF (RPC act_text, clean_text: jeden akapit / jednostka na wiersz) → wiersze do wyświetlenia:
// nagłówek Dziennika Ustaw, rodzaj i tytuł aktu, rozdziały, artykuły, §/ust./pkt/lit. z wcięciami, przepisy
// nowelizowane w cudzysłowie, podpis. Treść się nie zmienia – dzielimy tylko na oznaczenie („Art. 1.”) i resztę.
// Odnośniki przypisów („¹⁾”) zostają w tekście – przypisy są pod tekstem.

import { SUP_CHARS } from './provisions';

export type ActLineKind =
  /** „DZIENNIK USTAW”, „Warszawa, dnia …”, „Poz. 1657” – nagłówek pierwszej strony. */
  | 'masthead'
  /** Rodzaj aktu („USTAWA”, „ROZPORZĄDZENIE MINISTRA …”), rozdziały, działy, załączniki. */
  | 'heading'
  /** „z dnia …” i przedmiot aktu („o zmianie ustawy …”) pod rodzajem aktu, tytuł rozdziału. */
  | 'title'
  /** Wiersz zaczynający się od „Art. N.” (poza cudzysłowem). */
  | 'article'
  /** Tytuł artykułu pod „Artykuł N” (akty UE – lib/euText.ts). */
  | 'articleTitle'
  /** Zwykły akapit, § / ust. / pkt / lit. / tiret. */
  | 'text'
  /** „Prezydent Rzeczypospolitej Polskiej: K. Nawrocki”. */
  | 'signature';

export interface ActLine {
  kind: ActLineKind;
  /** Oznaczenie na początku („Art. 1.”, „§ 2.”, „1)”, „a)”, „„§ 4.”) – wyróżniane w UI; '' gdy brak. */
  lead: string;
  text: string;
  /** 0 – artykuł / § / ustęp, 1 – punkt, 2 – litera, 3 – tiret. */
  indent: number;
  /** Wiersz jest w cudzysłowie – brzmienie przepisu dodawanego lub zmienianego (nowelizacja). */
  quoted: boolean;
}

const S = `[${SUP_CHARS}]*`;
const ART_RE = new RegExp(`^(Art\\.\\s*\\d+[a-z]*${S}\\.)\\s*`);
const LEADS: readonly [RegExp, number][] = [
  [new RegExp(`^(Art\\.\\s*\\d+[a-z]*${S}\\.)\\s*`), 0],
  [new RegExp(`^(§\\s*\\d+[a-z]*${S}\\.)\\s*`), 0],
  [new RegExp(`^(\\d+[a-z]*${S}\\.)\\s+`), 0], // ustęp: „1. Treść”
  [new RegExp(`^(\\d+[a-z]*${S}\\))\\s*`), 1], // punkt: „1) treść”
  [new RegExp(`^([a-z]{1,2}${S}\\))\\s*`), 2], // litera: „a) treść”
  [/^([–-])\s+/, 3], // tiret
];

// Nagłówek strony tytułowej; w części PDF wiersze są sklejone („RZECZYPOSPOLITEJ POLSKIEJWarszawa, dnia …”,
// „Poz. 17041704”), a pliki ISAP (typ T/U) mają zamiast niego „©Kancelaria Sejmu s. 1/11 2026-12-18 Dz. U. …”.
const MASTHEAD_RE = [
  /^DZIENNIK USTAW$/,
  /^MONITOR POLSKI$/,
  /^RZECZYPOSPOLITEJ POLSKIEJ/,
  /^Warszawa, dnia /,
  /^Poz\.\s*\d+$/,
  /^©\s*Kancelaria Sejmu\b/,
];
const HEADING_RE = /^(Rozdział|DZIAŁ|Dział|Oddział|ODDZIAŁ|Część|CZĘŚĆ|Księga|KSIĘGA|Tytuł|TYTUŁ)\s+[\dIVXLCDM]+[a-z]*\b/;
const ANNEX_RE = /^Załącznik(i)?\b/;
const SIGNATURE_RE = /^[A-ZŁŚŻŹĆ][^:]{3,90}:\s+(\p{Lu}\.\s?)+\p{Lu}[\p{L}-]+$/u;

/** Napis z samych wielkich liter (z cyframi i interpunkcją), np. „USTAWA”, „ROZPORZĄDZENIE MINISTRA FINANSÓW”. */
function isUpperHeading(line: string): boolean {
  const letters = line.replace(/[^\p{L}]/gu, '');
  return letters.length >= 4 && line.length <= 160 && letters === letters.toLocaleUpperCase('pl');
}

const count = (s: string, ch: string): number => s.split(ch).length - 1;

function splitLead(line: string): { lead: string; text: string; indent: number } {
  const quote = line.startsWith('„') ? '„' : '';
  const body = quote ? line.slice(1) : line;
  for (const [re, indent] of LEADS) {
    const m = re.exec(body);
    if (m) return { lead: quote + m[1]!, text: body.slice(m[0].length), indent };
  }
  return { lead: '', text: line, indent: 0 };
}

export function actTextLines(cleanText: string): ActLine[] {
  const raw = cleanText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const out: ActLine[] = [];
  let depth = 0; // poziom cudzysłowu „…” na początku wiersza
  let beforeBody = true; // przed pierwszym artykułem / paragrafem (nagłówek i tytuł aktu)
  let afterActType = false; // poprzedni wiersz to rodzaj aktu albo „z dnia …”
  let afterChapter = false; // poprzedni wiersz to „Rozdział N”

  raw.forEach((line, i) => {
    const quoted = depth > 0 || line.startsWith('„');
    depth = Math.max(0, depth + count(line, '„') - count(line, '”'));
    const plain = (kind: ActLineKind): ActLine => ({ kind, lead: '', text: line, indent: 0, quoted: false });

    if (!quoted) {
      if (beforeBody && i < 6 && MASTHEAD_RE.some((re) => re.test(line))) {
        out.push(plain('masthead'));
        return;
      }
      if (beforeBody && isUpperHeading(line)) {
        // „USTAWA”, „ROZPORZĄDZENIE” + „MINISTRA FINANSÓW” (organ w osobnym wierszu)
        out.push(plain('heading'));
        afterActType = true;
        return;
      }
      if (afterActType && (/^z dnia /.test(line) || !LEADS.some(([re]) => re.test(line)))) {
        // „z dnia …” po rodzaju aktu, potem przedmiot („o zmianie …”, „w sprawie …”) – jeden wiersz.
        out.push(plain('title'));
        afterActType = /^z dnia /.test(line);
        return;
      }
      afterActType = false;
      if (afterChapter && !LEADS.some(([re]) => re.test(line)) && line.length <= 160 && !/[.:;]$/.test(line)) {
        out.push(plain('title'));
        afterChapter = false;
        return;
      }
      afterChapter = false;
      if (HEADING_RE.test(line) || ANNEX_RE.test(line)) {
        out.push(plain('heading'));
        afterChapter = HEADING_RE.test(line) && line.split(/\s+/).length <= 3;
        return;
      }
      if (SIGNATURE_RE.test(line)) {
        out.push(plain('signature'));
        return;
      }
      const art = ART_RE.exec(line);
      if (art) {
        beforeBody = false;
        out.push({ kind: 'article', lead: art[1]!, text: line.slice(art[0].length), indent: 0, quoted: false });
        return;
      }
    }
    const { lead, text, indent } = splitLead(line);
    if (lead && !quoted) beforeBody = false;
    out.push({ kind: 'text', lead, text, indent, quoted });
  });
  return out;
}

/**
 * Ile wierszy pokazać przed „Pokaż cały tekst”: tyle, by zmieścić ok. `budget` znaków (co najmniej `minLines`).
 * Gdy reszta byłaby krótka (< 30% budżetu), pokazujemy wszystko – zwijanie nie ma wtedy sensu.
 */
export function collapsedLineCount(lines: readonly Pick<ActLine, 'lead' | 'text'>[], budget = 2500, minLines = 8): number {
  const lengths = lines.map((l) => l.lead.length + l.text.length + 1);
  const total = lengths.reduce((a, b) => a + b, 0);
  if (total <= budget * 1.3) return lines.length;
  let sum = 0;
  let n = 0;
  while (n < lines.length && (n < minLines || sum < budget)) sum += lengths[n++]!;
  return n >= lines.length - 2 ? lines.length : n;
}

/** Etykieta przypisu z PDF („14”) → indeks górny jak w tekście („¹⁴⁾”). */
export function footnoteMark(label: string): string {
  const sup: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
  return /^\d+$/.test(label) ? `${[...label].map((c) => sup[c]).join('')}⁾` : `${label})`;
}

/** 1 strona, 2 strony, 5 stron, 22 strony, 112 stron. */
export function pagesLabel(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  const word = n === 1 ? 'strona' : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? 'strony' : 'stron';
  return `${n} ${word}`;
}
