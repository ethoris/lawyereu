import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { extractText } from 'unpdf'
import { describe, expect, it } from 'vitest'
import { loadEliSample } from '../eli/test-helpers.ts'
import type { EliAct, EliTextType } from '../eli/types.ts'
import type { SourceFileInput, SourceTextInput } from '../queue/process.ts'
import { CLEANER_VERSION } from '../text/clean.ts'
import { findCode } from './catalog.ts'
import { PARSER_VERSION } from './parse.ts'
import {
  cleanerVersionFor,
  type CodeSyncDeps,
  type CodeSyncStore,
  type CodeUnitRow,
  type CodeVersionInput,
  findAnnexStart,
  pickCodeTextFile,
  type StoredSourceText,
  syncCode,
} from './sync.ts'

const KP_PDF = new Uint8Array(
  readFileSync(new URL('../../../../data/samples/eli/kp_tj_2026_1245.pdf', import.meta.url)),
)
const sha256 = async (b: Uint8Array) => createHash('sha256').update(b).digest('hex')

class FakeStore implements CodeSyncStore {
  files: SourceFileInput[] = []
  texts: (SourceTextInput & { id: number })[] = []
  versions: (CodeVersionInput & { id: number; is_current: boolean; units: CodeUnitRow[] })[] = []

  async saveSourceFile(file: SourceFileInput) {
    const i = this.files.findIndex((f) => f.sha256 === file.sha256)
    if (i >= 0) return i + 1
    this.files.push(file)
    return this.files.length
  }
  async findSourceText(id: number, extractor: string, cleaner: string): Promise<StoredSourceText | null> {
    const t = this.texts.find((x) => x.source_file_id === id && x.extractor === extractor && x.cleaner_version === cleaner)
    return t ? { id: t.id, clean_text: t.clean_text, page_offsets: t.page_offsets, footnotes: t.footnotes } : null
  }
  async saveSourceText(text: SourceTextInput) {
    const id = this.texts.length + 1
    this.texts.push({ ...text, id })
    return id
  }
  async findCodeVersion(sourceTextId: number, parserVersion: string) {
    const v = this.versions.find((x) => x.source_text_id === sourceTextId && x.parser_version === parserVersion)
    return v ? { id: v.id, is_current: v.is_current } : null
  }
  async saveCodeVersion(v: CodeVersionInput, units: CodeUnitRow[]) {
    let row = this.versions.find((x) => x.source_text_id === v.source_text_id && x.parser_version === v.parser_version)
    if (!row) {
      row = { ...v, id: this.versions.length + 1, is_current: false, units }
      this.versions.push(row)
    }
    for (const x of this.versions) if (x.code_eli === v.code_eli) x.is_current = x === row
    return row.id
  }
}

function deps(store: FakeStore, downloads: string[] = []): CodeSyncDeps {
  const acts: Record<string, EliAct> = {
    'DU/1974/141': loadEliSample('kp_act_original_DU_1974_141.json'),
    'DU/2026/1245': loadEliSample('kp_tj_DU_2026_1245.json'),
  }
  return {
    store,
    eli: {
      getAct: async (eli: string) => {
        const a = acts[eli]
        if (!a) throw new Error(`no sample ${eli}`)
        return a
      },
      downloadText: async (eli: string, type: EliTextType, fileName: string) => {
        downloads.push(`${eli} ${type} ${fileName}`)
        return KP_PDF
      },
    },
    extractText,
    sha256,
  }
}

describe('pickCodeTextFile', () => {
  it('prefers the original Dziennik file (O) over ISAP copies', () => {
    expect(pickCodeTextFile(loadEliSample('tj_DU_2026_1342.json'))).toEqual({ type: 'O', fileName: 'D20261342.pdf' })
  })
  it('falls back to T, then U; ignores non-PDF files', () => {
    const act = { texts: [{ type: 'U', fileName: 'D1Lj.pdf' }, { type: 'T', fileName: 'D1L.pdf' }, { type: 'H', fileName: 'x.html' }] }
    expect(pickCodeTextFile(act as unknown as EliAct)).toEqual({ type: 'T', fileName: 'D1L.pdf' })
    expect(pickCodeTextFile({ texts: [{ type: 'H', fileName: 'x.html' }] } as unknown as EliAct)).toBeNull()
  })
})

