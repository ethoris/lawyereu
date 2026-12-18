import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { extractText } from 'unpdf';
import { describe, expect, it, vi } from 'vitest';
import { PRECLEAN_VERSION } from '../codes/preclean.ts';
import type { EliClient } from '../eli/client.ts';
import type { EliAct } from '../eli/types.ts';
import { CLEANER_VERSION } from '../text/clean.ts';
import { EXTRACTOR, type ExtractTextFn } from '../text/extract.ts';
import {
  processAct,
  processQueueOnce,
  type QueueDeps,
  type QueuedAct,
  type QueueStore,
  type SourceFileInput,
  type SourceTextInput,
} from './process.ts';

const PDF_1656 = new Uint8Array(readFileSync(resolve(__dirname, '../../../../data/samples/eli/act_DU_2026_1656.pdf')));

class FakeStore implements QueueStore {
  actQueue: QueuedAct[] = [];
  files: SourceFileInput[] = [];
  texts: SourceTextInput[] = [];
  statuses = new Map<string, { status: string; error: string | null }>();

  async claimNextAct() {
    return this.actQueue.shift() ?? null;
  }
  async saveSourceFile(file: SourceFileInput) {
    const i = this.files.findIndex((f) => f.sha256 === file.sha256);
    if (i >= 0) return i + 1;
    this.files.push(file);
    return this.files.length;
  }
  async findCleanText(id: number, extractor: string, cleaner: string) {
    return (
      this.texts.find((t) => t.source_file_id === id && t.extractor === extractor && t.cleaner_version === cleaner)
        ?.clean_text ?? null
    );
  }
  async saveSourceText(text: SourceTextInput) {
    this.texts.push(text);
  }
  async setActStatus(eli: string, status: string, error: string | null) {
    this.statuses.set(eli, { status, error });
  }
}

const act = (texts: EliAct['texts'] = [{ type: 'O', fileName: 'D20261656.pdf' }]): QueuedAct => ({
  eli: 'DU/2026/1656',
  title: 'Ustawa o zmianie ustawy o ewidencji ludności',
  raw: { ELI: 'DU/2026/1656', texts } as EliAct,
});

function makeDeps(store: FakeStore, overrides: Partial<QueueDeps> = {}) {
  const downloadText = vi.fn(async () => PDF_1656);
  const deps: QueueDeps = {
    store,
    eli: { downloadText } as unknown as EliClient,
    extractText,
    sha256: async (b) => createHash('sha256').update(b).digest('hex'),
    ...overrides,
  };
  return { deps, downloadText };
}

describe('processAct', () => {
  it('pobiera PDF, zapisuje plik i wyczyszczony tekst', async () => {
    const store = new FakeStore();
    const out = await processAct(act(), makeDeps(store).deps);

    expect(out).toEqual({ kind: 'act', id: 'DU/2026/1656', status: 'done' });
    expect(store.files).toHaveLength(1);
    expect(store.files[0]).toMatchObject({
      text_type: 'O',
      content_type: 'application/pdf',
      size_bytes: PDF_1656.length,
      source_url: 'https://api.sejm.gov.pl/eli/acts/DU/2026/1656/text/O/D20261656.pdf',
    });
    expect(store.texts[0]).toMatchObject({ extractor: EXTRACTOR, cleaner_version: CLEANER_VERSION });
    expect(store.texts[0]!.clean_text).toContain('Art. 1.');
    expect(store.statuses.get('DU/2026/1656')).toEqual({ status: 'done', error: null });
  });

  it('kopię ISAP (plik T) czyści też ze stopek „©Kancelaria Sejmu” – inna wersja czyszczenia', async () => {
    const store = new FakeStore();
    const out = await processAct(act([{ type: 'T', fileName: 'D20261656L.pdf' }]), makeDeps(store).deps);
    expect(out.status).toBe('done');
    expect(store.texts[0]!.cleaner_version).toBe(`${CLEANER_VERSION}+${PRECLEAN_VERSION}`);
  });

  it('nie wyciąga tekstu drugi raz, gdy ten sam plik ma już tekst', async () => {
    const store = new FakeStore();
    await processAct(act(), makeDeps(store).deps);

    const extract = vi.fn<ExtractTextFn>((data, opts) => extractText(data, opts));
    const second = await processAct(act(), makeDeps(store, { extractText: extract }).deps);
    expect(second.status).toBe('done');
    expect(extract).not.toHaveBeenCalled();
    expect(store.files).toHaveLength(1);
    expect(store.texts).toHaveLength(1);
  });

  it('błąd pobierania oznacza akt jako failed (do ponowienia)', async () => {
    const store = new FakeStore();
    const downloadText = vi.fn(async () => {
      throw new Error('ELI 503');
    });
    const out = await processAct(act(), makeDeps(store, { eli: { downloadText } as unknown as EliClient }).deps);
    expect(out).toEqual({ kind: 'act', id: 'DU/2026/1656', status: 'failed', error: 'ELI 503' });
    expect(store.statuses.get('DU/2026/1656')).toEqual({ status: 'failed', error: 'ELI 503' });
  });

  it('za duży PDF zapisuje plik i odkłada akt (deferred)', async () => {
    const store = new FakeStore();
    const out = await processAct(act(), makeDeps(store, { maxPdfBytes: 1000 }).deps);

    expect(out.status).toBe('deferred');
    expect(store.files).toHaveLength(1);
    expect(store.texts).toHaveLength(0);
    expect(store.statuses.get('DU/2026/1656')!.status).toBe('deferred');
  });

  it('akt bez pliku pomija (skipped)', async () => {
    const store = new FakeStore();
    const { deps, downloadText } = makeDeps(store);
    const out = await processAct(act([]), deps);

    expect(out.status).toBe('skipped');
    expect(downloadText).not.toHaveBeenCalled();
  });

  it('obwieszczenie o tekście jednolitym pomija bez pobierania', async () => {
    const store = new FakeStore();
    const { deps, downloadText } = makeDeps(store);
    const tj = {
      ...act(),
      title:
        'Obwieszczenie Marszałka Sejmu RP z dnia 1 grudnia 2026 r. w sprawie ogłoszenia jednolitego tekstu ustawy – Kodeks pracy',
    };
    const out = await processAct(tj, deps);
    expect(out.status).toBe('skipped');
    expect(downloadText).not.toHaveBeenCalled();
  });
});

describe('processQueueOnce', () => {
  it('jedno wywołanie bierze co najwyżej jeden akt', async () => {
    const store = new FakeStore();
    store.actQueue = [act(), { ...act(), eli: 'DU/2026/1657' }];
    const outcomes = await processQueueOnce(makeDeps(store).deps);
    expect(outcomes.map((o) => o.id)).toEqual(['DU/2026/1656']);
    expect(store.actQueue).toHaveLength(1);
  });

  it('pusta kolejka nic nie robi', async () => {
    expect(await processQueueOnce(makeDeps(new FakeStore()).deps)).toEqual([]);
  });
});
