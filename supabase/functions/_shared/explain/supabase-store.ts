// ExplainStore na Supabase. Klient admin (secret) – explain_usage i RPC limitu są tylko dla backendu;
// tożsamość użytkownika pochodzi ze zweryfikowanego JWT (withSupabase auth: 'user').

import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  ExplainStore,
  NewExplanationRow,
  ProvisionContext,
  StoredExplanation,
  StoredUnit,
} from './service.ts'

const UNIQUE_VIOLATION = '23505'
const MAX_DEPTH = 12

function check<T>(what: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`)
  return res.data
}

export class SupabaseExplainStore implements ExplainStore {
  private readonly db: SupabaseClient

  constructor(db: SupabaseClient) {
    this.db = db
  }

  async getProvision(codeEli: string, path: string): Promise<ProvisionContext | null> {
    const version = check(
      'code_versions',
      await this.db
        .from('code_versions')
        .select('id, tj_eli, valid_from')
        .eq('code_eli', codeEli)
        .eq('is_current', true)
        .maybeSingle(),
    ) as { id: number; tj_eli: string; valid_from: string | null } | null
    if (!version) return null

    const unit = check(
      'code_units',
      await this.db
        .from('code_units')
        .select('id, parent_id, unit_type, label, path, text, is_repealed, variant, content_hash')
        .eq('code_version_id', version.id)
        .eq('path', path)
        .maybeSingle(),
    ) as (StoredUnit & { parent_id: number | null }) | null
    if (!unit) return null

    const ancestors: ProvisionContext['ancestors'] = []
    let parentId = unit.parent_id
    for (let depth = 0; parentId !== null && depth < MAX_DEPTH; depth++) {
      const p = check(
        'code_units',
        await this.db.from('code_units').select('parent_id, unit_type, label, path, text').eq('id', parentId).single(),
      ) as { parent_id: number | null; unit_type: string; label: string; path: string; text: string }
      ancestors.push({ unit_type: p.unit_type, label: p.label, path: p.path, text: p.text })
      parentId = p.parent_id
    }
    const { parent_id: _p, ...rest } = unit
    return { unit: rest, version: { tj_eli: version.tj_eli, valid_from: version.valid_from }, ancestors }
  }

  async findExplanation(
    codeEli: string,
    path: string,
    contentHash: string,
    promptVersion: string,
  ): Promise<StoredExplanation | null> {
    const row = check(
      'explanations',
      await this.db
        .from('explanations')
        .select('content, details, model, generated_at')
        .eq('code_eli', codeEli)
        .eq('path', path)
        .eq('content_hash', contentHash)
        .eq('kind', 'ai')
        .eq('prompt_version', promptVersion)
        .maybeSingle(),
    )
    return (row as StoredExplanation | null) ?? null
  }

  async consumeQuota(userId: string, userLimit: number, globalLimit: number): Promise<boolean> {
    const ok = check(
      'consume_explain_quota',
      await this.db.rpc('consume_explain_quota', { p_user: userId, p_user_limit: userLimit, p_global_limit: globalLimit }),
    )
    return ok === true
  }

  async refundQuota(userId: string): Promise<void> {
    check('refund_explain_quota', await this.db.rpc('refund_explain_quota', { p_user: userId }))
  }

  async saveExplanation(row: NewExplanationRow): Promise<StoredExplanation> {
    const res = await this.db.from('explanations').insert(row).select('content, details, model, generated_at').single()
    if (res.error) {
      if ((res.error as { code?: string }).code === UNIQUE_VIOLATION) {
        const existing = await this.findExplanation(row.code_eli, row.path, row.content_hash, row.prompt_version)
        if (existing) return existing
      }
      throw new Error(`explanations: ${res.error.message}`)
    }
    return res.data as StoredExplanation
  }
}
