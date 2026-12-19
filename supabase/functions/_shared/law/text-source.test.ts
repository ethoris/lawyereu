import { readFileSync } from 'node:fs';
import { extractText } from 'unpdf';
import { describe, expect, it } from 'vitest';
import { PRECLEAN_VERSION } from '../codes/preclean.ts';
import { loadEliSample, readSampleText } from '../eli/test-helpers.ts';
import type { EliAct, EliTextType } from '../eli/types.ts';
import { CLEANER_VERSION } from '../text/clean.ts';
import { HTML_CLEANER_VERSION } from './html-text.ts';
import {
  type ExistingTextState,
  FAILED_RETRY_AFTER_MS,
  type LawActForText,
  type LawTextRow,
  type LawTextStore,
  loadLawText,
  pickLawPdf,
  plannedSource,
  resolveLawText,
  selectTextCandidates,
  type TextCandidateAct,
} from './text-source.ts';

const PDF_2026_1656 = new Uint8Array(readFileSync(new URL('../../../../data/samples/eli/act_DU_2026_1656.pdf', import.meta.url)));
const constitution = loadEliSample<EliAct>('all/act_DU_1997_483_konstytucja.json');
const tj1996 = loadEliSample<EliAct>('all/act_DU_1996_390_TJ.json');
const NOW = new Date('2026-12-19T06:00:00Z');

/** Atrapa API ELI: akty, HTML i pliki z próbek; liczy wywołania. */
function fakeEli(opts: { acts?: Record<string, EliAct>; html?: Record<string, string>; pdf?: Uint8Array; fail?: boolean } = {}) {
  const calls: string[] = [];
  return {
    calls,
    getAct: async (eli: string): Promise<EliAct> => {
      calls.push(`act ${eli}`);
      if (opts.fail) throw new Error('ELI 503 Service Unavailable');
      const a = opts.acts?.[eli];
      if (!a) throw new Error(`ELI 404: ${eli}`);
      return a;
    },
    getHtml: async (eli: string): Promise<string> => {
      calls.push(`html ${eli}`);
      return opts.html?.[eli] ?? '';
    },
    downloadText: async (eli: string, type: EliTextType, fileName: string): Promise<Uint8Array> => {
      calls.push(`pdf ${eli} ${type} ${fileName}`);
      return opts.pdf ?? PDF_2026_1656;
    },
  };
}

const act = (over: Partial<LawActForText>): LawActForText => ({
  eli: 'DU/1997/602',
  tj_eli: null,
  tj_has_html: null,
  has_html: false,
  amending_count: 0,
  ...over,
});

describe('plannedSource / pickLawPdf', () => {
  it('TJ ma pierwszeństwo; HTML wg tj_has_html', () => {
    expect(plannedSource(act({ tj_eli: 'DU/2024/1251', tj_has_html: true, has_html: true }))).toEqual({
      sourceEli: 'DU/2024/1251',
      sourceKind: 'tj',
      html: true,
      preferConsolidated: false,
    });
    expect(plannedSource(act({ tj_eli: 'DU/2026/1245', tj_has_html: false, has_html: true })).html).toBe(false);
  });

  it('akt bez TJ: HTML wg has_html; zmieniany → najpierw tekst ujednolicony U', () => {
    expect(plannedSource(act({ has_html: true }))).toMatchObject({ sourceKind: 'act', html: true, preferConsolidated: false });
    expect(plannedSource(act({ eli: 'DU/1997/483', amending_count: 2 })).preferConsolidated).toBe(true);
  });

  it('PDF: O → T → U; dla zmienianego aktu bez TJ: U → O → T (Konstytucja)', () => {
    expect(pickLawPdf(constitution, false)).toEqual({ type: 'O', fileName: 'D19970483.pdf' });
    expect(pickLawPdf(constitution, true)).toEqual({ type: 'U', fileName: 'D19970483Lj.pdf' });
    expect(pickLawPdf({ texts: [{ type: 'H', fileName: 'text.html' }] }, false)).toBeNull();
  });
});

