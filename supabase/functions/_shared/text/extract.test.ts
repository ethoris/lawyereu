import { readFileSync } from 'node:fs'
import { extractText } from 'unpdf'
import { describe, expect, it } from 'vitest'
import { EXTRACTOR, extractPages, joinRawPages, splitRawPages, type ExtractTextFn } from './extract.ts'

const PDF_HEADER = new TextEncoder().encode('%PDF-1.7\n')

describe('extractPages', () => {
  it('passes a copy of the bytes to the extractor and returns its pages', async () => {
    const data = new Uint8Array(PDF_HEADER)
    let received: Uint8Array | null = null
    const fake: ExtractTextFn = async (d, opts) => {
      received = d
      expect(opts).toEqual({ mergePages: false })
      return { totalPages: 2, text: ['strona 1', 'strona 2'] }
    }
    await expect(extractPages(data, fake)).resolves.toEqual({ pages: ['strona 1', 'strona 2'], totalPages: 2 })
    expect(received).not.toBe(data)
    expect(received).toEqual(data)
  })

  it('rejects non-PDF input and inconsistent extractor output', async () => {
    const fake: ExtractTextFn = async () => ({ totalPages: 2, text: ['tylko jedna'] })
    await expect(extractPages(new TextEncoder().encode('<html>'), fake)).rejects.toThrow(/not a PDF/)
    await expect(extractPages(new Uint8Array(PDF_HEADER), fake)).rejects.toThrow(/1 pages, PDF has 2/)
  })

  it('works with unpdf extractText on a real act (DU/2026/1656)', async () => {
    const data = new Uint8Array(readFileSync(new URL('../../../../data/samples/eli/act_DU_2026_1656.pdf', import.meta.url)))
    const { pages, totalPages } = await extractPages(data, extractText)
    expect(totalPages).toBe(1)
    expect(pages[0]).toContain('Poz. 1656')
    expect(data.subarray(0, 5)).toEqual(new TextEncoder().encode('%PDF-')) // caller's buffer intact
    expect(EXTRACTOR).toBe('unpdf@3.1.0')
  })
})

describe('raw_text page separator', () => {
  it('round-trips pages', () => {
    const pages = ['a\nb', '', 'c']
    expect(splitRawPages(joinRawPages(pages))).toEqual(pages)
  })
})
