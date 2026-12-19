// Zapis katalogu prawa UE (law_acts z publisher 'EU', eu_cases) – klient z kluczem secret; skrypt eu:catalog.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { EuCaseRow } from './cases.ts';
import type { EuEventRow, EuStateBefore } from './events.ts';

function check<T>(what: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

export class SupabaseEuStore {
  constructor(private readonly db: SupabaseClient) {}

  /** PostgREST oddaje najwyżej 1000 wierszy – czytamy stronami po kluczu. */
  private async readAll(table: string, columns: string, key: string, eu: boolean): Promise<Record<string, string | null>[]> {
    const out: Record<string, string | null>[] = [];
    for (let after = ''; ; ) {
      let q = this.db.from(table).select(columns).gt(key, after).order(key).limit(1000);
      if (eu) q = q.eq('publisher', 'EU');
      const rows = (check(table, await q) ?? []) as unknown as Record<string, string | null>[];
      out.push(...rows);
      if (rows.length < 1000) return out;
      after = rows.at(-1)![key]!;
    }
  }

  async stateBefore(): Promise<EuStateBefore> {
    const [acts, cases] = await Promise.all([
      this.readAll('law_acts', 'eli,tj_eli', 'eli', true),
      this.readAll('eu_cases', 'celex', 'celex', false),
    ]);
    return { acts: new Map(acts.map((a) => [a.eli!, a.tj_eli ?? null])), cases: new Set(cases.map((c) => c.celex!)) };
  }

  async watchedElis(): Promise<Set<string>> {
    const rows = check('user_watched_acts', await this.db.from('user_watched_acts').select('eli').like('eli', 'EU/%').limit(10_000));
    return new Set((rows as { eli: string }[]).map((r) => r.eli));
  }

  async upsertCases(rows: readonly EuCaseRow[], chunk = 500): Promise<void> {
    for (let i = 0; i < rows.length; i += chunk) {
      check('eu_cases upsert', await this.db.from('eu_cases').upsert(rows.slice(i, i + chunk), { onConflict: 'celex' }));
    }
  }

  async deleteCases(celexes: readonly string[], chunk = 200): Promise<void> {
    for (let i = 0; i < celexes.length; i += chunk) {
      check('eu_cases delete', await this.db.from('eu_cases').delete().in('celex', celexes.slice(i, i + chunk)));
    }
  }

  async insertEvents(rows: readonly EuEventRow[], chunk = 500): Promise<void> {
    for (let i = 0; i < rows.length; i += chunk) {
      check(
        'notification_events',
        await this.db
          .from('notification_events')
          .upsert(rows.slice(i, i + chunk), { onConflict: 'event_key', ignoreDuplicates: true }),
      );
    }
  }
}