describe('loadLawText', () => {
  it('TJ z HTML → done, format html, przypisy, źródło = obwieszczenie', async () => {
    const eli = fakeEli({ html: { 'DU/1996/390': readSampleText('data/samples/eli/all/tj_DU_1996_390_text.html') } });
    const row = await loadLawText(act({ eli: 'DU/1981/58', tj_eli: 'DU/1996/390', tj_has_html: true }), {
      eli,
      extractText,
      now: () => NOW,
    });
    expect(row).toMatchObject({
      eli: 'DU/1981/58',
      status: 'done',
      source_eli: 'DU/1996/390',
      source_kind: 'tj',
      format: 'html',
      file_name: 'text.html',
      source_url: 'https://api.sejm.gov.pl/eli/acts/DU/1996/390/text.html',
      cleaner_version: HTML_CLEANER_VERSION,
      error: null,
      fetched_at: NOW.toISOString(),
    });
    expect(row.clean_text).toContain('\nArt. 1. Ustawa reguluje zasady');
    expect(row.footnotes).toHaveLength(19);
    expect(eli.calls).toEqual(['html DU/1996/390']);
  });

  it('HTML bez treści („patrz oryginał”) → PDF O', async () => {
    const umowa = { ...tj1996, ELI: 'DU/2022/2634', texts: [{ type: 'H', fileName: 'text.html' }, { type: 'O', fileName: 'D20222634.pdf' }] } as EliAct;
    const eli = fakeEli({
      acts: { 'DU/2022/2634': umowa },
      html: { 'DU/2022/2634': readSampleText('data/samples/eli/all/html/DU_2022_2634.html') },
    });
    const row = await loadLawText(act({ eli: 'DU/2022/2634', has_html: true }), { eli, extractText });
    expect(row.status).toBe('done');
    expect(row.format).toBe('pdf');
    expect(row.source_url).toBe('https://api.sejm.gov.pl/eli/acts/DU/2022/2634/text/O/D20222634.pdf');
    expect(eli.calls).toEqual(['html DU/2022/2634', 'act DU/2022/2634', 'pdf DU/2022/2634 O D20222634.pdf']);
  });

  it('PDF z Dziennika (O) → tekst przez cleanActText', async () => {
    const a = { ...tj1996, ELI: 'DU/2026/1656', texts: [{ type: 'O', fileName: 'D20261656.pdf' }] } as EliAct;
    const row = await loadLawText(act({ eli: 'DU/2026/1656' }), { eli: fakeEli({ acts: { 'DU/2026/1656': a } }), extractText });
    expect(row.status).toBe('done');
    expect(row.cleaner_version).toBe(CLEANER_VERSION);
    expect(row.size_bytes).toBe(PDF_2026_1656.length);
    expect(row.clean_text).toMatch(/^DZIENNIK USTAW\n/);
    expect(row.clean_text).toMatch(/\n(?:Art\.|§) 1\. /);
  });

  it('zmieniany akt bez TJ (Konstytucja) → U z usuwaniem stopek ISAP, bez sięgania po HTML', async () => {
    const eli = fakeEli({ acts: { 'DU/1997/483': constitution } });
    const row = await loadLawText(act({ eli: 'DU/1997/483', amending_count: 2, has_html: true }), { eli, extractText });
    expect(row.file_name).toBe('D19970483Lj.pdf');
    expect(row.cleaner_version).toBe(`${CLEANER_VERSION}+${PRECLEAN_VERSION}`);
    expect(eli.calls).toEqual(['act DU/1997/483', 'pdf DU/1997/483 U D19970483Lj.pdf']);
  });

  it('PDF ponad limit Edge Function → deferred z adresem pliku (bez parsowania)', async () => {
    const row = await loadLawText(act({ eli: 'DU/1997/483' }), {
      eli: fakeEli({ acts: { 'DU/1997/483': constitution } }),
      extractText: async () => {
        throw new Error('nie powinno parsować');
      },
      maxPdfBytes: 1000,
    });
    expect(row).toMatchObject({
      status: 'deferred',
      format: 'pdf',
      source_url: 'https://api.sejm.gov.pl/eli/acts/DU/1997/483/text/O/D19970483.pdf',
      clean_text: null,
    });
    expect(row.error).toMatch(/do przetworzenia offline/);
  });

  it('HTML ponad limit → deferred', async () => {
    const row = await loadLawText(act({ has_html: true }), { eli: fakeEli({ html: { 'DU/1997/602': 'x'.repeat(50) } }), extractText, maxHtmlBytes: 10 });
    expect(row).toMatchObject({ status: 'deferred', format: 'html' });
  });

  it('błąd API → failed (nie rzuca)', async () => {
    const row = await loadLawText(act({}), { eli: fakeEli({ fail: true }), extractText });
    expect(row.status).toBe('failed');
    expect(row.error).toContain('ELI 503');
    expect(row.clean_text).toBeNull();
  });

  it('brak PDF i pusty HTML → failed z opisem', async () => {
    const a = { ...tj1996, texts: [{ type: 'H', fileName: 'text.html' }] } as EliAct;
    const row = await loadLawText(act({ has_html: true }), { eli: fakeEli({ acts: { 'DU/1997/602': a } }), extractText });
    expect(row.status).toBe('failed');
    expect(row.error).toBe('brak pliku PDF w API ELI; pusty HTML');
  });
});

