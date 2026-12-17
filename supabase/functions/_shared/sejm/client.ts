// Klient HTTP API Sejmu – procesy legislacyjne (https://api.sejm.gov.pl/sejm).
// Bez zależności – tylko Web API (fetch, URL). Działa w Deno (Edge Functions) i w Node (Vitest).
// `fetch` i `sleep` są wstrzykiwane (testy).
//
// Endpointy (data/sources.md, openapi.json):
// - GET /sejm/term                                → Term[] (bieżąca ma current=true)
// - GET /sejm/term{n}/processes?modifiedSince=…&limit=…&offset=…  → ProcessHeader[]
//     limit: domyślnie 50, maks. 5000; domyślna kolejność wg numeru druku (stabilna między stronami).
//     modifiedSince: 'yyyy-MM-ddTHH:mm:ss' w czasie Europe/Warsaw, porównanie ostre (zob. time.ts).
// - GET /sejm/term{n}/processes/{num}            → ProcessDetails (404, gdy brak procesu)

import { formatSejmDateTime } from './time.ts';
import type { ProcessDetails, ProcessHeader, Term } from './types.ts';

export const SEJM_BASE_URL = 'https://api.sejm.gov.pl/sejm';

/** Maksymalny `limit` dla /processes wg openapi.json. */
export const SEJM_PROCESSES_MAX_LIMIT = 5000;

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface SejmClientOptions {
  baseUrl?: string;
  /** Domyślnie globalThis.fetch. */
  fetch?: FetchLike;
  /** Liczba ponowień po 429/5xx/błędzie sieci (domyślnie 3 → maks. 4 próby). */
  maxRetries?: number;
  /** Opóźnienie bazowe backoffu: base · 2^próba. Domyślnie 500 ms. */
  retryBaseDelayMs?: number;
  /** Górny limit pojedynczego opóźnienia (także dla Retry-After). Domyślnie 30 s. */
  retryMaxDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  userAgent?: string;
}

export interface ModifiedSinceOptions {
  /** Rozmiar strony (limit). Domyślnie 500, maks. 5000. */
  pageSize?: number;
  /** Bezpiecznik na liczbę stron. Domyślnie 100. */
  maxPages?: number;
}

export class SejmHttpError extends Error {
  readonly url: string;
  readonly status: number;
  readonly statusText: string;

  constructor(url: string, status: number, statusText: string) {
    super(`API Sejmu ${status} ${statusText}: ${url}`);
    this.name = 'SejmHttpError';
    this.url = url;
    this.status = status;
    this.statusText = statusText;
  }
}

export class SejmResponseError extends Error {
  readonly url: string;

  constructor(url: string, message: string) {
    super(`API Sejmu: ${message} (${url})`);
    this.name = 'SejmResponseError';
    this.url = url;
  }
}

const PRINT_NUMBER_RE = /^[0-9A-Za-z][0-9A-Za-z-]*$/;

function assertTerm(term: number): void {
  if (!Number.isInteger(term) || term < 1) throw new RangeError(`Nieprawidłowa kadencja: ${term}`);
}

function assertPrintNumber(number: string): void {
  if (!PRINT_NUMBER_RE.test(number)) throw new RangeError(`Nieprawidłowy numer druku: '${number}'`);
}

/** URL szczegółów procesu w API (kolumna processes.source_url). */
export function processApiUrl(term: number, number: string, baseUrl: string = SEJM_BASE_URL): string {
  assertTerm(term);
  assertPrintNumber(number);
  return `${baseUrl}/term${term}/processes/${encodeURIComponent(number)}`;
}

/** Znacznik odpowiedzi 404 (gdy wywołujący dopuszcza brak zasobu). */
const NOT_FOUND: unique symbol = Symbol('NOT_FOUND');

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

/** Retry-After: sekundy albo data HTTP → ms lub null. */
function parseRetryAfter(value: string | null, now: number): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const at = Date.parse(value);
  if (Number.isNaN(at)) return null;
  return Math.max(0, at - now);
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function assertProcessHeader(v: unknown, url: string): asserts v is ProcessHeader {
  if (!isObject(v) || typeof v.number !== 'string' || typeof v.title !== 'string' || typeof v.passed !== 'boolean') {
    throw new SejmResponseError(url, 'nieoczekiwany kształt procesu (brak number/title/passed)');
  }
}

export class SejmClient {
  private readonly baseUrl: string;
  private readonly fetchFn: FetchLike;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly retryMaxDelayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly userAgent: string | undefined;

