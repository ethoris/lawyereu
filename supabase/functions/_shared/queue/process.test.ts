import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { extractText } from 'unpdf';
import { describe, expect, it, vi } from 'vitest';
import type { SummaryInput, SummaryResult } from '../ai/summarize.ts';
import type { EliClient } from '../eli/client.ts';
import type { EliAct } from '../eli/types.ts';
import { CLEANER_VERSION } from '../text/clean.ts';
import { EXTRACTOR, type ExtractTextFn } from '../text/extract.ts';
import {
  mergeTopics,
  PermanentError,
  processAct,
  processProcess,
  processQueueOnce,
  type ItemOutcome,
  type QueueDeps,
  type QueuedAct,
  type QueuedProcess,
  type QueueStore,
  type SourceFileInput,
  type SourceTextInput,
  type SummaryUpdate,
} from './process.ts';

const PDF_1656 = new Uint8Array(readFileSync(resolve(__dirname, '../../../../data/samples/eli/act_DU_2026_1656.pdf')));

class FakeStore implements QueueStore {
  actQueue: QueuedAct[] = [];
  processQueue: QueuedProcess[] = [];
  files: SourceFileInput[] = [];
  texts: SourceTextInput[] = [];
  completed = new Map<string, SummaryUpdate>();
  statuses = new Map<string, { status: string; error: string }>();

