// Klient API SAOS (System Analizy Orzeczeń Sądowych) – https://www.saos.org.pl/help/index.php/dokumentacja-api
// Bez klucza. Ponawianie przy 429/5xx i błędach sieci. Format odpowiedzi: data/samples/saos/, data/sources.md.
// Bez importów npm (działa w Deno i Node).

export const SAOS_BASE_URL = 'https://www.saos.org.pl/api'

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export interface SaosCourtCase {
  caseNumber: string
}

export interface SaosDivision {
  id?: number
  name?: string
  court?: { id?: number; name?: string; type?: string }
}

/** Wspólne pola elementu wyszukiwania i szczegółów orzeczenia. */
export interface SaosJudgmentBase {
  id: number
  courtType: string
  courtCases: SaosCourtCase[]
  judgmentType: string
  /** yyyy-mm-dd; bywa błędna (np. 2101-04-14) – filtruj daty z przyszłości. */
  judgmentDate: string
  /** W wyszukiwaniu: fragmenty z <em>…</em>; w szczegółach: pełny tekst (HTML). */
  textContent: string
  keywords?: string[]
  division?: SaosDivision
}

export interface SaosReferencedRegulation {
  journalTitle: string
  journalNo: number | null
  journalYear: number
  journalEntry: number
  /** Np. „Ustawa … (Dz. U. z 1974 r. Nr 24, poz. 141 - art. 22; art. 22 § 1(1))”; „(1)” = indeks górny. */
  text: string
}

export interface SaosJudgment extends SaosJudgmentBase {
  referencedRegulations: SaosReferencedRegulation[]
  source?: { judgmentUrl?: string; code?: string }
}

export interface SaosSearchResult {
  items: SaosJudgmentBase[]
  info: { totalResults: number }
}

export interface SaosSearchParams {
  /** ROK/POZ aktu, np. '1974/141' (format ROK/NR/POZ daje 400). */
  lawJournalEntryCode?: string
  /** Pełnotekstowo, np. '"art. 22"' (cudzysłów = fraza). */
  all?: string
  courtType?: 'COMMON' | 'SUPREME' | 'ADMINISTRATIVE' | 'CONSTITUTIONAL_TRIBUNAL' | 'NATIONAL_APPEAL_CHAMBER'
  pageSize?: number
  pageNumber?: number
  sortingField?: 'JUDGMENT_DATE' | 'DATABASE_ID' | 'REFERENCING_JUDGMENTS_COUNT'
  sortingDirection?: 'ASC' | 'DESC'
  /** yyyy-mm-dd. Bez górnej granicy SAOS zwraca też błędne daty z przyszłości (np. 3013-12-04). */
  judgmentDateTo?: string
  /** yyyy-mm-dd. */
  judgmentDateFrom?: string
}

export interface SaosClientOptions {
  baseUrl?: string
  fetch?: FetchLike
  maxRetries?: number
  retryBaseDelayMs?: number
  sleep?: (ms: number) => Promise<void>
}

export class SaosHttpError extends Error {
  readonly status: number
  readonly url: string
  constructor(status: number, url: string) {
    super(`SAOS ${status}: ${url}`)
    this.name = 'SaosHttpError'
    this.status = status
    this.url = url
  }
}

/** Publiczny adres orzeczenia w serwisie SAOS (do linku w aplikacji). */
export function saosJudgmentUrl(id: number): string {
  return `https://www.saos.org.pl/judgments/${id}`
}

export class SaosClient {
  private readonly baseUrl: string
  private readonly fetchFn: FetchLike
  private readonly maxRetries: number
  private readonly retryBaseDelayMs: number
  private readonly sleep: (ms: number) => Promise<void>

  constructor(options: SaosClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? SAOS_BASE_URL
    this.fetchFn = options.fetch ?? ((input, init) => fetch(input, init))
    this.maxRetries = options.maxRetries ?? 3
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? 1000
    this.sleep = options.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
  }

  async search(params: SaosSearchParams): Promise<SaosSearchResult> {
    const url = new URL(`${this.baseUrl}/search/judgments`)
    for (const [k, v] of Object.entries(params)) if (v !== undefined) url.searchParams.set(k, String(v))
    const body = (await this.getJson(url.toString())) as Partial<SaosSearchResult>
    if (!Array.isArray(body.items)) throw new Error(`SAOS: brak items w ${url}`)
    return { items: body.items, info: { totalResults: body.info?.totalResults ?? body.items.length } }
  }

  async getJudgment(id: number): Promise<SaosJudgment> {
    if (!Number.isInteger(id) || id <= 0) throw new RangeError(`Nieprawidłowe id orzeczenia: ${id}`)
    const url = `${this.baseUrl}/judgments/${id}`
    const body = (await this.getJson(url)) as { data?: SaosJudgment }
    if (!body.data || typeof body.data.id !== 'number') throw new Error(`SAOS: brak data w ${url}`)
    return { ...body.data, referencedRegulations: body.data.referencedRegulations ?? [] }
  }

  private async getJson(url: string): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
      let res: Response
      try {
        res = await this.fetchFn(url, { method: 'GET', headers: { Accept: 'application/json' } })
      } catch (e) {
        if (attempt >= this.maxRetries) throw e
        await this.sleep(this.retryBaseDelayMs * 2 ** attempt)
        continue
      }
      if (res.ok) return await res.json()
      const retriable = res.status === 429 || res.status >= 500
      if (!retriable || attempt >= this.maxRetries) throw new SaosHttpError(res.status, url)
      await this.sleep(this.retryBaseDelayMs * 2 ** attempt)
    }
  }
}