  constructor(options: SejmClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? SEJM_BASE_URL).replace(/\/+$/, '');
    this.fetchFn = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.maxRetries = options.maxRetries ?? 3;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? 500;
    this.retryMaxDelayMs = options.retryMaxDelayMs ?? 30_000;
    this.sleep = options.sleep ?? defaultSleep;
    this.userAgent = options.userAgent;
  }

  /** Bieżąca kadencja (element /sejm/term z current=true). */
  async getCurrentTerm(): Promise<Term> {
    const url = `${this.baseUrl}/term`;
    const body = await this.getJson(url);
    if (!Array.isArray(body)) throw new SejmResponseError(url, 'oczekiwano tablicy kadencji');
    const current = body.find((t): t is Term => isObject(t) && t.current === true && typeof t.num === 'number');
    if (!current) throw new SejmResponseError(url, 'brak kadencji z current=true');
    return current;
  }

  /**
   * Wszystkie procesy kadencji zmienione po `since` (porównanie ostre, czas Europe/Warsaw).
   * Stronicuje limit/offset, aż strona będzie krótsza niż limit. Duplikaty (proces przesunięty między
   * stronami w trakcie pobierania) są usuwane po numerze – zostaje ostatnio pobrana wersja.
   */
  async getProcessesModifiedSince(term: number, since: Date, options: ModifiedSinceOptions = {}): Promise<ProcessHeader[]> {
    assertTerm(term);
    const pageSize = options.pageSize ?? 500;
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > SEJM_PROCESSES_MAX_LIMIT) {
      throw new RangeError(`pageSize musi być w zakresie 1..${SEJM_PROCESSES_MAX_LIMIT}`);
    }
    const maxPages = options.maxPages ?? 100;
    const modifiedSince = formatSejmDateTime(since);
    const byNumber = new Map<string, ProcessHeader>();

    for (let page = 0, offset = 0; ; page++) {
      if (page >= maxPages) {
        throw new SejmResponseError(`${this.baseUrl}/term${term}/processes`, `przekroczono maxPages=${maxPages}`);
      }
      const url = new URL(`${this.baseUrl}/term${term}/processes`);
      url.searchParams.set('modifiedSince', modifiedSince);
      url.searchParams.set('limit', String(pageSize));
      url.searchParams.set('offset', String(offset));
      const body = await this.getJson(url.toString());
      if (!Array.isArray(body)) throw new SejmResponseError(url.toString(), 'oczekiwano tablicy procesów');
      for (const item of body) {
        assertProcessHeader(item, url.toString());
        byNumber.set(item.number, item);
      }
      if (body.length < pageSize) break;
      offset += body.length;
    }
    return [...byNumber.values()];
  }

  /** Szczegóły procesu (z drzewem etapów). 404 → null. */
  async getProcess(term: number, number: string): Promise<ProcessDetails | null> {
    const url = processApiUrl(term, number, this.baseUrl);
    const body = await this.getJson(url, { allow404: true });
    if (body === NOT_FOUND) return null;
    assertProcessHeader(body, url);
    if (!Array.isArray((body as Partial<ProcessDetails>).stages)) {
      throw new SejmResponseError(url, 'brak tablicy stages w szczegółach procesu');
    }
    return body as ProcessDetails;
  }

  private async getJson(url: string, opts?: { allow404: boolean }): Promise<unknown> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (this.userAgent) headers['User-Agent'] = this.userAgent;

    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await this.fetchFn(url, { headers });
      } catch (err) {
        // Błąd sieci (TypeError w fetch) – ponawiamy jak 5xx.
        if (attempt >= this.maxRetries) throw err;
        await this.sleep(this.backoff(attempt, null));
        continue;
      }

      if (response.ok) {
        const text = await response.text();
        try {
          return JSON.parse(text) as unknown;
        } catch {
          throw new SejmResponseError(url, 'odpowiedź nie jest poprawnym JSON');
        }
      }
      if (response.status === 404 && opts?.allow404) {
        await response.body?.cancel();
        return NOT_FOUND;
      }
      if (isRetryableStatus(response.status) && attempt < this.maxRetries) {
        const retryAfter = parseRetryAfter(response.headers.get('Retry-After'), Date.now());
        await response.body?.cancel();
        await this.sleep(this.backoff(attempt, retryAfter));
        continue;
      }
      await response.body?.cancel();
      throw new SejmHttpError(url, response.status, response.statusText);
    }
  }

  private backoff(attempt: number, retryAfterMs: number | null): number {
    const base = retryAfterMs ?? this.retryBaseDelayMs * 2 ** attempt;
    return Math.min(base, this.retryMaxDelayMs);
  }
}