describe('helpers', () => {
  it('cleanerVersionFor marks ISAP files as precleaned', () => {
    expect(cleanerVersionFor('O')).toBe(CLEANER_VERSION)
    expect(cleanerVersionFor('U')).toBe(`${CLEANER_VERSION}+isap-stamps@1`)
  })
  it('findAnnexStart finds the annex line only at a line start', () => {
    expect(findAnnexStart('OBWIESZCZENIE\nw załączniku. Załącznik do obwieszczenia\nZałącznik do obwieszczenia Marszałka\nArt. 1.')).toBe(
      'OBWIESZCZENIE\nw załączniku. Załącznik do obwieszczenia\n'.length,
    )
    expect(findAnnexStart('Art. 1. Tekst.')).toBeNull()
  })
})

describe('syncCode (KP 2026, fake store)', () => {
  it('downloads the current TJ, stores file/text/version and is idempotent', async () => {
    const store = new FakeStore()
    const downloads: string[] = []
    const kp = findCode('kp')!
    const first = await syncCode(kp, deps(store, downloads))

    expect(downloads).toEqual(['DU/2026/1245 O D20261245.pdf'])
    expect(first).toMatchObject({ codeEli: 'DU/1974/141', tjEli: 'DU/2026/1245', status: 'created', codeVersionId: 1 })
    expect(store.files[0]).toMatchObject({
      eli: 'DU/2026/1245',
      text_type: 'O',
      content_type: 'application/pdf',
      source_url: 'https://api.sejm.gov.pl/eli/acts/DU/2026/1245/text/O/D20261245.pdf',
    })
    expect(store.texts[0]!.cleaner_version).toBe(CLEANER_VERSION)

    const v = store.versions[0]!
    expect(v).toMatchObject({ code_eli: 'DU/1974/141', tj_eli: 'DU/2026/1245', parser_version: PARSER_VERSION })
    expect(v.valid_from).toBe('2026-09-01')
    expect(v.is_current).toBe(true)
    expect(v.stats.parse.distinctArticles).toBe(484)
    expect(v.stats.file.type).toBe('O')

    const art22 = v.units.find((u) => u.path === 'art=22')!
    expect(art22).toMatchObject({ unit_type: 'art', label: 'Art. 22', is_repealed: false, variant: null })
    const par = v.units.find((u) => u.path === 'art=22/par=1')!
    expect(par.parent_ordinal).toBe(art22.ordinal)
    expect(v.units.find((u) => u.path === 'art=94^3@future')?.variant).toBe('future')
    // ordinals are consecutive and parents come first (RPC maps parent_ordinal -> parent_id)
    v.units.forEach((u, i) => {
      expect(u.ordinal).toBe(i)
      if (u.parent_ordinal !== null) expect(u.parent_ordinal).toBeLessThan(u.ordinal)
    })

    const second = await syncCode(kp, deps(store, downloads))
    expect(second.status).toBe('unchanged')
    expect(store.versions).toHaveLength(1)
    expect(store.texts).toHaveLength(1)
  }, 60_000)

  it('re-parses a stored text when only the parser version is new', async () => {
    const store = new FakeStore()
    const kp = findCode('DU/1974/141')!
    await syncCode(kp, deps(store))
    store.versions[0]!.parser_version = 'codes-parser@0.9.0' // udajemy starą wersję parsera
    const again = await syncCode(kp, deps(store))
    expect(again.status).toBe('created')
    expect(store.texts).toHaveLength(1) // tekst z bazy, bez ponownej ekstrakcji
    expect(store.versions.map((x) => x.is_current)).toEqual([false, true])
    expect(again.stats?.distinctArticles).toBe(484)
  }, 60_000)

  it('fails clearly when the base act has no consolidated text', async () => {
    const store = new FakeStore()
    const d = deps(store)
    d.eli.getAct = async () => ({ references: {} }) as unknown as EliAct
    await expect(syncCode(findCode('kc')!, d)).rejects.toThrow(/Inf\. o tekście jednolitym/)
  })
})
