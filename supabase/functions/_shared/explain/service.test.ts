import { describe, expect, it } from 'vitest'
import { AI_LABEL, type ExplainInput, ExplanationRefusedError, type GeneratedExplanation } from './explain.ts'
import {
  buildExplainInput,
  displayAddress,
  type ExplainDeps,
  ExplainError,
  explainProvision,
  type ExplainStore,
  isapAddressFromEli,
  type NewExplanationRow,
  parseExplainRequest,
  type ProvisionContext,
  type StoredExplanation,
} from './service.ts'

const USER = '00000000-0000-0000-0000-0000000000aa'

const art22: ProvisionContext = {
  unit: {
    id: 10,
    unit_type: 'par',
    label: '§ 1',
    path: 'art=22/par=1',
    text: '§ 1. Przez nawiązanie stosunku pracy pracownik zobowiązuje się…',
    is_repealed: false,
    variant: null,
    content_hash: 'hash-22-1',
  },
  version: { tj_eli: 'DU/2026/1245', valid_from: '2026-09-01' },
  ancestors: [
    { unit_type: 'art', label: 'Art. 22', path: 'art=22', text: 'Art. 22. § 1. Przez nawiązanie… § 2. …' },
    { unit_type: 'rozdzial', label: 'Rozdział I', path: 'dzial=DRUGI/rozdzial=I', text: 'Przepisy ogólne' },
    { unit_type: 'dzial', label: 'DZIAŁ DRUGI', path: 'dzial=DRUGI', text: 'Stosunek pracy' },
  ],
}

class FakeStore implements ExplainStore {
  provisions = new Map<string, ProvisionContext>([['DU/1974/141 art=22/par=1', art22]])
  rows: NewExplanationRow[] = []
  usage = new Map<string, number>()
  total = 0
  refunds = 0

  async getProvision(codeEli: string, path: string) {
    return this.provisions.get(`${codeEli} ${path}`) ?? null
  }
  async findExplanation(codeEli: string, path: string, hash: string, pv: string): Promise<StoredExplanation | null> {
    const r = this.rows.find((x) => x.code_eli === codeEli && x.path === path && x.content_hash === hash && x.prompt_version === pv)
    return r ? { content: r.content, details: r.details, model: r.model, generated_at: '2026-12-18T10:00:00Z' } : null
  }
  async consumeQuota(userId: string, userLimit: number, globalLimit: number) {
    const used = this.usage.get(userId) ?? 0
    if (this.total >= globalLimit || used >= userLimit) return false
    this.usage.set(userId, used + 1)
    this.total++
    return true
  }
  async refundQuota(userId: string) {
    this.refunds++
    this.usage.set(userId, Math.max((this.usage.get(userId) ?? 0) - 1, 0))
    this.total--
  }
  async saveExplanation(row: NewExplanationRow) {
    this.rows.push(row)
    return { content: row.content, details: row.details, model: row.model, generated_at: '2026-12-18T10:00:00Z' }
  }
}

const generated: GeneratedExplanation = {
  summary: 'Art. 22 § 1 Kodeksu pracy opisuje, czym jest stosunek pracy.',
  key_points: ['Praca pod kierownictwem pracodawcy.'],
  terms: [{ term: 'stosunek pracy', meaning: 'więź między pracownikiem a pracodawcą' }],
  references: [],
  model: 'claude-sonnet-5-5',
  promptVersion: 'explain-v1',
  contextTruncated: false,
  usage: { inputTokens: 1, outputTokens: 2, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 },
}

function deps(store: FakeStore, inputs: ExplainInput[] = [], generate?: ExplainDeps['generate']): ExplainDeps {
  return {
    store,
    promptVersion: 'explain-v1',
    generate:
      generate ??
      (async (input) => {
        inputs.push(input)
        return generated
      }),
    userDailyLimit: 2,
    globalDailyLimit: 3,
  }
}

const req = { code_eli: 'DU/1974/141', path: 'art=22/par=1' }

describe('parseExplainRequest', () => {
  it('accepts a known code and a content path', () => {
    expect(parseExplainRequest({ code_eli: ' DU/1974/141 ', path: 'art=22^1/par=1' })).toEqual({
      code_eli: 'DU/1974/141',
      path: 'art=22^1/par=1',
    })
  })
  it.each([
    [null],
    [{ code_eli: 'DU/2026/1', path: 'art=1' }],
    [{ code_eli: 'kp', path: 'art=1' }],
    [{ code_eli: 'DU/1974/141', path: 'dzial=DRUGI' }],
    [{ code_eli: 'DU/1974/141', path: 42 }],
  ])('rejects %j with 400', (body) => {
    const e = (() => {
      try {
        parseExplainRequest(body)
      } catch (err) {
        return err
      }
    })()
    expect(e).toBeInstanceOf(ExplainError)
    expect((e as ExplainError).status).toBe(400)
  })
})

describe('address helpers', () => {
  it('isapAddressFromEli / displayAddress', () => {
    expect(isapAddressFromEli('DU/2026/1245')).toBe('WDU20260001245')
    expect(isapAddressFromEli('DU/2025/77')).toBe('WDU20250000077')
    expect(isapAddressFromEli('DU/1974/141')).toBeNull() // przed 2012 adres zawiera numer Dziennika
    expect(displayAddress('DU/2026/1245')).toBe('Dz.U. 2026 poz. 1245')
  })
})

