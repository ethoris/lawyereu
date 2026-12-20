// Repozytorium na Supabase (PostgREST). Tabele publiczne czyta rola anon/authenticated (RLS „public read”).

import type { SupabaseClient } from '@supabase/supabase-js';

import { reportError } from '../../lib/errorReporting';
import { userErrorMessage } from '../../lib/errors';
import { eliPdfUrl } from '../../lib/eli';
import { caseLawSearchParams, toLawTextResult } from '../../lib/law';
import { baseArticlePath } from '../../lib/provisions';

import {
  BILL_DOCUMENT_TYPE,
  DEFAULT_PAGE_SIZE,
  EU_CASES_PAGE_SIZE,
  WESZLO_EXCLUDED_TYPES,
  WESZLO_PUBLISHER,
  type ActListQuery,
  type BillListQuery,
  type NewEuActsQuery,
  type Page,
  type ProcessKey,
  type Repository,
  type UpcomingQuery,
} from '../repository';
import {
  ACT_COLUMNS,
  EXPLANATION_COLUMNS,
  NOTIFICATION_LOG_COLUMNS,
  PROCESS_COLUMNS,
  REFERENCE_COLUMNS,
  STAGE_COLUMNS,
  type Act,
  type ActReference,
  type ActText,
  type ActCodeAmendment,
  type CodeAmendment,
  type CodeArticle,
  type CodeExplanation,
  type CodeSearchHit,
  type CodeListItem,
  type CodeToc,
  type EuCasePage,
  type EuCaseQuery,
  type LawAct,
  type LawActListItem,
  type LawCaseLawPage,
  type LawCaseLawQuery,
  type LawSearchQuery,
  type LawText,
  type LawTextResult,
  type NotificationLogEntry,
  type WatchedLawInfo,
  type Process,
  type ProcessStage,
  type Topic,
  type WatchedItems,
} from '../types';

/** Górny limit kandydatów do „wchodzą w życie w ciągu 30 dni” (na zapytanie). */
const UPCOMING_LIMIT = 300;

export class DataError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(userErrorMessage(message));
    this.name = 'DataError';
    // Użytkownik widzi prosty komunikat; pierwotny błąd sieci zostaje w dzienniku.
    if (this.message !== message) console.warn('[data]', message);
    reportError(this, code);
  }
}

function unwrap<T>(result: { data: T | null; error: { message: string; code?: string } | null }): T {
  if (result.error) throw new DataError(result.error.message, result.error.code);
  if (result.data === null) throw new DataError('Brak danych w odpowiedzi');
  return result.data;
}

function unwrapMaybe<T>(result: { data: T | null; error: { message: string; code?: string } | null }): T | null {
  if (result.error) throw new DataError(result.error.message, result.error.code);
  return result.data;
}

/** Komunikat z odpowiedzi funkcji ({error: '…'}) albo null. */
function errorText(body: unknown): string | null {
  const e = (body as { error?: unknown } | null)?.error;
  return typeof e === 'string' && e ? e : null;
}

/** Treść JSON odpowiedzi funkcji przy błędzie HTTP (functions-js: error.context to Response); brak → null. */
async function functionErrorBody(error: unknown): Promise<unknown> {
  const ctx = (error as { context?: unknown } | null)?.context;
  if (!ctx || typeof (ctx as Response).json !== 'function') return null;
  try {
    return await (ctx as Response).clone().json();
  } catch {
    return null;
  }
}

const range = (q: { limit?: number; offset?: number } | undefined): [number, number] => {
  const offset = q?.offset ?? 0;
  return [offset, offset + (q?.limit ?? DEFAULT_PAGE_SIZE) - 1];
};

/** PostgREST: lista wartości dla operatora in – w cudzysłowach (typy aktów mają spacje i polskie znaki). */
const inList = (values: readonly string[]): string => `(${values.map((v) => `"${v.replace(/"/g, '\\"')}"`).join(',')})`;

/** Wartość w filtrze PostgREST `or=(…)` – w cudzysłowach (numery druków mogą mieć np. „-z”). */
const quoted = (v: string): string => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** Ile kluczy w jednym zapytaniu `in` / `or` (długość adresu URL). */
const BATCH = 80;

