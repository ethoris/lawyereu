// Dostęp do tabel katalogu „Prawo” (law_acts, law_texts, law_case_law_cache) – klient z kluczem secret
// (omija RLS). Używane przez Edge Functions law-text / law-case-law i skrypty law:catalog / law:texts.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { TopicKeywords } from '../eli/types.ts';
import type { CaseLawCache, CaseLawResponse } from './case-law.ts';
import type { LawActRow } from './catalog.ts';
import type {
  ExistingTextState,
  LawActForText,
  LawTextRow,
  LawTextStore,
  TextCandidateAct,
} from './text-source.ts';

function check<T>(what: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

const ACT_FOR_TEXT_COLUMNS = 'eli,tj_eli,tj_has_html,has_html,amending_count';
const TEXT_COLUMNS =
  'eli,status,source_eli,source_kind,format,file_name,source_url,size_bytes,cleaner_version,clean_text,footnotes,error,requested_at,fetched_at';

/** PostgREST oddaje najwyżej max_rows (1000) wierszy – czytamy stronami. */
async function selectAll<T>(
  what: string,
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
  pageSize = 1000,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const rows = check(what, await page(from, from + pageSize - 1)) ?? [];
    out.push(...rows);
    if (rows.length < pageSize) return out;
  }
}

export class SupabaseLawTextStore implements LawTextStore {
  constructor(private readonly db: SupabaseClient) {}

  async getAct(eli: string): Promise<LawActForText | null> {
    const row = check('law_acts', await this.db.from('law_acts').select(ACT_FOR_TEXT_COLUMNS).eq('eli', eli).maybeSingle());
    return (row as LawActForText | null) ?? null;
  }

  async getText(eli: string): Promise<LawTextRow | null> {
    const row = check('law_texts', await this.db.from('law_texts').select(TEXT_COLUMNS).eq('eli', eli).maybeSingle());
    return (row as LawTextRow | null) ?? null;
  }

  async saveText(row: LawTextRow): Promise<void> {
    check('law_texts upsert', await this.db.from('law_texts').upsert(row, { onConflict: 'eli' }));
  }

  /** Akty do skryptu law:texts (filtr typów i rodzajów; null = wszystkie). */
  async listCandidateActs(
    types: readonly string[] | null,
    kinds: readonly string[] | null,
    topic: string | null = null,
  ): Promise<TextCandidateAct[]> {
    return await selectAll<TextCandidateAct>('law_acts', (from, to) => {
      let q = this.db.from('law_acts').select(`${ACT_FOR_TEXT_COLUMNS},type,kind,code_slug`).order('eli');
      if (types?.length) q = q.in('type', [...types]);
      if (kinds?.length) q = q.in('kind', [...kinds]);
      if (topic) q = q.contains('topics', [topic]);
      return q.range(from, to) as unknown as PromiseLike<{ data: TextCandidateAct[] | null; error: { message: string } | null }>;
    });
  }

  async listTextStates(): Promise<ExistingTextState[]> {
    return await selectAll<ExistingTextState>('law_texts', (from, to) =>
      this.db.from('law_texts').select('eli,status,source_eli').order('eli').range(from, to) as unknown as PromiseLike<{
        data: ExistingTextState[] | null;
        error: { message: string } | null;
      }>,
    );
  }
}

export class SupabaseCaseLawCache implements CaseLawCache {
  constructor(private readonly db: SupabaseClient) {}

  async get(key: string): Promise<{ payload: CaseLawResponse; fetched_at: string } | null> {
    const row = check(
      'law_case_law_cache',
      await this.db.from('law_case_law_cache').select('payload,fetched_at').eq('key', key).maybeSingle(),
    );
    return (row as { payload: CaseLawResponse; fetched_at: string } | null) ?? null;
  }

  async set(key: string, payload: CaseLawResponse): Promise<void> {
    check(
      'law_case_law_cache upsert',
      await this.db
        .from('law_case_law_cache')
        .upsert({ key, payload, fetched_at: payload.fetched_at }, { onConflict: 'key' }),
    );
  }

  async getActForCaseLaw(
    eli: string,
  ): Promise<{ saos_code: string | null; subject: string | null; display_address: string | null } | null> {
    const row = check(
      'law_acts',
      await this.db.from('law_acts').select('saos_code,subject,display_address').eq('eli', eli).maybeSingle(),
    );
    return (row as { saos_code: string | null; subject: string | null; display_address: string | null } | null) ?? null;
  }
}

export class SupabaseLawCatalogStore {
  constructor(private readonly db: SupabaseClient) {}

  async getTopics(): Promise<TopicKeywords[]> {
    const rows = check('topics', await this.db.from('topics').select('slug,isap_keywords,title_patterns').order('sort_order'));
    return (rows ?? []) as TopicKeywords[];
  }

  /** ELI aktów jednego wydawcy – Dziennik Ustaw ('DU') i prawo UE ('EU') mają osobne listy i osobne usuwanie. */
  async listElis(publisher: 'DU' | 'EU'): Promise<string[]> {
    const rows = await selectAll<{ eli: string }>('law_acts', (from, to) =>
      this.db.from('law_acts').select('eli').eq('publisher', publisher).order('eli').range(from, to) as unknown as PromiseLike<{
        data: { eli: string }[] | null;
        error: { message: string } | null;
      }>,
    );
    return rows.map((r) => r.eli);
  }

  async upsertActs(rows: readonly LawActRow[], chunkSize = 500): Promise<void> {
    for (let i = 0; i < rows.length; i += chunkSize) {
      check('law_acts upsert', await this.db.from('law_acts').upsert(rows.slice(i, i + chunkSize), { onConflict: 'eli' }));
    }
  }

  async deleteActs(elis: readonly string[], chunkSize = 200): Promise<void> {
    for (let i = 0; i < elis.length; i += chunkSize) {
      check('law_acts delete', await this.db.from('law_acts').delete().in('eli', elis.slice(i, i + chunkSize)));
    }
  }
}