  async claimNextAct() {
    return this.actQueue.shift() ?? null;
  }
  async claimNextProcess() {
    return this.processQueue.shift() ?? null;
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
  async completeAct(eli: string, update: SummaryUpdate) {
    this.completed.set(eli, update);
  }
  async completeProcess(term: number, number: string, update: SummaryUpdate) {
    this.completed.set(`${term}/${number}`, update);
  }
  async setActStatus(eli: string, status: string, error: string) {
    this.statuses.set(eli, { status, error });
  }
  async setProcessStatus(term: number, number: string, status: string, error: string) {
    this.statuses.set(`${term}/${number}`, { status, error });
  }
  summariesToday = 0;
  async countSummariesSince(_since: Date) {
    return this.summariesToday;
  }
}

const fakeResult = (topics: string[] = ['rodzina']): SummaryResult => ({
  summary: 'Ustawa zmienia zasady.',
  key_changes: ['zmiana A'],
  affected: ['obywatele'],
  topics,
  model: 'claude-haiku-5-5',
  promptVersion: 'summary-v1',
  inputTruncated: false,
  usage: { inputTokens: 1000, outputTokens: 100, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 },
});

const act = (texts: EliAct['texts'] = [{ type: 'O', fileName: 'D20261656.pdf' }]): QueuedAct => ({
  eli: 'DU/2026/1656',
  title: 'Ustawa o zmianie ustawy o ewidencji ludności',
  type: 'Ustawa',
  entry_into_force: '2027-01-01',
  topics: ['podatki'],
  topics_source: 'keywords',
  raw: { ELI: 'DU/2026/1656', texts } as EliAct,
});

function makeDeps(store: FakeStore, overrides: Partial<QueueDeps> = {}) {
  const summarize = vi.fn(async (_input: SummaryInput) => fakeResult());
  const downloadText = vi.fn(async () => PDF_1656);
  const deps: QueueDeps = {
    store,
    eli: { downloadText } as unknown as EliClient,
    extractText,
    summarize,
    sha256: async (b) => createHash('sha256').update(b).digest('hex'),
    now: () => new Date('2026-12-17T06:00:00Z'),
    ...overrides,
  };
  return { deps, summarize, downloadText };
}

describe('mergeTopics', () => {
  it('dokłada tematy AI do słów kluczowych', () => {
    expect(mergeTopics(['podatki'], 'keywords', ['rodzina', 'podatki'])).toEqual({
      topics: ['podatki', 'rodzina'],
      topics_source: 'ai',
    });
  });
  it('nie rusza tematów ustawionych ręcznie', () => {
    expect(mergeTopics(['praca'], 'manual', ['rodzina'])).toEqual({ topics: ['praca'], topics_source: 'manual' });
  });
  it('pusta odpowiedź AI zostawia słowa kluczowe', () => {
    expect(mergeTopics(['praca'], 'keywords', [])).toEqual({ topics: ['praca'], topics_source: 'keywords' });
    expect(mergeTopics([], null, [])).toEqual({ topics: [], topics_source: null });
  });
});

describe('processAct', () => {
  it('pobiera PDF, zapisuje plik i tekst, streszcza z treści', async () => {
    const store = new FakeStore();
    const { deps, summarize } = makeDeps(store);
    const out = await processAct(act(), deps);

    expect(out).toEqual({ kind: 'act', id: 'DU/2026/1656', status: 'done', input: 'text' });
    expect(store.files).toHaveLength(1);
    expect(store.files[0]).toMatchObject({
      text_type: 'O',
      content_type: 'application/pdf',
      size_bytes: PDF_1656.length,
      source_url: 'https://api.sejm.gov.pl/eli/acts/DU/2026/1656/text/O/D20261656.pdf',
    });
    expect(store.texts[0]).toMatchObject({ extractor: EXTRACTOR, cleaner_version: CLEANER_VERSION });
    expect(store.texts[0]!.clean_text).toContain('Art. 1.');

    const input = summarize.mock.calls[0]![0];
    expect(input.text).toBe(store.texts[0]!.clean_text);
    expect(input.entryIntoForce).toBe('2027-01-01');

    const update = store.completed.get('DU/2026/1656')!;
    expect(update.topics).toEqual(['podatki', 'rodzina']);
    expect(update.summary_details.input).toBe('text');
    expect(update.summary_generated_at).toBe('2026-12-17T06:00:00.000Z');
  });

  it('przy ponownej próbie bierze zapisany tekst zamiast wyciągać go jeszcze raz', async () => {
    const store = new FakeStore();
    const failing = vi.fn(async () => { throw new Error('529 overloaded'); });
    const first = await processAct(act(), makeDeps(store, { summarize: failing }).deps);
    expect(first.status).toBe('failed');
    expect(store.statuses.get('DU/2026/1656')).toEqual({ status: 'failed', error: '529 overloaded' });

    const extract = vi.fn<ExtractTextFn>((data, opts) => extractText(data, opts));
    const second = await processAct(act(), makeDeps(store, { extractText: extract }).deps);
    expect(second.status).toBe('done');
    expect(extract).not.toHaveBeenCalled();
    expect(store.files).toHaveLength(1);
    expect(store.texts).toHaveLength(1);
  });

  it('za duży PDF zapisuje plik i odkłada akt (deferred)', async () => {
    const store = new FakeStore();
    const { deps, summarize } = makeDeps(store, { maxPdfBytes: 1000 });
    const out = await processAct(act(), deps);

    expect(out.status).toBe('deferred');
    expect(store.files).toHaveLength(1);
    expect(store.texts).toHaveLength(0);
    expect(summarize).not.toHaveBeenCalled();
    expect(store.statuses.get('DU/2026/1656')!.status).toBe('deferred');
  });

  it('akt bez pliku streszcza z tytułu', async () => {
    const store = new FakeStore();
    const { deps, summarize, downloadText } = makeDeps(store);
    const out = await processAct(act([]), deps);

    expect(out).toMatchObject({ status: 'done', input: 'title' });
    expect(downloadText).not.toHaveBeenCalled();
    expect(summarize.mock.calls[0]![0].text).toBeNull();
  });

  it('obwieszczenie o tekście jednolitym pomija bez pobierania', async () => {
    const store = new FakeStore();
    const { deps, summarize, downloadText } = makeDeps(store);
    const tj = { ...act(), title: 'Obwieszczenie Marszałka Sejmu RP z dnia 1 grudnia 2026 r. w sprawie ogłoszenia jednolitego tekstu ustawy – Kodeks pracy' };
    const out = await processAct(tj, deps);
    expect(out.status).toBe('skipped');
    expect(downloadText).not.toHaveBeenCalled();
    expect(summarize).not.toHaveBeenCalled();
  });

  it('odmowa modelu (PermanentError) kończy się skipped, bez ponowień', async () => {
    const store = new FakeStore();
    const refuse = vi.fn(async () => { throw new PermanentError('odmowa'); });
    const out = await processAct(act(), makeDeps(store, { summarize: refuse }).deps);
    expect(out.status).toBe('skipped');
    expect(store.statuses.get('DU/2026/1656')!.status).toBe('skipped');
  });
});

describe('processProcess i processQueueOnce', () => {
  const proc: QueuedProcess = {
    term: 10,
    number: '2557',
    title: 'Rządowy projekt ustawy o zmianie ustawy – Kodeks pracy',
    document_type: 'projekt ustawy',
    topics: [],
    topics_source: null,
  };

  it('streszcza projekt z tytułu', async () => {
    const store = new FakeStore();
    const { deps, summarize } = makeDeps(store);
    const out = await processProcess(proc, deps);
    expect(out).toEqual({ kind: 'process', id: '10/2557', status: 'done', input: 'title' });
    expect(summarize.mock.calls[0]![0]).toMatchObject({ kind: 'process', text: null });
    expect(store.completed.get('10/2557')!.topics).toEqual(['rodzina']);
  });

  it('jedno wywołanie bierze co najwyżej jeden akt i jeden projekt', async () => {
    const store = new FakeStore();
    store.actQueue = [act(), { ...act(), eli: 'DU/2026/1657' }];
    store.processQueue = [proc];
    const outcomes = await processQueueOnce(makeDeps(store).deps);
    expect((outcomes as ItemOutcome[]).map((o) => o.id)).toEqual(['DU/2026/1656', '10/2557']);
    expect(store.actQueue).toHaveLength(1);
  });

  it('po przekroczeniu dziennego limitu nie bierze nic z kolejki', async () => {
    const store = new FakeStore();
    store.actQueue = [act()];
    store.summariesToday = 5;
    expect(await processQueueOnce(makeDeps(store, { dailySummaryLimit: 5 }).deps)).toBe('daily-limit');
    expect(store.actQueue).toHaveLength(1);
  });

  it('pusta kolejka nic nie robi', async () => {
    expect(await processQueueOnce(makeDeps(new FakeStore()).deps)).toEqual([]);
  });
});
