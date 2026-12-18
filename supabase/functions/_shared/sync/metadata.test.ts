import { describe, expect, it } from 'vitest';
import type { EliClient } from '../eli/client.ts';
import { loadEliSample, loadSeedTopics } from '../eli/test-helpers.ts';
import type { ActReferenceRow, ActRow, EliAct } from '../eli/types.ts';
import type { SejmClient } from '../sejm/client.ts';
import { loadProcess } from '../sejm/fixtures.test-helpers.ts';
import type { ProcessRow, ProcessStageRow } from '../sejm/map.ts';
import type { ProcessHeader } from '../sejm/types.ts';
import {
  computeSince,
  FIRST_RUN_DAYS,
  forEachLimited,
  type RunResult,
  SINCE_MARGIN_MS,
  type SyncJob,
  type SyncStore,
  syncActs,
  syncProcesses,
} from './metadata.ts';

class FakeStore implements SyncStore {
  lastSuccess = new Map<SyncJob, Date>();
  runs: { job: SyncJob; since: Date; result?: RunResult }[] = [];
  acts = new Map<string, { act: ActRow; refs: ActReferenceRow[] }>();
  keywordTopics = new Map<string, string[]>();
  processes = new Map<string, { process: ProcessRow; stages: ProcessStageRow[] | null }>();

  async getLastSuccess(job: SyncJob) {
    return this.lastSuccess.get(job) ?? null;
  }
  async setLastSuccess(job: SyncJob, at: Date) {
    this.lastSuccess.set(job, at);
  }
  async startRun(job: SyncJob, since: Date) {
    this.runs.push({ job, since });
    return this.runs.length - 1;
  }
  async finishRun(runId: number, result: RunResult) {
    this.runs[runId]!.result = result;
  }
  async getTopicKeywords() {
    return loadSeedTopics();
  }
  async upsertAct(act: ActRow, refs: ActReferenceRow[]) {
    this.acts.set(act.eli, { act, refs });
  }
  async setKeywordTopics(eli: string, topics: string[]) {
    this.keywordTopics.set(eli, topics);
  }
  processTopics = new Map<string, string[]>();
  async setProcessTopics(term: number, number: string, topics: string[]) {
    this.processTopics.set(`${term}/${number}`, topics);
  }
  async upsertProcess(process: ProcessRow, stages: ProcessStageRow[] | null) {
    this.processes.set(`${process.term}/${process.number}`, { process, stages });
  }
}

const NOW = new Date('2026-12-17T05:00:00Z');

describe('computeSince', () => {
  it('odejmuje margines od ostatniego sukcesu', () => {
    const last = new Date('2026-12-16T05:00:00Z');
    expect(computeSince(last, NOW).getTime()).toBe(last.getTime() - SINCE_MARGIN_MS);
  });

  it('przy pierwszym uruchomieniu cofa się o kilka dni', () => {
    expect(NOW.getTime() - computeSince(null, NOW).getTime()).toBe(FIRST_RUN_DAYS * 86_400_000);
  });
});

describe('forEachLimited', () => {
  it('nie przekracza limitu równoległości i zbiera błędy', async () => {
    let active = 0;
    let peak = 0;
    const failures = await forEachLimited([1, 2, 3, 4, 5, 6], 2, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      if (n % 3 === 0) throw new Error(`zła ${n}`);
    });
    expect(peak).toBe(2);
    expect(failures.map((f) => f.item).sort()).toEqual([3, 6]);
  });

  it('pusta lista nie wywołuje funkcji', async () => {
    expect(await forEachLimited([], 4, async () => { throw new Error('nie powinno'); })).toEqual([]);
  });
});

function fakeEli(details: EliAct[], changes: Partial<EliAct>[], failOn: string[] = []): EliClient {
  const byEli = new Map(details.map((d) => [d.ELI, d]));
  return {
    getChanges: async () => changes as EliAct[],
    getAct: async (eli: string) => {
      if (failOn.includes(eli)) throw new Error('HTTP 503');
      const d = byEli.get(eli);
      if (!d) throw new Error(`brak próbki ${eli}`);
      return d;
    },
  } as unknown as EliClient;
}

