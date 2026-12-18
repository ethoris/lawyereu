// CodeSyncStore na Supabase (klient z kluczem secret – omija RLS). Używany przez scripts/codes-sync.ts.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { SourceFileInput, SourceTextInput } from '../queue/process.ts'
import { SupabaseQueueStore } from '../queue/supabase-store.ts'
import type { CodeSyncStore, CodeUnitRow, CodeVersionInput, StoredSourceText } from './sync.ts'

function check<T>(what: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`)
  return res.data
}

export class SupabaseCodeStore implements CodeSyncStore {
  private readonly db: SupabaseClient
  private readonly files: SupabaseQueueStore

  constructor(db: SupabaseClient) {
    this.db = db
    this.files = new SupabaseQueueStore(db)
  }

  saveSourceFile(file: SourceFileInput): Promise<number> {
    return this.files.saveSourceFile(file)
  }

  async findSourceText(sourceFileId: number, extractor: string, cleanerVersion: string): Promise<StoredSourceText | null> {
    const row = check(
      'source_texts',
      await this.db
        .from('source_texts')
        .select('id, clean_text, page_offsets, footnotes')
        .eq('source_file_id', sourceFileId)
        .eq('extractor', extractor)
        .eq('cleaner_version', cleanerVersion)
        .maybeSingle(),
    )
    return (row as StoredSourceText | null) ?? null
  }

  async saveSourceText(text: SourceTextInput): Promise<number> {
    const row = check(
      'source_texts',
      await this.db
        .from('source_texts')
        .upsert(text, { onConflict: 'source_file_id,extractor,cleaner_version' })
        .select('id')
        .single(),
    )
    return (row as { id: number }).id
  }

  async findCodeVersion(sourceTextId: number, parserVersion: string): Promise<{ id: number; is_current: boolean } | null> {
    const row = check(
      'code_versions',
      await this.db
        .from('code_versions')
        .select('id, is_current')
        .eq('source_text_id', sourceTextId)
        .eq('parser_version', parserVersion)
        .maybeSingle(),
    )
    return (row as { id: number; is_current: boolean } | null) ?? null
  }

  async saveCodeVersion(version: CodeVersionInput, units: CodeUnitRow[]): Promise<number> {
    const id = check('save_code_version', await this.db.rpc('save_code_version', { v: version, units }))
    return Number(id)
  }
}
