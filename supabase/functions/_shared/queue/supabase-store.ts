// QueueStore na Supabase (klient z kluczem secret – omija RLS).

import type { SupabaseClient } from '@supabase/supabase-js';
import type { TopicForPrompt } from '../ai/summarize.ts';
import type {
  QueuedAct,
  QueuedProcess,
  QueueStore,
  SourceFileInput,
  SourceTextInput,
  SummaryUpdate,
} from './process.ts';

export const ACT_FILES_BUCKET = 'act-files';

function check<T>(what: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

/** Ścieżka w Storage: niezmienna dla danej treści (sha256), czytelna po ELI. */
export function storagePath(file: Pick<SourceFileInput, 'eli' | 'text_type' | 'sha256' | 'file_name'>): string {
  const ext = file.file_name.includes('.') ? file.file_name.slice(file.file_name.lastIndexOf('.')) : '';
  return `${file.eli}/${file.text_type}/${file.sha256}${ext.toLowerCase()}`;
}

export class SupabaseQueueStore implements QueueStore {
  constructor(private readonly db: SupabaseClient) {}

  async getTopicsForPrompt(): Promise<TopicForPrompt[]> {
    return check(
      'topics',
      await this.db.from('topics').select('slug, name, description').order('sort_order'),
    ) as TopicForPrompt[];
  }

  async claimNextAct(): Promise<QueuedAct | null> {
    const rows = check('claim_next_act_text', await this.db.rpc('claim_next_act_text')) as QueuedAct[] | null;
    return rows?.[0] ?? null;
  }

  async claimNextProcess(): Promise<QueuedProcess | null> {
    const rows = check('claim_next_process_summary', await this.db.rpc('claim_next_process_summary')) as
      | QueuedProcess[]
      | null;
    return rows?.[0] ?? null;
  }

  private async findFileId(sha256: string): Promise<number | null> {
    const row = check(
      'source_files',
      await this.db.from('source_files').select('id').eq('sha256', sha256).maybeSingle(),
    );
    return row ? (row.id as number) : null;
  }

  async saveSourceFile(file: SourceFileInput): Promise<number> {
    const existing = await this.findFileId(file.sha256);
    if (existing !== null) return existing;

    const path = storagePath(file);
    const upload = await this.db.storage
      .from(ACT_FILES_BUCKET)
      .upload(path, file.bytes, { contentType: file.content_type, upsert: true });
    if (upload.error) throw new Error(`storage ${path}: ${upload.error.message}`);

    const { bytes: _bytes, ...row } = file;
    const inserted = await this.db
      .from('source_files')
      .insert({ ...row, storage_path: path })
      .select('id')
      .single();
    if (inserted.error) {
      // równoległe wywołanie zdążyło wstawić ten sam plik
      const raced = await this.findFileId(file.sha256);
      if (raced !== null) return raced;
      throw new Error(`source_files: ${inserted.error.message}`);
    }
    return inserted.data.id as number;
  }

  async findCleanText(sourceFileId: number, extractor: string, cleanerVersion: string): Promise<string | null> {
    const row = check(
      'source_texts',
      await this.db
        .from('source_texts')
        .select('clean_text')
        .eq('source_file_id', sourceFileId)
        .eq('extractor', extractor)
        .eq('cleaner_version', cleanerVersion)
        .maybeSingle(),
    );
    return row ? (row.clean_text as string) : null;
  }

  async saveSourceText(text: SourceTextInput): Promise<void> {
    check(
      'source_texts',
      await this.db
        .from('source_texts')
        .upsert(text, { onConflict: 'source_file_id,extractor,cleaner_version', ignoreDuplicates: true }),
    );
  }

  async completeAct(eli: string, update: SummaryUpdate): Promise<void> {
    check(
      `acts ${eli}`,
      await this.db.from('acts').update({ ...update, text_status: 'done', text_error: null }).eq('eli', eli),
    );
  }

  async completeProcess(term: number, number: string, update: SummaryUpdate): Promise<void> {
    check(
      `processes ${term}/${number}`,
      await this.db
        .from('processes')
        .update({ ...update, summary_status: 'done', summary_error: null })
        .eq('term', term)
        .eq('number', number),
    );
  }

  async setActStatus(eli: string, status: 'failed' | 'deferred' | 'skipped', error: string): Promise<void> {
    check(
      `acts ${eli}`,
      await this.db.from('acts').update({ text_status: status, text_error: error.slice(0, 2000) }).eq('eli', eli),
    );
  }

  async countSummariesSince(since: Date): Promise<number> {
    const count = async (table: 'acts' | 'processes') => {
      const res = await this.db
        .from(table)
        .select('*', { count: 'exact', head: true })
        .gte('summary_generated_at', since.toISOString());
      if (res.error) throw new Error(`${table} count: ${res.error.message}`);
      return res.count ?? 0;
    };
    const [acts, processes] = await Promise.all([count('acts'), count('processes')]);
    return acts + processes;
  }

  async setProcessStatus(term: number, number: string, status: 'failed' | 'skipped', error: string): Promise<void> {
    check(
      `processes ${term}/${number}`,
      await this.db
        .from('processes')
        .update({ summary_status: status, summary_error: error.slice(0, 2000) })
        .eq('term', term)
        .eq('number', number),
    );
  }
}