describe('syncActs', () => {
  const kp = loadEliSample('act_DU_2024_1562.json');

  it('zapisuje akty DU ze szczegółami, pomija MP i przesuwa stan', async () => {
    const store = new FakeStore();
    const eli = fakeEli([kp], [
      { ELI: kp.ELI, publisher: 'DU' },
      { ELI: 'MP/2026/1', publisher: 'MP' },
    ]);
    const result = await syncActs(eli, { store, now: () => NOW });

    expect(result.status).toBe('ok');
    expect(result.stats).toMatchObject({ changes: 2, du: 1, saved: 1, failed: 0 });
    expect([...store.acts.keys()]).toEqual([kp.ELI]);
    expect(store.acts.get(kp.ELI)!.act.fetched_at).toBe(NOW.toISOString());
    expect(store.keywordTopics.has(kp.ELI)).toBe(true);
    expect(store.lastSuccess.get('eli-acts')).toEqual(NOW);
    expect(store.runs[0]!.since.getTime()).toBe(NOW.getTime() - FIRST_RUN_DAYS * 86_400_000);
  });

  it('błąd jednego aktu daje status partial i nie przesuwa stanu', async () => {
    const store = new FakeStore();
    const prev = new Date('2026-12-16T05:00:00Z');
    store.lastSuccess.set('eli-acts', prev);
    const eli = fakeEli([kp], [
      { ELI: kp.ELI, publisher: 'DU' },
      { ELI: 'DU/2026/9999', publisher: 'DU' },
    ], ['DU/2026/9999']);
    const result = await syncActs(eli, { store, now: () => NOW });

    expect(result.status).toBe('partial');
    expect(result.errors).toEqual([{ item: 'DU/2026/9999', message: 'HTTP 503' }]);
    expect(store.acts.size).toBe(1);
    expect(store.lastSuccess.get('eli-acts')).toEqual(prev);
    expect(store.runs[0]!.since.getTime()).toBe(prev.getTime() - SINCE_MARGIN_MS);
    expect(store.runs[0]!.result?.status).toBe('partial');
  });

  it('błąd listy zmian daje status failed i loguje uruchomienie', async () => {
    const store = new FakeStore();
    const eli = { getChanges: async () => { throw new Error('timeout'); } } as unknown as EliClient;
    const result = await syncActs(eli, { store, now: () => NOW });

    expect(result.status).toBe('failed');
    expect(result.errors[0]!.message).toBe('timeout');
    expect(store.runs[0]!.result?.status).toBe('failed');
    expect(store.lastSuccess.has('eli-acts')).toBe(false);
  });
});

describe('syncProcesses', () => {
  const details = loadProcess('2557');

  const { stages: _stages, ...header } = details;
  const pendingHeader: ProcessHeader = { ...header, number: '9999', passed: false };

  function fakeSejm(missing: string[] = []): SejmClient {
    return {
      getCurrentTerm: async () => ({ num: 10 }),
      getProcessesModifiedSince: async () => [header, pendingHeader],
      getProcess: async (_term: number, number: string) => (missing.includes(number) ? null : details),
    } as unknown as SejmClient;
  }

  it('zapisuje procesy z etapami', async () => {
    const store = new FakeStore();
    const result = await syncProcesses(fakeSejm(), { store, now: () => NOW });

    expect(result.status).toBe('ok');
    const saved = store.processes.get(`10/${details.number}`)!;
    expect(saved.stages!.length).toBeGreaterThan(0);
    expect(saved.process.current_step).toBeDefined();
    expect(store.processTopics.has(`10/${details.number}`)).toBe(true);
    expect(store.lastSuccess.get('sejm-processes')).toEqual(NOW);
  });

  it('proces bez szczegółów zapisuje z listy, bez etapów', async () => {
    const store = new FakeStore();
    const result = await syncProcesses(fakeSejm(['9999']), { store, now: () => NOW });

    expect(result.status).toBe('ok');
    expect(result.stats.missingDetails).toBe(1);
    const saved = store.processes.get('10/9999')!;
    expect(saved.stages).toBeNull();
    // z samej listy nie wiemy, na jakim etapie jest proces – baza zachowa poprzednią wartość
    expect('current_step' in saved.process).toBe(false);
  });
});
