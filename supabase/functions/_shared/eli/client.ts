// Klient HTTP API ELI (https://api.sejm.gov.pl/eli). Bez zależności – tylko Web API (fetch, URL),
// działa w Deno (Edge Functions) i w Node (Vitest). `fetch` wstrzykiwany dla testów.
//
// Nagłówki Accept (data/sources.md):
// - JSON: application/json,
// - text.html / plik typu H: text/html (z application/json API odpowiada 406),
// - PDF: application/pdf.

import { formatEliDateTime } from './time.ts';
import type { EliAct, EliActList, EliSearchParams, EliTextType } from './types.ts';
import { ELI_TEXT_TYPES } from './types.ts';

export const ELI_BASE_URL = 'https://api.sejm.gov.pl/eli';

/** Maksymalny `limit` dla /changes/acts wg openapi.json. */
export const ELI_CHANGES_MAX_LIMIT = 500;

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface EliClientOptions {
  baseUrl?: string;
  /** Domyślnie globalThis.fetch. */
  fetch?: FetchLike;
  /** Liczba ponowień po 429/5xx/błędzie sieci (domyślnie 3 → maks. 4 próby). */
  maxRetries?: number;
  /** Opóźnienie bazowe backoffu: base · 2^próba (+ losowy jitter do 25%). Domyślnie 500 ms. */
  retryBaseDelayMs?: number;
  /** Górny limit pojedynczego opóźnienia (także dla Retry-After). Domyślnie 30 s. */
  retryMaxDelayMs?: number;
  /** Wstrzykiwany sleep (testy). */
  sleep?: (ms: number) => Promise<void>;
  /** Opcjonalny nagłówek User-Agent. */
  userAgent?: string;
}

export class EliHttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
    readonly statusText: string,
  ) {
    super(`ELI ${status} ${statusText}: ${url}`);
    this.name = 'EliHttpError';
  }
}

export class EliResponseError extends Error {
  constructor(
    readonly url: string,
    message: string,
  ) {
    super(`ELI: ${message} (${url})`);
    this.name = 'EliResponseError';
  }
}

const ELI_RE = /^([A-ZĄĘĆŁŃÓŚŻŹ_]{2,3})\/(\d{4})\/(\d{1,6})$/;
const FILE_NAME_RE = /^[A-Za-z0-9._-]+$/;

