// Repozytorium na Supabase (PostgREST). Tabele publiczne czyta rola anon/authenticated (RLS „public read”).

import type { SupabaseClient } from '@supabase/supabase-js';

import {
  BILL_DOCUMENT_TYPE,
  DEFAULT_PAGE_SIZE,
  WESZLO_EXCLUDED_TYPES,
  WESZLO_PUBLISHER,
  type ActListQuery,
  type BillListQuery,
  type Repository,
  type UpcomingQuery,
} from '../repository';
import {
  ACT_COLUMNS,
  PROCESS_COLUMNS,
  REFERENCE_COLUMNS,
  STAGE_COLUMNS,
  type Act,
  type ActReference,
  type Process,
  type ProcessStage,
  type Topic,
} from '../types';

/** Górny limit kandydatów do „wchodzą w życie w ciągu 30 dni” (na zapytanie). */
const UPCOMING_LIMIT = 300;

export class DataError extends Error {
  constructor(
    message: string,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'DataError';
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

const range = (q: { limit?: number; offset?: number } | undefined): [number, number] => {
  const offset = q?.offset ?? 0;
  return [offset, offset + (q?.limit ?? DEFAULT_PAGE_SIZE) - 1];
};

/** PostgREST: lista wartości dla operatora in – w cudzysłowach (typy aktów mają spacje i polskie znaki). */
const inList = (values: readonly string[]): string => `(${values.map((v) => `"${v.replace(/"/g, '\\"')}"`).join(',')})`;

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
}