describe('buildExplainInput', () => {
  it('passes headings top-down and the whole article as context for a paragraph', () => {
    const i = buildExplainInput('Kodeks pracy', 'DU/1974/141', art22)
    expect(i.headings).toEqual(['DZIAŁ DRUGI Stosunek pracy', 'Rozdział I Przepisy ogólne'])
    expect(i.articleText).toBe('Art. 22. § 1. Przez nawiązanie… § 2. …')
    expect(i.citation).toBe('art. 22 § 1')
    expect(i.tjDisplay).toBe('Dz.U. 2026 poz. 1245')
    expect(i.isFutureVersion).toBe(false)
  })
  it('no article context for a whole article', () => {
    const ctx = { ...art22, unit: { ...art22.unit, unit_type: 'art', path: 'art=22', label: 'Art. 22' }, ancestors: art22.ancestors.slice(1) }
    expect(buildExplainInput('Kodeks pracy', 'DU/1974/141', ctx).articleText).toBeNull()
  })
})

describe('explainProvision', () => {
  it('generates once, then serves from cache without using the quota', async () => {
    const store = new FakeStore()
    const inputs: ExplainInput[] = []
    const first = await explainProvision(USER, req, deps(store, inputs))
    expect(first).toMatchObject({
      cached: false,
      kind: 'ai',
      disclaimer: AI_LABEL,
      citation: 'art. 22 § 1',
      code_name: 'Kodeks pracy',
      isap_url: 'https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=WDU20260001245',
      content_hash: 'hash-22-1',
      summary: generated.summary,
      source: { tj_eli: 'DU/2026/1245', valid_from: '2026-09-01' },
      model: 'claude-sonnet-5-5',
    })
    expect(inputs).toHaveLength(1)
    expect(store.rows[0]).toMatchObject({
      code_eli: 'DU/1974/141',
      path: 'art=22/par=1',
      content_hash: 'hash-22-1',
      kind: 'ai',
      title: 'art. 22 § 1 – Kodeks pracy',
      prompt_version: 'explain-v1',
      source_url: 'https://isap.sejm.gov.pl/isap.nsf/DocDetails.xsp?id=WDU20260001245',
    })

    for (let i = 0; i < 5; i++) {
      const again = await explainProvision(USER, req, deps(store, inputs))
      expect(again.cached).toBe(true)
      expect(again.disclaimer).toBe(AI_LABEL)
      expect(again.key_points).toEqual(generated.key_points)
    }
    expect(inputs).toHaveLength(1)
    expect(store.usage.get(USER)).toBe(1)
  })

  it('regenerates when the provision text changed (new content_hash)', async () => {
    const store = new FakeStore()
    const inputs: ExplainInput[] = []
    await explainProvision(USER, req, deps(store, inputs))
    store.provisions.set('DU/1974/141 art=22/par=1', { ...art22, unit: { ...art22.unit, content_hash: 'hash-new' } })
    const r = await explainProvision(USER, req, deps(store, inputs))
    expect(r.cached).toBe(false)
    expect(inputs).toHaveLength(2)
  })

  it('enforces per-user and global daily limits for new generations', async () => {
    const store = new FakeStore()
    for (const p of ['art=22/par=2', 'art=22/par=3', 'art=22/par=4', 'art=22/par=5']) {
      store.provisions.set(`DU/1974/141 ${p}`, { ...art22, unit: { ...art22.unit, path: p, content_hash: p } })
    }
    const ask = (user: string, path: string) => explainProvision(user, { ...req, path }, deps(store))
    await ask(USER, 'art=22/par=1')
    await ask(USER, 'art=22/par=2')
    await expect(ask(USER, 'art=22/par=3')).rejects.toMatchObject({ status: 429, code: 'daily_limit' })
    await ask('other', 'art=22/par=3') // 3. generacja – limit globalny 3
    await expect(ask('third', 'art=22/par=4')).rejects.toMatchObject({ status: 429 })
    // cache nadal działa po wyczerpaniu limitu
    expect((await ask(USER, 'art=22/par=1')).cached).toBe(true)
  })

  it('refunds the quota and maps a model refusal to 422', async () => {
    const store = new FakeStore()
    const refuse = async () => {
      throw new ExplanationRefusedError('cyber', 'odmowa')
    }
    await expect(explainProvision(USER, req, deps(store, [], refuse))).rejects.toMatchObject({ status: 422, code: 'refused' })
    expect(store.refunds).toBe(1)
    expect(store.usage.get(USER)).toBe(0)
    expect(store.rows).toHaveLength(0)
  })

  it('refunds the quota and rethrows other generation errors', async () => {
    const store = new FakeStore()
    const fail = async () => {
      throw new Error('overloaded')
    }
    await expect(explainProvision(USER, req, deps(store, [], fail))).rejects.toThrow('overloaded')
    expect(store.refunds).toBe(1)
  })

  it('404 for a missing provision, 422 for a repealed one, 400 for a heading', async () => {
    const store = new FakeStore()
    await expect(explainProvision(USER, { ...req, path: 'art=9999' }, deps(store))).rejects.toMatchObject({ status: 404 })

    store.provisions.set('DU/1974/141 art=266-280', { ...art22, unit: { ...art22.unit, path: 'art=266-280', unit_type: 'art', is_repealed: true } })
    await expect(explainProvision(USER, { ...req, path: 'art=266-280' }, deps(store))).rejects.toMatchObject({ status: 422, code: 'repealed' })

    store.provisions.set('DU/1974/141 art=1', { ...art22, unit: { ...art22.unit, path: 'art=1', unit_type: 'dzial' } })
    await expect(explainProvision(USER, { ...req, path: 'art=1' }, deps(store))).rejects.toMatchObject({ status: 400 })
    expect(store.usage.size).toBe(0)
  })
})
