// CodeSyncStore na Supabase (klient z kluczem secret – omija RLS). Używany przez scripts/codes-sync.ts.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { SourceFileInput, SourceTextInput } from '../queue/process.ts'
import { SupabaseQueueStore } from '../queue/supabase-store.ts'
import type { AmendmentStore, CodeAmendmentRow, CurrentCodeVersion } from './amendment-sync.ts'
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

/** AmendmentStore na Supabase – tabela code_amendments i artykuły bieżącej wersji kodeksu. */
export class SupabaseAmendmentStore implements AmendmentStore {
  constructor(private readonly db: SupabaseClient) {}

  async currentVersion(codeEli: string): Promise<CurrentCodeVersion | null> {
    const version = check(
      'code_versions',
      await this.db.from('code_versions').select('id, tj_eli').eq('code_eli', codeEli).eq('is_current', true).maybeSingle(),
    )
    if (!version) return null
    const articles = new Map<string, string>()
    const page = 1000 // PostgREST oddaje najwyżej max_rows wierszy – stronicujemy
    for (let from = 0; ; from += page) {
      const rows = check(
        'code_units',
        await this.db
          .from('code_units')
          .select('path, text')
          .eq('code_version_id', version.id)
          .eq('unit_type', 'art')
          .is('variant', null)
          .order('id')
          .range(from, from + page - 1),
      ) as { path: string; text: string }[]
      for (const r of rows) articles.set(r.path.replace(/^art=/, ''), r.text)
      if (rows.length < page) break
    }
    return { tj_eli: version.tj_eli as string, articles }
  }

  async existing(codeEli: string): Promise<Map<string, { tj_eli: string; parser_version: string; status: string }>> {
    const rows = check(
      'code_amendments',
      await this.db.from('code_amendments').select('act_eli, tj_eli, parser_version, status').eq('code_eli', codeEli),
    ) as { act_eli: string; tj_eli: string; parser_version: string; status: string }[]
    return new Map(rows.map((r) => [r.act_eli, r]))
  }

  async upsert(row: CodeAmendmentRow): Promise<void> {
    check(
      `code_amendments ${row.code_eli} ${row.act_eli}`,
      await this.db.from('code_amendments').upsert({ ...row, fetched_at: new Date().toISOString() }, {
        onConflict: 'code_eli,act_eli',
      }),
    )
  }
}
