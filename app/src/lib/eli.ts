// Adresy ELI (np. 'DU/2026/1245'), ścieżki ekranów i linki do źródeł.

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
  return parseEli(eli) ? eli : null;
}

/** Ścieżka ekranu szczegółów aktu. */
export function actPath(eli: string): `/act/${string}` {
  return `/act/${eli}`;
}

/** Ścieżka ekranu szczegółów projektu. */
export function processPath(term: number, number: string): `/process/${string}` {
  return `/process/${term}/${encodeURIComponent(number)}`;
}

/** 'DU/2026/1686' → 'Dz.U. 2026 poz. 1686'; 'MP/2026/12' → 'M.P. 2026 poz. 12'. */
export function eliDisplay(eli: string): string {
  const p = parseEli(eli);
  if (!p) return eli;
  return `${p.publisher === 'DU' ? 'Dz.U.' : 'M.P.'} ${p.year} poz. ${p.position}`;
}

/** Plik PDF aktu w API ELI (tekst ogłoszony) – link zastępczy, gdy nie mamy jeszcze tekstu w bazie. */
export function eliPdfUrl(eli: string): string | null {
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
