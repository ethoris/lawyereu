/**
 * Thin wrapper around a PDF text extractor (warstwa 2 z decyzji 001).
 *
 * `_shared` must not import npm packages, so the extractor is injected. In an Edge Function:
 *
 *   import { extractText } from 'npm:unpdf@3.1.0'
 *   import { extractPages, EXTRACTOR } from '../_shared/text/extract.ts'
 *   const { pages } = await extractPages(pdfBytes, extractText)
 *
 * Store `EXTRACTOR` in `source_texts.extractor` and `joinRawPages(pages)` in `source_texts.raw_text`
 * (pages separated by form feed), so the text can be re-cleaned later without the PDF.
 */

/** Value for `source_texts.extractor`. Keep in sync with the unpdf version imported by the function. */
export const EXTRACTOR = 'unpdf@3.1.0'

/** Page separator in `raw_text` (form feed – never produced by PDF.js text extraction). */
export const PAGE_SEPARATOR = '\f'

/** Signature compatible with `extractText` from unpdf (per-page mode). */
export type ExtractTextFn = (
  data: Uint8Array,
  options: { mergePages: false },
) => Promise<{ totalPages: number; text: string[] }>

export interface ExtractedPages {
  /** Raw text of each page, in order. */
  pages: string[]
  totalPages: number
}

/**
 * Extracts raw per-page text from a PDF.
 * The input is copied first: PDF.js may transfer/detach the buffer it receives, and the caller
 * usually still needs the bytes (sha256, upload to Storage).
 */
export async function extractPages(data: Uint8Array, extractTextFn: ExtractTextFn): Promise<ExtractedPages> {
  if (data.length < 5 || String.fromCharCode(...data.subarray(0, 5)) !== '%PDF-') {
    throw new Error('extractPages: input is not a PDF (missing %PDF- signature)')
  }
  const { totalPages, text } = await extractTextFn(data.slice(), { mergePages: false })
  if (!Array.isArray(text)) {
    throw new Error('extractPages: extractor returned merged text, expected an array of pages')
  }
  if (text.length !== totalPages) {
    throw new Error(`extractPages: extractor returned ${text.length} pages, PDF has ${totalPages}`)
  }
  return { pages: text, totalPages }
}

/** Pages -> `raw_text`. */
export function joinRawPages(pages: readonly string[]): string {
  return pages.join(PAGE_SEPARATOR)
}

/** `raw_text` -> pages (inverse of joinRawPages). */
export function splitRawPages(rawText: string): string[] {
  return rawText.split(PAGE_SEPARATOR)
}
