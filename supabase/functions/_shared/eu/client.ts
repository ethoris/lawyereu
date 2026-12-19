// Klient CELLAR – repozytorium Urzędu Publikacji UE (https://publications.europa.eu): zapytania SPARQL o metadane
// i pobieranie tekstów po numerze CELEX w języku polskim. Samego EUR-Lex nie odpytujemy (blokuje automaty – tylko
// linkujemy). Ponowne wykorzystanie: decyzja Komisji 2011/833/UE (trzeba podać źródło). Bez paczek npm.

import type { FetchLike } from '../eli/client.ts';

export const SPARQL_URL = 'https://publications.europa.eu/webapi/rdf/sparql';
export const CELLAR_CELEX_URL = 'http://publications.europa.eu/resource/celex/';

export class CellarHttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`CELLAR ${status}: ${url}`);
    this.name = 'CellarHttpError';
  }
}

export interface CellarClientOptions {
  fetch?: FetchLike;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export type SparqlRow = Record<string, string>;

export interface CellarDocument {
  celex: string;
  html: string;
}

const CELEX_RE = /^[0-9][0-9A-Z()-]{6,30}$/;

/** Adres dokumentu po CELEX (źródło podawane przy tekście). */
export function celexUrl(celex: string): string {
  return `${CELLAR_CELEX_URL}${celex}`;
}

/** Odpowiedź SPARQL JSON → wiersze {zmienna: wartość}. */
export function parseSparqlResults(data: unknown): SparqlRow[] {
  const bindings = (data as { results?: { bindings?: unknown } } | null)?.results?.bindings;
  if (!Array.isArray(bindings)) throw new Error('CELLAR: odpowiedź SPARQL bez results.bindings');
  return (bindings as Record<string, { value?: unknown }>[]).map((b) => {
    const row: SparqlRow = {};
    for (const [k, v] of Object.entries(b)) if (typeof v?.value === 'string') row[k] = v.value;
    return row;
  });
}

export class CellarClient {
  private readonly fetchFn: FetchLike;
  private readonly maxRetries: number;
  private readonly baseDelay: number;
  private readonly timeoutMs: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(options: CellarClientOptions = {}) {
    this.fetchFn = options.fetch ?? ((input, init) => fetch(input, init));
    this.maxRetries = options.maxRetries ?? 3;
    this.baseDelay = options.retryBaseDelayMs ?? 1000;
    this.timeoutMs = options.timeoutMs ?? 60_000;
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  private async request(url: string, init: RequestInit): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      let error: unknown;
      try {
        const res = await this.fetchFn(url, { ...init, signal: AbortSignal.timeout(this.timeoutMs) });
        if (res.status !== 429 && res.status < 500) return res;
        await res.body?.cancel();
        error = new CellarHttpError(url, res.status);
      } catch (e) {
        error = e;
      }
      if (attempt >= this.maxRetries) throw error;
      await this.sleep(this.baseDelay * 2 ** attempt);
    }
  }

  async sparql(query: string): Promise<SparqlRow[]> {
    const res = await this.request(SPARQL_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json' },
      body: new URLSearchParams({ query }).toString(),
    });
    if (!res.ok) throw new CellarHttpError(SPARQL_URL, res.status);
    return parseSparqlResults(await res.json());
  }

  /**
   * Polski tekst dokumentu: XHTML (od 2004 r. i wersje skonsolidowane), a dla starszych aktów text/html.
   * Brak polskiej wersji w HTML → null.
   */
  async getPolishHtml(celex: string): Promise<CellarDocument | null> {
    if (!CELEX_RE.test(celex)) throw new RangeError(`Nieprawidłowy CELEX: '${celex}'`);
    const url = celexUrl(celex);
    for (const accept of ['application/xhtml+xml', 'text/html']) {
      const res = await this.request(url, { headers: { Accept: accept, 'Accept-Language': 'pol' } });
      if (res.ok) return { celex, html: await res.text() };
      await res.body?.cancel();
      // 404 / 406 = nie ma takiej postaci dokumentu po polsku
      if (res.status !== 404 && res.status !== 406) throw new CellarHttpError(url, res.status);
    }
    return null;
  }
}
