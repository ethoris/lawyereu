// SyncStore na Supabase (klient z kluczem service_role / secret – omija RLS).

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ActReferenceRow, ActRow, TopicKeywords } from '../eli/types.ts';
import type { ProcessRow, ProcessStageRow } from '../sejm/map.ts';
import type { RunResult, SyncJob, SyncStore } from './metadata.ts';

/** Błąd PostgREST → wyjątek z kontekstem (supabase-js zwraca błędy zamiast je rzucać). */
function check<T>(what: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

export class SupabaseSyncStore implements SyncStore {
  constructor(private readonly db: SupabaseClient) {}

  async getLastSuccess(job: SyncJob): Promise<Date | null> {
    const row = check(
      'sync_state',
      await this.db.from('sync_state').select('last_success_at').eq('job', job).maybeSingle(),
    );
    return row ? new Date(row.last_success_at as string) : null;
  }

  async setLastSuccess(job: SyncJob, at: Date): Promise<void> {
    check('sync_state', await this.db.from('sync_state').upsert({ job, last_success_at: at.toISOString() }));
  }

  async startRun(job: SyncJob, since: Date): Promise<number> {
    const row = check(
      'sync_runs',
      await this.db.from('sync_runs').insert({ job, since: since.toISOString() }).select('id').single(),
    );
    if (!row) throw new Error('sync_runs: insert nie zwrócił id');
    return row.id as number;
  }

  async finishRun(runId: number, result: RunResult): Promise<void> {
    check(
      'sync_runs',
      await this.db
        .from('sync_runs')
        .update({
          finished_at: new Date().toISOString(),
          status: result.status,
          stats: result.stats,
          // nie zapychamy logu tysiącem identycznych błędów
          errors: result.errors.slice(0, 200),
        })
        .eq('id', runId),
    );
  }

  async getTopicKeywords(): Promise<TopicKeywords[]> {
    return check('topics', await this.db.from('topics').select('slug, isap_keywords, title_patterns')) as TopicKeywords[];
  }

  async upsertAct(act: ActRow, refs: ActReferenceRow[]): Promise<void> {
    check(`sync_act ${act.eli}`, await this.db.rpc('sync_act', { a: act, refs }));
  }

  async setKeywordTopics(eli: string, topics: string[]): Promise<void> {
    // Tematy ustawione ręcznie mają pierwszeństwo – nie nadpisujemy ich.
    check(
      `topics ${eli}`,
      await this.db
        .from('acts')
        .update({ topics, topics_source: topics.length > 0 ? 'keywords' : null })
        .eq('eli', eli)
        .or('topics_source.is.null,topics_source.eq.keywords'),
    );
  }

  async setProcessTopics(term: number, number: string, topics: string[]): Promise<void> {
    check(
      `topics ${term}/${number}`,
      await this.db
        .from('processes')
        .update({ topics, topics_source: topics.length > 0 ? 'keywords' : null })
        .eq('term', term)
        .eq('number', number)
        .or('topics_source.is.null,topics_source.eq.keywords'),
    );
  }

  async upsertProcess(process: ProcessRow, stages: ProcessStageRow[] | null): Promise<void> {
    check(
      `sync_process ${process.term}/${process.number}`,
      await this.db.rpc('sync_process', { p: process, stages }),
    );
  }
}
