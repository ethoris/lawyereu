// Tekst aktu UE (law_texts, źródło CELLAR / EUR-Lex: jedna jednostka na wiersz) → wiersze do wyświetlenia.
// Układ jest inny niż w Dzienniku Ustaw: „Artykuł 6” to osobny wiersz (pod nim bywa tytuł artykułu), ustępy „1. …”,
// litery „a) …”, podpunkty „(i) …”, w preambule ponumerowane motywy „(1) …”. Treść się nie zmienia.

import type { ActLine, ActLineKind } from './actText';

const ARTICLE_RE = /^Artykuł\s+\d+[a-z]*$/;
const UNIT = '(?:ROZDZIAŁ|Rozdział|SEKCJA|Sekcja|PODSEKCJA|Podsekcja|TYTUŁ|Tytuł|CZĘŚĆ|Część|DZIAŁ|Dział|ZAŁĄCZNIK|Załącznik|DODATEK|Dodatek)';
const HEADING_RE = new RegExp(`^${UNIT}(?:\\s+(?:[IVXLC]+[A-Za-z]?|\\d+[a-z]*|[A-Z]))?(?:\\s*[—–-]\\s.*)?$`);
const ACT_TYPE_RE = /^(?:ROZPORZĄDZENIE|DYREKTYWA|Rozporządzenie|Dyrektywa)\s/;
const SIGNED_RE = /^Sporządzono w(?:e)? \p{Lu}/u;

const ROMAN = '(?:i{1,3}|iv|vi{0,3}|ix|xi{0,3}|xiv|xv)';
const LEADS: readonly [RegExp, number][] = [
  [/^(\d+[a-z]*\.)\s+/, 0], // ustęp: „1. Treść”
  [/^(\d+(?:\.\d+)+\.)\s+/, 0], // w załącznikach: „1.2. Treść”
  [/^(\d+[a-z]*\))\s+/, 1], // punkt: „1) treść”
  [new RegExp(`^(\\(${ROMAN}\\))\\s+`), 2], // podpunkt: „(i) treść”
  [/^(\(?[a-z]{1,2}\))\s+/, 1], // litera: „a) treść”, „ha) treść”
  [/^([—–•-])\s+/, 2], // tiret
];
/** Motyw preambuły („(1) …”) albo definicja w części normatywnej. */
const NUMBER_IN_PARENS_RE = /^(\(\d+[a-z]?\))\s+/;
/** „i)”, „v)”, „x)” to litera, gdy poprzednia litera to h / u / w–v; inaczej podpunkt rzymski. */
const AMBIGUOUS: Readonly<Record<string, RegExp>> = { i: /^h/, v: /^u/, x: /^[wv]/ };
const ROMAN_PLAIN_RE = new RegExp(`^${ROMAN}$`);

function isUpperHeading(line: string): boolean {
  const letters = line.replace(/[^\p{L}]/gu, '');
  return letters.length >= 8 && line.length <= 200 && !line.includes(' | ') && letters === letters.toLocaleUpperCase('pl');
}

const isTitleLike = (line: string, max: number): boolean =>
  line.length <= max &&
  !/[.;:,]$/.test(line) &&
  !line.includes(' | ') &&
  !ARTICLE_RE.test(line) &&
  !HEADING_RE.test(line) &&
  !NUMBER_IN_PARENS_RE.test(line) &&
  !LEADS.some(([re]) => re.test(line));

export function euTextLines(cleanText: string): ActLine[] {
  const raw = cleanText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const out: ActLine[] = [];
  let inTitle = false; // pod rodzajem aktu: „z dnia …”, „w sprawie …”, „(Tekst mający znaczenie dla EOG)”
  let preamble = true; // przed pierwszym artykułem
  let after: 'article' | 'heading' | null = null; // następny wiersz może być tytułem
  let signature = false;
  let letter = ''; // ostatnia litera wyliczenia – rozstrzyga „i)”

  raw.forEach((line, i) => {
    const plain = (kind: ActLineKind): void => {
      out.push({ kind, lead: '', text: line, indent: 0, quoted: false });
    };
    const titleOf = after;
    after = null;

    if (i === 0 && ACT_TYPE_RE.test(line)) {
      inTitle = true;
      return plain('heading');
    }
    if (ARTICLE_RE.test(line)) {
      inTitle = preamble = signature = false;
      letter = '';
      after = 'article';
      out.push({ kind: 'article', lead: line, text: '', indent: 0, quoted: false });
      return;
    }
    if (HEADING_RE.test(line)) {
      inTitle = preamble = signature = false;
      letter = '';
      after = 'heading';
      return plain('heading');
    }
    if (inTitle && i < 8 && !isUpperHeading(line) && !/^uwzględniając/i.test(line)) return plain('title');
    inTitle = false;
    if (titleOf && isTitleLike(line, titleOf === 'article' ? 200 : 300)) {
      return plain(titleOf === 'article' ? 'articleTitle' : 'title');
    }
    if (SIGNED_RE.test(line)) {
      signature = true;
      return plain('signature');
    }
    if (signature && isTitleLike(line, 80)) return plain('signature');
    signature = false;
    if (isUpperHeading(line)) return plain('heading');

    const num = NUMBER_IN_PARENS_RE.exec(line);
    if (num) {
      out.push({ kind: 'text', lead: num[1]!, text: line.slice(num[0].length), indent: preamble ? 0 : 1, quoted: false });
      return;
    }
    for (const [re, level] of LEADS) {
      const m = re.exec(line);
      if (!m) continue;
      let indent = level;
      const label = m[1]!.replace(/[()]/g, '');
      if (/^\d/.test(label)) letter = '';
      else if (level === 1) {
        const before = AMBIGUOUS[label];
        if (before ? !before.test(letter) : label.length > 1 && ROMAN_PLAIN_RE.test(label)) indent = 2;
        else letter = label;
      }
      out.push({ kind: 'text', lead: m[1]!, text: line.slice(m[0].length), indent, quoted: false });
      return;
    }
    plain('text');
  });
  return out;
}
