// Orzeczenia Trybunału Sprawiedliwości UE (i Sądu UE) interpretujące akty z katalogu – metadane z CELLAR → `eu_cases`.
// Tylko wyroki i postanowienia (CJ, CO, TJ, TO); opinii rzeczników generalnych i komunikatów nie bierzemy, bo nie są
// orzeczeniami. Tytuł urzędowy ma części rozdzielone „#”: nagłówek # strony # wniosek sądu # hasła # „Sprawa C-554/09.”
// Bez paczek npm.

import { euEli } from './catalog.ts';
import type { SparqlRow } from './client.ts';

const POL = 'http://publications.europa.eu/resource/authority/language/POL';
export const EU_CASES_PAGE = 2500;

export function casesQuery(afterCelex: string, beforeCelex = '7', limit = EU_CASES_PAGE): string {
  return `PREFIX cdm: <http://publications.europa.eu/ontology/cdm#>
SELECT ?case (SAMPLE(?e) AS ?ecli) (SAMPLE(?d) AS ?date) (GROUP_CONCAT(DISTINCT STR(?act);separator=" ") AS ?acts) (SAMPLE(?t) AS ?title) WHERE {
  ?w cdm:case-law_interpretes_resource_legal ?a ; cdm:resource_legal_id_celex ?case ; cdm:work_date_document ?d .
  ?a cdm:resource_legal_id_celex ?act .
  FILTER(REGEX(str(?act), "^3[0-9]{4}[RL][0-9]{4}$"))
  FILTER(REGEX(str(?case), "^6[0-9]{4}(CJ|CO|TJ|TO)[0-9]{4}$"))
  FILTER(str(?case) > "${afterCelex}" && str(?case) < "${beforeCelex}")
  OPTIONAL { ?w cdm:case-law_ecli ?e }
  OPTIONAL { ?x cdm:expression_belongs_to_work ?w ; cdm:expression_uses_language <${POL}> ; cdm:expression_title ?t }
} GROUP BY ?case ORDER BY ?case LIMIT ${limit}`;
}

export interface EuCaseRow {
  celex: string;
  ecli: string | null;
  case_number: string;
  judgment_date: string | null;
  judgment_type: 'SENTENCE' | 'DECISION';
  court: string;
  /** „Wyrok Trybunału (pierwsza izba) z dnia 28 lipca 2011 r.” */
  heading: string;
  parties: string | null;
  /** Kto pytał: „Wniosek o wydanie orzeczenia w trybie prejudycjalnym: …” */
  request: string | null;
  /** Hasła urzędowe: „Transport drogowy – Obowiązek używania tachografu – …” */
  keywords: string | null;
  act_elis: string[];
  source_url: string;
  fetched_at: string;
}

/** 62009CJ0554 → „C-554/09”, 62015TJ0123 → „T-123/15”. */
export function caseNumber(celex: string): string {
  const m = /^6(\d{4})([CT])[JO](\d{4})$/.exec(celex);
  if (!m) throw new RangeError(`Nieprawidłowy CELEX orzeczenia: '${celex}'`);
  return `${m[2]}-${Number(m[3])}/${m[1]!.slice(2)}`;
}

const tidy = (s: string): string => s.replace(/[\s\u00a0]+/g, ' ').trim();
const MONTHS = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];

export interface ParsedCaseTitle {
  heading: string | null;
  parties: string | null;
  request: string | null;
  keywords: string | null;
}

export function parseCaseTitle(title: string | undefined): ParsedCaseTitle {
  const parts = (title ?? '').split('#').map(tidy).filter(Boolean);
  const out: ParsedCaseTitle = { heading: null, parties: null, request: null, keywords: null };
  if (parts.length === 0 || !/^(?:Wyrok|Postanowienie|Orzeczenie)/iu.test(parts[0]!)) return out;
  out.heading = parts[0]!;
  const rest = parts.slice(1).filter((p) => !/^Spraw[ay](?:\s+połączone)?\b/iu.test(p));
  const reqIndex = rest.findIndex((p) => /^Wnios(?:ek|ki)\b/iu.test(p));
  if (reqIndex >= 0) out.request = rest.splice(reqIndex, 1)[0]!;
  // hasła: część z myślnikami między odstępami; zwykle ostatnia
  for (let i = rest.length - 1; i >= 0; i--) {
    if (/\s[-–—]\s/u.test(rest[i]!) && (i > 0 || rest.length === 1)) {
      out.keywords = rest.splice(i, 1)[0]!;
      break;
    }
  }
  if (!out.keywords && rest.length > 1) out.keywords = rest.pop()!;
  out.parties = rest.length > 0 ? rest.join(' ') : null;
  return out;
}

/** Wiersz SPARQL → `eu_cases`; `known` – akty z katalogu (orzeczenia tylko do aktów spoza niego pomijamy). */
export function euCaseRow(row: SparqlRow, known: ReadonlySet<string>, fetchedAt: Date): EuCaseRow | null {
  const celex = row.case ?? '';
  if (!/^6\d{4}[CT][JO]\d{4}$/.test(celex)) return null;
  const acts = [...new Set((row.acts ?? '').split(' ').filter(Boolean).map(euEli))].filter((e) => known.has(e)).sort();
  if (acts.length === 0) return null;
  const date = /^\d{4}-\d{2}-\d{2}/.test(row.date ?? '') ? row.date!.slice(0, 10) : null;
  const sentence = celex[6] === 'J';
  const court = celex[5] === 'C' ? 'Trybunał Sprawiedliwości UE' : 'Sąd Unii Europejskiej';
  const parsed = parseCaseTitle(row.title);
  let heading = parsed.heading;
  if (!heading) {
    // brak polskiego tytułu (orzeczenia sprzed 2004 r.) – nagłówek z metadanych
    const [y, m, d] = (date ?? '').split('-').map(Number);
    heading = `${sentence ? 'Wyrok' : 'Postanowienie'} ${celex[5] === 'C' ? 'Trybunału' : 'Sądu'}${y && m && d ? ` z dnia ${d} ${MONTHS[m - 1]} ${y} r.` : ''}`;
  }
  return {
    celex,
    ecli: row.ecli ?? null,
    case_number: caseNumber(celex),
    judgment_date: date,
    judgment_type: sentence ? 'SENTENCE' : 'DECISION',
    court,
    heading,
    parties: parsed.parties,
    request: parsed.request,
    keywords: parsed.keywords,
    act_elis: acts,
    source_url: `https://eur-lex.europa.eu/legal-content/PL/TXT/?uri=CELEX:${celex}`,
    fetched_at: fetchedAt.toISOString(),
  };
}