class FakeStore implements LawTextStore {
  saved: LawTextRow[] = [];
  constructor(
    private readonly acts: Record<string, LawActForText>,
    private texts: Record<string, LawTextRow> = {},
  ) {}
  async getAct(eli: string) {
    return this.acts[eli] ?? null;
  }
  async getText(eli: string) {
    return this.texts[eli] ?? null;
  }
  async saveText(row: LawTextRow) {
    this.saved.push(row);
    this.texts[row.eli] = row;
  }
}

const doneRow = (over: Partial<LawTextRow> = {}): LawTextRow => ({
  eli: 'DU/1997/602',
  status: 'done',
  source_eli: 'DU/2024/1251',
  source_kind: 'tj',
  format: 'html',
  file_name: 'text.html',
  source_url: 'https://api.sejm.gov.pl/eli/acts/DU/2024/1251/text.html',
  size_bytes: 10,
  cleaner_version: HTML_CLEANER_VERSION,
  clean_text: 'Art. 1. Tekst.',
  footnotes: [],
  error: null,
  requested_at: null,
  fetched_at: '2026-12-18T06:00:00.000Z',
  ...over,
});

describe('resolveLawText (Edge Function law-text)', () => {
  const prd = act({ tj_eli: 'DU/2024/1251', tj_has_html: true });

  it('tekst w bazie dla bieżącego TJ → ready bez sieci', async () => {
    const eli = fakeEli();
    const store = new FakeStore({ 'DU/1997/602': prd }, { 'DU/1997/602': doneRow() });
    const r = await resolveLawText('DU/1997/602', { store, eli, extractText, now: () => NOW });
    expect(r).toEqual({
      status: 'ready',
      text: {
        eli: 'DU/1997/602',
        source_eli: 'DU/2024/1251',
        source_kind: 'tj',
        format: 'html',
        source_url: 'https://api.sejm.gov.pl/eli/acts/DU/2024/1251/text.html',
        fetched_at: '2026-12-18T06:00:00.000Z',
        clean_text: 'Art. 1. Tekst.',
        footnotes: [],
      },
    });
    expect(eli.calls).toEqual([]);
  });

  it('nowy TJ (zmieniony source_eli) → pobiera ponownie i zapisuje z requested_at', async () => {
    const eli = fakeEli({ html: { 'DU/2026/9': readSampleText('data/samples/eli/all/tj_DU_1996_390_text.html') } });
    const store = new FakeStore({ 'DU/1997/602': { ...prd, tj_eli: 'DU/2026/9' } }, { 'DU/1997/602': doneRow() });
    const r = await resolveLawText('DU/1997/602', { store, eli, extractText, now: () => NOW });
    expect(r?.status).toBe('ready');
    expect(store.saved[0]).toMatchObject({ source_eli: 'DU/2026/9', requested_at: NOW.toISOString() });
  });

  it('odłożony → deferred z adresem PDF; świeży błąd → unavailable bez ponowienia', async () => {
    const deferred = doneRow({ status: 'deferred', format: 'pdf', source_url: 'https://api.sejm.gov.pl/eli/acts/DU/2024/1251/text/O/D20241251.pdf', clean_text: null });
    let store = new FakeStore({ 'DU/1997/602': prd }, { 'DU/1997/602': deferred });
    expect(await resolveLawText('DU/1997/602', { store, eli: fakeEli(), extractText, now: () => NOW })).toEqual({
      status: 'deferred',
      pdf_url: 'https://api.sejm.gov.pl/eli/acts/DU/2024/1251/text/O/D20241251.pdf',
    });
    const failed = doneRow({ status: 'failed', format: null, clean_text: null, error: 'ELI 503', fetched_at: NOW.toISOString() });
    store = new FakeStore({ 'DU/1997/602': prd }, { 'DU/1997/602': failed });
    const eli = fakeEli();
    expect(await resolveLawText('DU/1997/602', { store, eli, extractText, now: () => NOW })).toEqual({
      status: 'unavailable',
      reason: 'ELI 503',
      pdf_url: 'https://api.sejm.gov.pl/eli/acts/DU/2024/1251/text.pdf',
    });
    expect(eli.calls).toEqual([]);
    // po FAILED_RETRY_AFTER_MS – ponowienie
    const later = new Date(NOW.getTime() + FAILED_RETRY_AFTER_MS + 1);
    await resolveLawText('DU/1997/602', { store, eli, extractText, now: () => later });
    expect(eli.calls).toEqual(['html DU/2024/1251', 'act DU/2024/1251']);
  });

  it('akt spoza katalogu → null', async () => {
    expect(await resolveLawText('DU/2099/1', { store: new FakeStore({}), eli: fakeEli(), extractText })).toBeNull();
  });
});