/** Rozbija ELI 'DU/2026/1245' na części; rzuca przy złym formacie (chroni przed wstrzyknięciem ścieżki). */
export function parseEli(eli: string): { publisher: string; year: number; position: number } {
  const m = ELI_RE.exec(eli);
  if (!m) throw new RangeError(`Nieprawidłowy ELI: '${eli}' (oczekiwano np. 'DU/2026/1245')`);
  const [, publisher, year, position] = m;
  return { publisher: publisher as string, year: Number(year), position: Number(position) };
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

/** Retry-After: liczba sekund albo data HTTP. Zwraca ms lub null. */
function parseRetryAfter(value: string | null, now: number): number | null {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const at = Date.parse(value);
  if (Number.isNaN(at)) return null;
  return Math.max(0, at - now);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Minimalna kontrola kształtu – pełnej walidacji nie robimy, `raw` i tak trafia do bazy. */
function assertAct(value: unknown, url: string): asserts value is EliAct {
  if (
    !isRecord(value) ||
    typeof value.ELI !== 'string' ||
    typeof value.publisher !== 'string' ||
    typeof value.year !== 'number' ||
    typeof value.pos !== 'number' ||
    typeof value.title !== 'string'
  ) {
    throw new EliResponseError(url, 'odpowiedź nie wygląda na akt (brak ELI/publisher/year/pos/title)');
  }
}

function assertActList(value: unknown, url: string): asserts value is EliActList {
  if (
    !isRecord(value) ||
    !Array.isArray(value.items) ||
    typeof value.totalCount !== 'number' ||
    typeof value.offset !== 'number'
  ) {
    throw new EliResponseError(url, 'odpowiedź nie wygląda na listę aktów (brak items/totalCount/offset)');
  }
  for (const item of value.items) assertAct(item, url);
}

export class EliClient {
  private readonly baseUrl: string;
  private readonly fetchFn: FetchLike;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly retryMaxDelayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly userAgent: string | undefined;

  constructor(options: EliClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? ELI_BASE_URL).replace(/\/+$/, '');
    // Owinięcie zachowuje `this` dla globalThis.fetch (w Deno/przeglądarce wywołanie bez kontekstu rzuca).
    const f = options.fetch;
    this.fetchFn = f ?? ((input, init) => globalThis.fetch(input, init));
    this.maxRetries = options.maxRetries ?? 3;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? 500;
    this.retryMaxDelayMs = options.retryMaxDelayMs ?? 30_000;
    this.sleep = options.sleep ?? defaultSleep;
    this.userAgent = options.userAgent;
  }

  /**
   * Wszystkie akty zmienione od `since` (DU i MP – filtrowanie po publisher po stronie wołającego).
   * `since` formatowany jako 'yyyy-MM-ddTHH:mm:ss' w czasie Europe/Warsaw – zob. time.ts.
   * Pobiera kolejne strony (limit/offset), aż zbierze `totalCount` elementów lub dostanie pustą stronę.
   * Wynik deduplikowany po ELI (gdy rekord zmieni się w trakcie stronicowania, może trafić na dwie
   * strony – zostaje nowsza wersja, czyli ta z późniejszej strony).
   */
  async getChanges(since: Date, options: { pageSize?: number } = {}): Promise<EliAct[]> {
    const pageSize = Math.min(Math.max(1, Math.floor(options.pageSize ?? ELI_CHANGES_MAX_LIMIT)), ELI_CHANGES_MAX_LIMIT);
    const byEli = new Map<string, EliAct>();
    let offset = 0;
    // Twardy limit iteracji – zabezpieczenie przed zapętleniem przy dziwnej odpowiedzi.
    for (let page = 0; page < 10_000; page++) {
      const result = await this.getChangesPage(since, offset, pageSize);
      for (const act of result.items) {
        byEli.delete(act.ELI); // nowsza wersja na końcu kolejności
        byEli.set(act.ELI, act);
      }
      offset += result.items.length;
      if (result.items.length === 0 || offset >= result.totalCount) break;
    }
    return [...byEli.values()];
  }

  /** Jedna strona /changes/acts. */
  async getChangesPage(since: Date, offset: number, limit: number): Promise<EliActList> {
    const url = this.url('/changes/acts', {
      since: formatEliDateTime(since),
      limit: String(limit),
      offset: String(offset),
    });
    const body = await this.getJson(url);
    assertActList(body, url);
    return body;
  }

  /** Szczegóły aktu: GET /acts/{publisher}/{year}/{pos}. 404 → EliHttpError(status 404). */
  async getAct(eli: string): Promise<EliAct> {
    const { publisher, year, position } = parseEli(eli);
    const url = this.url(`/acts/${encodeURIComponent(publisher)}/${year}/${position}`);
    const body = await this.getJson(url);
    assertAct(body, url);
    return body;
  }

  /** Jedna strona wyszukiwania GET /acts/search (paginację robi wołający: limit/offset/totalCount). */
  async search(params: EliSearchParams): Promise<EliActList> {
    const query: Record<string, string> = {};
    for (const [key, value] of Object.entries(params) as [string, unknown][]) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        if (value.length > 0) query[key] = value.join(','); // keyword: lista po przecinku
      } else if (typeof value === 'boolean') {
        if (value) query[key] = '1'; // inForce: '1' = tylko obowiązujące, brak = wszystkie
      } else {
        query[key] = String(value);
      }
    }
    const url = this.url('/acts/search', query);
    const body = await this.getJson(url);
    assertActList(body, url);
    return body;
  }

  /**
   * Pobiera plik tekstu aktu: GET /acts/{publisher}/{year}/{pos}/text/{type}/{fileName}.
   * `type` i `fileName` – z `texts[]` szczegółów aktu (np. pickBestTextFile z map.ts).
   */
  async downloadText(eli: string, type: EliTextType, fileName: string): Promise<Uint8Array> {
    const { publisher, year, position } = parseEli(eli);
    if (!ELI_TEXT_TYPES.includes(type)) throw new RangeError(`Nieznany typ tekstu: '${type}'`);
    if (!FILE_NAME_RE.test(fileName)) throw new RangeError(`Nieprawidłowa nazwa pliku: '${fileName}'`);
    const url = this.url(`/acts/${encodeURIComponent(publisher)}/${year}/${position}/text/${type}/${fileName}`);
    // Uwaga: API odpowiada 406 na `Accept: application/pdf` (sprawdzone 2026-12-18), a z `*/*` zwraca PDF.
    const res = await this.request(url, '*/*');
    return new Uint8Array(await res.arrayBuffer());
  }

  /**
   * HTML tekstu aktu: GET /acts/{publisher}/{year}/{pos}/text.html (tylko akty do 2024 r., `textHTML: true`).
   * Uwaga: dla części aktów API zwraca 200 z pustą treścią (np. Konstytucja DU/1997/483, textHTML=false).
   */
  async getHtml(eli: string): Promise<string> {
    const { publisher, year, position } = parseEli(eli);
    const url = this.url(`/acts/${encodeURIComponent(publisher)}/${year}/${position}/text.html`);
    const res = await this.request(url, 'text/html');
    return await res.text();
  }

  // -------------------------------------------------------------------------

  private url(path: string, query: Record<string, string> = {}): string {
    const u = new URL(this.baseUrl + path);
    for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
    return u.toString();
  }

  private async getJson(url: string): Promise<unknown> {
    const res = await this.request(url, 'application/json');
    try {
      return (await res.json()) as unknown;
    } catch (e) {
      throw new EliResponseError(url, `niepoprawny JSON (${e instanceof Error ? e.message : String(e)})`);
    }
  }

  /** GET z ponawianiem przy 429/5xx i błędach sieci. Zwraca odpowiedź 2xx; inne statusy → EliHttpError. */
  private async request(url: string, accept: string): Promise<Response> {
    const headers: Record<string, string> = { Accept: accept };
    if (this.userAgent) headers['User-Agent'] = this.userAgent;

    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await this.fetchFn(url, { method: 'GET', headers });
      } catch (e) {
        if (attempt >= this.maxRetries) throw e;
        await this.sleep(this.backoffMs(attempt, null));
        continue;
      }

      if (res.ok) return res;

      // Zwolnij ciało odpowiedzi (Deno zgłasza wycieki niezużytych body).
      await res.body?.cancel().catch(() => undefined);

      if (isRetryableStatus(res.status) && attempt < this.maxRetries) {
        await this.sleep(this.backoffMs(attempt, parseRetryAfter(res.headers.get('Retry-After'), Date.now())));
        continue;
      }
      throw new EliHttpError(url, res.status, res.statusText);
    }
  }

  private backoffMs(attempt: number, retryAfterMs: number | null): number {
    if (retryAfterMs !== null) return Math.min(retryAfterMs, this.retryMaxDelayMs);
    const exp = this.retryBaseDelayMs * 2 ** attempt;
    const jitter = exp * 0.25 * Math.random();
    return Math.min(exp + jitter, this.retryMaxDelayMs);
  }
}