const chunks = <T>(items: readonly T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

export class SupabaseRepository implements Repository {
  readonly kind = 'supabase' as const;

  constructor(private readonly db: SupabaseClient) {}

  /** Wspólne filtry „Weszło”: DU, bez obwieszczeń (type null zostaje), opcjonalnie temat. */
  private actsQuery(topic: string | null | undefined) {
    let query = this.db
      .from('acts')
      .select(ACT_COLUMNS)
      .eq('publisher', WESZLO_PUBLISHER)
      .or(`type.is.null,type.not.in.${inList(WESZLO_EXCLUDED_TYPES)}`);
    if (topic) query = query.contains('topics', [topic]);
    return query;
  }

  async listTopics(): Promise<Topic[]> {
    return unwrap(
      await this.db.from('topics').select('slug,name,description,sort_order').order('sort_order', { ascending: true }),
    );
  }

  async listActs(q?: ActListQuery): Promise<Act[]> {
    let query = this.actsQuery(q?.topic);
    if (q?.anyTopics?.length) query = query.overlaps('topics', [...q.anyTopics]);
    if (q?.publishedSince) query = query.gte('promulgation_date', q.publishedSince);
    const [from, to] = range(q);
    const result = await query
      .order('promulgation_date', { ascending: false, nullsFirst: false })
      .order('position', { ascending: false })
      .range(from, to);
    return unwrap(result) as unknown as Act[];
  }

  async listUpcomingActs(q: UpcomingQuery): Promise<Act[]> {
    // Dwa proste zapytania zamiast złożonego `or` – czytelniej i bez ryzyka składni filtrów jsonb.
    const [byMainDate, withStages] = await Promise.all([
      this.actsQuery(q.topic)
        .gte('entry_into_force', q.from)
        .lte('entry_into_force', q.to)
        .order('entry_into_force', { ascending: true })
        .limit(UPCOMING_LIMIT),
      this.actsQuery(q.topic)
        .neq('staged_entry_dates', '[]')
        .gte('promulgation_date', q.stagedPublishedSince)
        .order('promulgation_date', { ascending: false })
        .limit(UPCOMING_LIMIT),
    ]);
    const merged = new Map<string, Act>();
    for (const act of [...(unwrap(byMainDate) as unknown as Act[]), ...(unwrap(withStages) as unknown as Act[])]) {
      merged.set(act.eli, act);
    }
    return [...merged.values()];
  }

  async getAct(eli: string): Promise<Act | null> {
    const result = await this.db.from('acts').select(ACT_COLUMNS).eq('eli', eli).maybeSingle();
    return unwrapMaybe(result) as unknown as Act | null;
  }

  async getActText(eli: string): Promise<ActText | null> {
    // RPC act_text zwraca jedną wartość jsonb albo null (tekstu jeszcze nie pobrano).
    return unwrapMaybe(await this.db.rpc('act_text', { p_eli: eli })) as unknown as ActText | null;
  }

  async listActReferences(eli: string): Promise<ActReference[]> {
    const result = await this.db
      .from('act_references')
      .select(REFERENCE_COLUMNS)
      .eq('from_eli', eli)
      .order('ref_type', { ascending: true })
      .order('to_eli', { ascending: true });
    return unwrap(result) as unknown as ActReference[];
  }

  async listProcessesForAct(eli: string): Promise<Process[]> {
    const result = await this.db
      .from('processes')
      .select(PROCESS_COLUMNS)
      .eq('eli', eli)
      .order('change_date', { ascending: false, nullsFirst: false });
    return unwrap(result) as unknown as Process[];
  }

  async listBills(q?: BillListQuery): Promise<Process[]> {
    let query = this.db.from('processes').select(PROCESS_COLUMNS).eq('document_type_enum', BILL_DOCUMENT_TYPE);
    if (q?.topic) query = query.contains('topics', [q.topic]);
    if (q?.anyTopics?.length) query = query.overlaps('topics', [...q.anyTopics]);
    if (q?.changedSince) query = query.gte('change_date', q.changedSince);
    const [from, to] = range(q);
    const result = await query
      .order('change_date', { ascending: false, nullsFirst: false })
      .order('number', { ascending: false })
      .range(from, to);
    return unwrap(result) as unknown as Process[];
  }

  async getProcess(term: number, number: string): Promise<Process | null> {
    const result = await this.db
      .from('processes')
      .select(PROCESS_COLUMNS)
      .eq('term', term)
      .eq('number', number)
      .maybeSingle();
    return unwrapMaybe(result) as unknown as Process | null;
  }

  async listProcessStages(term: number, number: string): Promise<ProcessStage[]> {
    const result = await this.db
      .from('process_stages')
      .select(STAGE_COLUMNS)
      .eq('term', term)
      .eq('number', number)
      .order('ordinal', { ascending: true });
    return unwrap(result) as unknown as ProcessStage[];
  }

  async getActsByElis(elis: readonly string[]): Promise<Act[]> {
    const unique = [...new Set(elis)];
    const results = await Promise.all(
      chunks(unique, BATCH).map(async (batch) => unwrap(await this.db.from('acts').select(ACT_COLUMNS).in('eli', batch))),
    );
    return results.flat() as unknown as Act[];
  }

  async getProcessesByKeys(keys: readonly ProcessKey[]): Promise<Process[]> {
    const unique = [...new Map(keys.map((k) => [`${k.term}/${k.number}`, k])).values()];
    const results = await Promise.all(
      chunks(unique, BATCH).map(async (batch) =>
        unwrap(
          await this.db
            .from('processes')
            .select(PROCESS_COLUMNS)
            .or(batch.map((k) => `and(term.eq.${Math.trunc(k.term)},number.eq.${quoted(k.number)})`).join(',')),
        ),
      ),
    );
    return results.flat() as unknown as Process[];
  }

  // --- Kodeksy (RPC z migracji 20261218140000_codes_app_rpc.sql) ---

  async listCodes(): Promise<CodeListItem[]> {
    return unwrap(await this.db.rpc('list_codes')) as unknown as CodeListItem[];
  }

  async getCodeToc(codeEli: string): Promise<CodeToc | null> {
    return unwrapMaybe(await this.db.rpc('code_toc', { p_code_eli: codeEli })) as unknown as CodeToc | null;
  }

  async getCodeArticle(codeEli: string, articlePath: string): Promise<CodeArticle | null> {
    const result = await this.db.rpc('code_article', { p_code_eli: codeEli, p_article_path: baseArticlePath(articlePath) });
    return unwrapMaybe(result) as unknown as CodeArticle | null;
  }

  async searchCode(codeEli: string, query: string, limit = 50): Promise<CodeSearchHit[]> {
    const result = await this.db.rpc('search_code', { p_code_eli: codeEli, p_query: query, p_limit: limit });
    return unwrap(result) as unknown as CodeSearchHit[];
  }

  async listArticleExplanations(codeEli: string, articlePath: string): Promise<CodeExplanation[]> {
    const base = baseArticlePath(articlePath);
    const result = await this.db
      .from('explanations')
      .select(EXPLANATION_COLUMNS)
      .eq('code_eli', codeEli)
      .in('kind', ['official', 'case_law'])
      .or(`path.eq.${quoted(base)},path.like.${quoted(`${base}/*`)}`)
      .order('generated_at', { ascending: false })
      .limit(50);
    return unwrap(result) as unknown as CodeExplanation[];
  }

  async listCodeAmendments(codeEli: string): Promise<CodeAmendment[]> {
    // RPC z migracji 20261218150000_code_amendments.sql (posortowane po entry_into_force).
    const result = await this.db.rpc('code_amendments', { p_code_eli: codeEli });
    return (unwrapMaybe(result) as unknown as CodeAmendment[] | null) ?? [];
  }

  async listAmendmentsByAct(actEli: string): Promise<ActCodeAmendment[]> {
    const result = await this.db
      .from('code_amendments')
      .select('code_eli,act_eli,act_title,act_date,announcement_date,entry_into_force,articles,status,source_url,fetched_at')
      .eq('act_eli', actEli)
      .order('code_eli');
    return unwrap(result) as unknown as ActCodeAmendment[];
  }

  // --- Prawo (migracja 20261219100000_law_catalog.sql, funkcje law-text i law-case-law) ---

  async searchLaw(q: LawSearchQuery): Promise<LawActListItem[]> {
    const result = await this.db.rpc('search_law', {
      p_query: q.query?.trim() || null,
      p_types: q.types?.length ? [...q.types] : null,
      p_kinds: q.kinds?.length ? [...q.kinds] : ['base'],
      p_topic: q.topic ?? null,
      p_limit: q.limit ?? DEFAULT_PAGE_SIZE,
      p_offset: q.offset ?? 0,
    });
    return (unwrapMaybe(result) as unknown as LawActListItem[] | null) ?? [];
  }

  async getLawAct(eli: string): Promise<LawAct | null> {
    return unwrapMaybe(await this.db.rpc('law_act', { p_eli: eli })) as unknown as LawAct | null;
  }

  async getLawText(eli: string): Promise<LawTextResult> {
    // Najpierw baza (tanie); brak tekstu → funkcja law-text pobiera go (HTML / mały PDF) albo odkłada duży PDF.
    const stored = unwrapMaybe(await this.db.rpc('law_text', { p_eli: eli })) as unknown as LawText | null;
    if (stored) return { status: 'ready', text: { ...stored, footnotes: stored.footnotes ?? [] } };
    const { data, error } = await this.db.functions.invoke('law-text', { body: { eli } });
    if (error) {
      // 404 {status:'unavailable', …} – aktu nie ma w katalogu; to też odpowiedź do pokazania, nie awaria.
      const body = await functionErrorBody(error);
      const fromError = toLawTextResult(body, eliPdfUrl(eli));
      if (fromError) return fromError;
      throw new DataError(`Nie udało się pobrać tekstu aktu: ${errorText(body) ?? error.message}`);
    }
    const result = toLawTextResult(data, eliPdfUrl(eli));
    if (!result) throw new DataError('Nieoczekiwana odpowiedź serwera (law-text).');
    return result;
  }

  async listLawCaseLaw(eli: string, query?: LawCaseLawQuery): Promise<LawCaseLawPage> {
    // functions-js buduje adres jako new URL(`${url}/${nazwa}`) – parametry GET można dopisać do nazwy funkcji.
    const { data, error } = await this.db.functions.invoke(`law-case-law?${caseLawSearchParams(eli, query)}`, {
      method: 'GET',
    });
    if (error) throw new DataError(errorText(await functionErrorBody(error)) ?? `SAOS: ${error.message}`);
    const page = data as LawCaseLawPage | null;
    if (!page || !Array.isArray(page.items)) throw new DataError('Nieoczekiwana odpowiedź serwera (law-case-law).');
    return page;
  }

  async listEuCases(eli: string, query: EuCaseQuery = {}): Promise<EuCasePage> {
    const result = await this.db.rpc('eu_case_law', {
      p_eli: eli,
      p_query: query.q?.trim() || null,
      p_limit: query.limit ?? EU_CASES_PAGE_SIZE,
      p_offset: query.offset ?? 0,
    });
    return (unwrapMaybe(result) as unknown as EuCasePage | null) ?? { total: 0, items: [] };
  }

  async listNewEuActs({ topics, since, limit }: NewEuActsQuery): Promise<LawActListItem[]> {
    if (topics.length === 0) return [];
    const rows = unwrap(
      await this.db
        .from('law_acts')
        .select(
          'eli,title,subject,type,status,kind,display_address,promulgation_date,announcement_date,entry_into_force,tj_eli,code_slug',
        )
        .eq('publisher', 'EU')
        .overlaps('topics', [...topics])
        .gte('announcement_date', since)
        .order('announcement_date', { ascending: false })
        .order('eli', { ascending: false })
        .limit(limit),
    );
    // Stan tekstu nie jest potrzebny na liście – ekran aktu sam go sprawdza.
    return (rows as unknown as Omit<LawActListItem, 'has_text'>[]).map((r) => ({ ...r, has_text: false }));
  }

  async getLawTitles(elis: readonly string[]): Promise<(WatchedLawInfo & { eli: string })[]> {
    const results = await Promise.all(
      chunks([...new Set(elis)], BATCH).map(async (batch) =>
        unwrap(await this.db.from('law_acts').select('eli,title,subject,type,display_address').in('eli', batch)),
      ),
    );
    return results.flat() as unknown as (WatchedLawInfo & { eli: string })[];
  }

  // --- Dane użytkownika. Tabele nie mają domyślnego user_id = auth.uid(), więc podajemy go jawnie
  //     (RLS „own rows” i tak odrzuci cudzy identyfikator). ---

  private async userId(): Promise<string> {
    const { data, error } = await this.db.auth.getSession();
    if (error) throw new DataError(error.message);
    const id = data.session?.user.id;
    if (!id) throw new DataError('Brak sesji – ustawienia są niedostępne bez połączenia z serwerem.', 'no-session');
    return id;
  }

  async listMyTopics(): Promise<string[]> {
    const rows = unwrap(await this.db.from('user_topics').select('topic_slug').order('created_at', { ascending: true }));
    return rows.map((r: { topic_slug: string }) => r.topic_slug);
  }

  async setTopicFollowed(slug: string, followed: boolean): Promise<void> {
    const user_id = await this.userId();
    const result = followed
      ? await this.db
          .from('user_topics')
          .upsert({ user_id, topic_slug: slug }, { onConflict: 'user_id,topic_slug', ignoreDuplicates: true })
      : await this.db.from('user_topics').delete().eq('user_id', user_id).eq('topic_slug', slug);
    if (result.error) throw new DataError(result.error.message, result.error.code);
  }

  async listWatched(): Promise<WatchedItems> {
    const [acts, processes] = await Promise.all([
      this.db.from('user_watched_acts').select('eli,created_at').order('created_at', { ascending: false }),
      // user_watched_processes ma klucz obcy do processes – jedno zapytanie z osadzeniem.
      this.db
        .from('user_watched_processes')
        .select(`term,number,created_at,process:processes(${PROCESS_COLUMNS})`)
        .order('created_at', { ascending: false }),
    ]);
    const actRows = unwrap(acts) as { eli: string; created_at: string }[];
    const processRows = unwrap(processes) as unknown as {
      term: number;
      number: string;
      created_at: string;
      process: Process | null;
    }[];
    // user_watched_acts nie ma klucza obcego (można obserwować akt, którego jeszcze nie pobraliśmy).
    const found = new Map((await this.getActsByElis(actRows.map((r) => r.eli))).map((a) => [a.eli, a]));
    // Akty spoza „Weszło” (np. obserwowana ustawa z zakładki „Prawo”) – tytuł z katalogu law_acts.
    const missing = actRows.map((r) => r.eli).filter((eli) => !found.has(eli));
    const law = new Map<string, WatchedLawInfo>();
    for (const { eli, ...info } of await this.getLawTitles(missing)) law.set(eli, info);
    return {
      acts: actRows.map((r) => ({ ...r, act: found.get(r.eli) ?? null, law: law.get(r.eli) ?? null })),
      processes: processRows.map((r) => ({ ...r, process: r.process ?? null })),
    };
  }

  async setActWatched(eli: string, watched: boolean): Promise<void> {
    const user_id = await this.userId();
    const result = watched
      ? await this.db.from('user_watched_acts').upsert({ user_id, eli }, { onConflict: 'user_id,eli', ignoreDuplicates: true })
      : await this.db.from('user_watched_acts').delete().eq('user_id', user_id).eq('eli', eli);
    if (result.error) throw new DataError(result.error.message, result.error.code);
  }

  async setProcessWatched(term: number, number: string, watched: boolean): Promise<void> {
    const user_id = await this.userId();
    const result = watched
      ? await this.db
          .from('user_watched_processes')
          .upsert({ user_id, term, number }, { onConflict: 'user_id,term,number', ignoreDuplicates: true })
      : await this.db.from('user_watched_processes').delete().eq('user_id', user_id).eq('term', term).eq('number', number);
    if (result.error) throw new DataError(result.error.message, result.error.code);
  }

  async registerPushToken(token: string, platform: 'android' | 'ios'): Promise<void> {
    const { error } = await this.db.rpc('register_push_token', { p_token: token, p_platform: platform });
    if (error) throw new DataError(error.message, error.code);
  }

  async unregisterPushToken(token: string | null): Promise<void> {
    const user_id = await this.userId();
    let query = this.db.from('push_tokens').delete().eq('user_id', user_id);
    if (token) query = query.eq('token', token);
    const { error } = await query;
    if (error) throw new DataError(error.message, error.code);
  }

  async listNotificationLog(q?: Partial<Page>): Promise<NotificationLogEntry[]> {
    const [from, to] = range(q);
    const result = await this.db
      .from('notification_log')
      .select(NOTIFICATION_LOG_COLUMNS)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to);
    return unwrap(result) as unknown as NotificationLogEntry[];
  }

  async deleteMyData(): Promise<void> {
    const { error } = await this.db.rpc('delete_my_data');
    if (error) throw new DataError(error.message, error.code);
  }
}