describe('selectTextCandidates (skrypt law:texts)', () => {
  const c = (eli: string, over: Partial<TextCandidateAct> = {}): TextCandidateAct => ({
    ...act({ eli }),
    type: 'Ustawa',
    kind: 'base',
    code_slug: null,
    ...over,
  });
  const acts = [
    c('DU/2000/1', { amending_count: 5 }),
    c('DU/2000/2', { amending_count: 50 }),
    c('DU/1974/141', { code_slug: 'kp', tj_eli: 'DU/2026/1245' }),
    c('DU/1997/483'),
    c('DU/2000/3', { tj_eli: 'DU/2026/7' }),
    c('DU/2000/4'),
    c('DU/2000/5'),
  ];
  const texts: ExistingTextState[] = [
    { eli: 'DU/2000/3', status: 'done', source_eli: 'DU/2025/1' }, // nowy TJ → ponownie
    { eli: 'DU/2000/4', status: 'failed', source_eli: 'DU/2000/4' },
    { eli: 'DU/2000/5', status: 'done', source_eli: 'DU/2000/5' }, // aktualny → pomijany
    { eli: 'DU/1974/141', status: 'deferred', source_eli: 'DU/2026/1245' },
  ];

  it('brak tekstu / nowe źródło, potem nieudane; Konstytucja, kodeksy, najczęściej zmieniane', () => {
    expect(selectTextCandidates(acts, texts).map((a) => a.eli)).toEqual([
      'DU/1997/483', 'DU/2000/2', 'DU/2000/1', 'DU/2000/3', 'DU/2000/4',
    ]);
  });

  it('--deferred: tylko odłożone; --force: wszystkie; --limit', () => {
    expect(selectTextCandidates(acts, texts, { deferredOnly: true }).map((a) => a.eli)).toEqual(['DU/1974/141']);
    expect(selectTextCandidates(acts, texts, { force: true })).toHaveLength(acts.length);
    expect(selectTextCandidates(acts, texts, { force: true, limit: 2 }).map((a) => a.eli)).toEqual(['DU/1997/483', 'DU/1974/141']);
  });
});
