import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { extractText } from 'unpdf'
import { describe, expect, it, vi } from 'vitest'
import type { EliClient } from '../eli/client.ts'
import type { EliAct } from '../eli/types.ts'
import type { QueueStore, SourceFileInput, SourceTextInput } from '../queue/process.ts'
import {
  AMENDMENT_PARSER_VERSION,
  type AmendmentStore,
  type CodeAmendmentRow,
  type CurrentCodeVersion,
  syncCodeAmendments,
} from './amendment-sync.ts'
import { findCode } from './catalog.ts'

const PDF_1466 = new Uint8Array(
  readFileSync(resolve(__dirname, '../../../../data/samples/eli/amending/DU_2026_1466.pdf')),
)

class FakeQueueStore implements QueueStore {
  files: SourceFileInput[] = []
  texts: SourceTextInput[] = []
  async claimNextAct() {
    return null
  }
  async saveSourceFile(f: SourceFileInput) {
    this.files.push(f)
    return this.files.length
  }
  async findCleanText() {
    return null
  }
  async saveSourceText(t: SourceTextInput) {
    this.texts.push(t)
  }
  async setActStatus() {}
}

class FakeAmendmentStore implements AmendmentStore {
  rows = new Map<string, CodeAmendmentRow>()
  constructor(private readonly version: CurrentCodeVersion | null) {}
  async currentVersion() {
    return this.version
  }
  async existing() {
    return new Map([...this.rows].map(([k, r]) => [k, { tj_eli: r.tj_eli, parser_version: r.parser_version, status: r.status }]))
  }
  async upsert(row: CodeAmendmentRow) {
    this.rows.set(row.act_eli, row)
  }
}

const tj = {
  ELI: 'DU/2026/1342',
  title: 'Obwieszczenie … Kodeks karny',
  references: { 'Nowelizacje po tekście jednolitym': [{ id: 'DU/2026/1466', date: '2026-10-08' }] },
} as unknown as EliAct
const act1466 = {
  ELI: 'DU/2026/1466',
  title: 'Ustawa z dnia 8 października 2026 r. o zmianie ustawy – Prawo o ruchu drogowym oraz niektórych innych ustaw',
  announcementDate: '2026-10-21',
  entryIntoForce: '2026-11-21',
  texts: [{ type: 'O', fileName: 'D20261466.pdf' }],
  references: {},
} as unknown as EliAct

function setup(version: CurrentCodeVersion | null) {
  const store = new FakeAmendmentStore(version)
  const getAct = vi.fn(async (eli: string) => (eli === 'DU/2026/1342' ? tj : act1466))
  const downloadText = vi.fn(async () => PDF_1466)
  const eli = { getAct, downloadText } as unknown as EliClient
  const queueStore = new FakeQueueStore()
  const deps = {
    store,
    eli,
    queue: {
      store: queueStore,
      eli,
      extractText,
      sha256: async (b: Uint8Array) => createHash('sha256').update(b).digest('hex'),
      maxPdfBytes: Number.POSITIVE_INFINITY,
    },
  }
  return { store, deps, getAct, queueStore }
}

const kk = findCode('kk')!
const version: CurrentCodeVersion = {
  tj_eli: 'DU/2026/1342',
  articles: new Map([
    ['42', 'Art. 42. § 1. Sąd może orzec zakaz prowadzenia pojazdów'],
    ['84', 'Art. 84. § 1. Sąd może uznać środki karne za wykonane'],
  ]),
}

describe('syncCodeAmendments', () => {
  it('zapisuje akt zmieniający z rozpoznanymi artykułami i datą wejścia w życie', async () => {
    const { store, deps, queueStore } = setup(version)
    const r = await syncCodeAmendments(kk, deps)

    expect(r).toMatchObject({ code: 'KK', tjEli: 'DU/2026/1342', listed: 1, processed: 1, skipped: 0, failed: 0 })
    expect(store.rows.get('DU/2026/1466')).toEqual({
      code_eli: 'DU/1997/553',
      tj_eli: 'DU/2026/1342',
      act_eli: 'DU/2026/1466',
      act_title: act1466.title,
      act_date: '2026-10-08',
      announcement_date: '2026-10-21',
      entry_into_force: '2026-11-21',
      articles: [
        { article: '42', op: 'change', resolved: true },
        { article: '84', op: 'change', resolved: true },
      ],
      status: 'parsed',
      parser_version: AMENDMENT_PARSER_VERSION,
      source_url: 'https://api.sejm.gov.pl/eli/acts/DU/2026/1466',
    })
    // tekst aktu zmieniającego zapisany tak jak w kolejce (dostępny w aplikacji przez act_text)
    expect(queueStore.texts).toHaveLength(1)
  })

  it('drugi przebieg pomija już przetworzony akt; --force przetwarza ponownie', async () => {
    const { deps, getAct } = setup(version)
    await syncCodeAmendments(kk, deps)
    getAct.mockClear()
    expect(await syncCodeAmendments(kk, deps)).toMatchObject({ processed: 0, skipped: 1 })
    expect(getAct).toHaveBeenCalledTimes(1) // tylko tekst jednolity
    expect(await syncCodeAmendments(kk, deps, { force: true })).toMatchObject({ processed: 1, skipped: 0 })
  })

  it('akt bez zmian tego kodeksu → not_found; bez wersji kodeksu → nic nie robi', async () => {
    const kp = findCode('kp')!
    const { store, deps } = setup({ tj_eli: 'DU/2026/1342', articles: new Map() })
    await syncCodeAmendments(kp, deps)
    expect(store.rows.get('DU/2026/1466')).toMatchObject({ status: 'not_found', articles: [] })

    const empty = setup(null)
    expect(await syncCodeAmendments(kk, empty.deps)).toMatchObject({ tjEli: null, processed: 0 })
  })
})
