// Adresy ELI (np. 'DU/2026/1245'), ścieżki ekranów i linki do źródeł.
// Akty UE mają w naszym katalogu adres 'EU/<CELEX>': 'EU/32006R0561' (akt), 'EU/02006R0561-20241231' (wersja skonsolidowana).

const ELI_RE = /^(DU|MP)\/(\d{4})\/(\d{1,5})$/;

export interface EliParts {
  publisher: 'DU' | 'MP';
  year: number;
  position: number;
}

export function parseEli(eli: string | null | undefined): EliParts | null {
  if (!eli) return null;
  const m = ELI_RE.exec(eli.trim());
  if (!m) return null;
  return { publisher: m[1] as 'DU' | 'MP', year: Number(m[2]), position: Number(m[3]) };
}

const EU_ELI_RE = /^EU\/(\d)(\d{4})([A-Z]{1,2})(\d{4})(?:-(\d{4})(\d{2})(\d{2}))?$/;

export interface EuEliParts {
  celex: string;
  year: number;
  number: number;
  /** R – rozporządzenie, L – dyrektywa. */
  kind: string;
  /** Data wersji skonsolidowanej (YYYY-MM-DD); null – akt w brzmieniu ogłoszonym. */
  consolidated: string | null;
}

export function parseEuEli(eli: string | null | undefined): EuEliParts | null {
  const m = eli ? EU_ELI_RE.exec(eli.trim()) : null;
  if (!m) return null;
  return {
    celex: eli!.trim().slice(3),
    year: Number(m[2]),
    number: Number(m[4]),
    kind: m[3]!,
    consolidated: m[5] ? `${m[5]}-${m[6]}-${m[7]}` : null,
  };
}

/**
 * Numer aktu UE tak, jak się go powołuje: '561/2006', '2020/1055' (od 2015 r. najpierw rok), dyrektywy '2006/126';
 * przed 1999 r. rok dwucyfrowy: '3821/85', '96/53'.
 */
export function euNumber(p: Pick<EuEliParts, 'kind' | 'year' | 'number'>): string {
  const year = p.year < 1999 ? String(p.year).slice(2) : String(p.year);
  return p.kind === 'R' && p.year < 2015 ? `${p.number}/${year}` : `${year}/${p.number}`;
}

export const isEuEli = (eli: string | null | undefined): boolean => parseEuEli(eli) !== null;

/** Strona aktu / orzeczenia w EUR-Lex po polsku (dla ludzi – teksty pobieramy z CELLAR). */
export function eurLexUrl(celex: string): string {
  return `https://eur-lex.europa.eu/legal-content/PL/TXT/?uri=CELEX:${celex}`;
}

/**
 * Parametr trasy `act/[...eli]` → ELI. Expo Router podaje segmenty jako tablicę (['DU','2026','1245']);
 * na wszelki wypadek przyjmujemy też napis (z ukośnikami lub zakodowany).
 */
export function eliFromRouteParam(param: string | string[] | undefined): string | null {
  if (param === undefined) return null;
  const joined = Array.isArray(param) ? param.join('/') : param;
  let decoded: string;
  try {
    decoded = decodeURIComponent(joined);
  } catch {
    return null;
  }
  const eli = decoded.replace(/^\/+|\/+$/g, '').toUpperCase();
  return parseEli(eli) || isEuEli(eli) ? eli : null;
}

/** Ścieżka ekranu szczegółów aktu. Akty UE są tylko w „Prawie”. */
export function actPath(eli: string): `/act/${string}` | `/prawo/${string}` {
  return isEuEli(eli) ? `/prawo/${eli}` : `/act/${eli}`;
}

/** Ścieżka ekranu szczegółów projektu. */
export function processPath(term: number, number: string): `/process/${string}` {
  return `/process/${term}/${encodeURIComponent(number)}`;
}

/**
 * 'DU/2026/1686' → 'Dz.U. 2026 poz. 1686'; 'MP/2026/12' → 'M.P. 2026 poz. 12';
 * 'EU/32006R0561' → 'UE 561/2006', 'EU/32020R1055' → 'UE 2020/1055' (zob. euNumber).
 */
export function eliDisplay(eli: string): string {
  const eu = parseEuEli(eli);
  if (eu) return `UE ${euNumber(eu)}`;
  const p = parseEli(eli);
  if (!p) return eli;
  return `${p.publisher === 'DU' ? 'Dz.U.' : 'M.P.'} ${p.year} poz. ${p.position}`;
}

/** Plik PDF aktu w API ELI albo EUR-Lex (tekst ogłoszony) – link zastępczy, gdy nie mamy jeszcze tekstu w bazie. */
export function eliPdfUrl(eli: string): string | null {
  const eu = parseEuEli(eli);
  if (eu) return `https://eur-lex.europa.eu/legal-content/PL/TXT/PDF/?uri=CELEX:${eu.celex}`;
  const p = parseEli(eli);
  return p ? `https://api.sejm.gov.pl/eli/acts/${p.publisher}/${p.year}/${p.position}/text.pdf` : null;
}

/**
 * Link do ISAP zbudowany z samego ELI – gdy aktu nie ma jeszcze w bazie (brak isap_url).
 * Od 2012 r. Dziennik Ustaw nie ma numerów, więc adres ISAP to W + wydawca + rok + '000' + pozycja (4 cyfry),
 * np. WDU20260001686. Dla starszych aktów potrzebny jest numer dziennika – wtedy null.
 */
export function isapUrlFromEli(eli: string): string | null {
  const p = parseEli(eli);
  if (!p || p.year < 2012 || p.position > 9999) return null;
  return `https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=W${p.publisher}${p.year}000${String(p.position).padStart(4, '0')}`;
}

/** Strona przebiegu procesu legislacyjnego na sejm.gov.pl (dla ludzi; source_url to API). */
export function sejmProcessPageUrl(term: number, number: string): string {
  return `https://www.sejm.gov.pl/Sejm${term}.nsf/PrzebiegProc.xsp?nr=${encodeURIComponent(number)}`;
}
