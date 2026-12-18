// Zadanie dzienne, część 1: metadane aktów (ELI) i procesów legislacyjnych (Sejm).
// Tylko JSON-y z API – lekkie dla limitu CPU Edge Functions. Treść (PDF → tekst)
// robi osobna kolejka (process-queue), po jednej pozycji na wywołanie.

import type { EliClient } from '../eli/client.ts';
import { actToRow, assignTopicsByKeywords, referencesToRows, topicKeywords } from '../eli/map.ts';
import type { ActReferenceRow, ActRow, TopicKeywords } from '../eli/types.ts';
import type { ProcessHeader } from '../sejm/types.ts';
import type { SejmClient } from '../sejm/client.ts';
import { assignTopicsByText } from '../topics.ts';
import { processToRow, stagesToRows, type ProcessRow, type ProcessStageRow } from '../sejm/map.ts';

export type SyncJob = 'eli-acts' | 'sejm-processes';

/** Dostęp do bazy potrzebny synchronizacji – implementacja w supabase-store.ts, w testach atrapa. */
export interface SyncStore {
  getLastSuccess(job: SyncJob): Promise<Date | null>;
  setLastSuccess(job: SyncJob, at: Date): Promise<void>;
  startRun(job: SyncJob, since: Date): Promise<number>;
  finishRun(runId: number, result: RunResult): Promise<void>;
  getTopicKeywords(): Promise<TopicKeywords[]>;
  upsertAct(act: ActRow, refs: ActReferenceRow[]): Promise<void>;
  /** Ustawia tematy aktu (słowa kluczowe / wzorce), o ile nie ustawił ich człowiek (topics_source 'manual'). */
  setKeywordTopics(eli: string, topics: string[]): Promise<void>;
  /** Ustawia tematy projektu (wzorce w tytule i opisie), o ile nie ustawił ich człowiek. */
  setProcessTopics(term: number, number: string, topics: string[]): Promise<void>;
  upsertProcess(process: ProcessRow, stages: ProcessStageRow[] | null): Promise<void>;
}

export interface RunResult {
  status: 'ok' | 'partial' | 'failed';
  stats: Record<string, number>;
  errors: { item: string; message: string }[];
}

export interface SyncDeps {
  store: SyncStore;
  now?: () => Date;
  /** Ile równoległych zapytań do API (domyślnie 4 – API Sejmu jest darmowe, nie przeciążamy go). */
  concurrency?: number;
  log?: (msg: string) => void;
}

/** Zapas odejmowany od ostatniego udanego uruchomienia: porównanie w API jest ostre, a zegary różne. */
export const SINCE_MARGIN_MS = 2 * 60 * 60 * 1000;
/** Pierwsze uruchomienie (brak stanu): ile dni wstecz. */
export const FIRST_RUN_DAYS = 3;

export function computeSince(lastSuccess: Date | null, now: Date): Date {
  if (lastSuccess) return new Date(lastSuccess.getTime() - SINCE_MARGIN_MS);
  return new Date(now.getTime() - FIRST_RUN_DAYS * 24 * 60 * 60 * 1000);
}

const topicPatterns = (topics: readonly TopicKeywords[]) =>
  topics.map((t) => ({ slug: t.slug, title_patterns: t.title_patterns ?? [] }));

const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Wykonuje zadania z ograniczoną równoległością; błąd jednego nie przerywa reszty. */
export async function forEachLimited<T>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<{ item: T; error: unknown }[]> {
  const failures: { item: T; error: unknown }[] = [];
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++]!;
      try {
        await fn(item);
      } catch (error) {
        failures.push({ item, error });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return failures;
}

/**
 * Wspólny szkielet: wylicz since → pobierz → zapisz → zaloguj. Stan (last_success) przesuwamy
 * tylko przy pełnym sukcesie – nieudane pozycje wrócą w kolejnym uruchomieniu (zapis jest idempotentny).
 */
async function runJob(
  job: SyncJob,
  deps: SyncDeps,
  body: (since: Date) => Promise<{ stats: Record<string, number>; errors: RunResult['errors'] }>,
): Promise<RunResult> {
  const now = (deps.now ?? (() => new Date()))();
  const since = computeSince(await deps.store.getLastSuccess(job), now);
  const runId = await deps.store.startRun(job, since);
  let result: RunResult;
  try {
    const { stats, errors } = await body(since);
    result = { status: errors.length === 0 ? 'ok' : 'partial', stats, errors };
  } catch (e) {
    result = { status: 'failed', stats: {}, errors: [{ item: job, message: errorMessage(e) }] };
  }
  await deps.store.finishRun(runId, result);
  if (result.status === 'ok') await deps.store.setLastSuccess(job, now);
  deps.log?.(`${job}: ${result.status} ${JSON.stringify(result.stats)}`);
  return result;
}

export async function syncActs(eli: EliClient, deps: SyncDeps): Promise<RunResult> {
  return runJob('eli-acts', deps, async (since) => {
    const changes = await eli.getChanges(since);
    // Monitor Polski pomijamy – aplikacja śledzi Dziennik Ustaw.
    const du = changes.filter((a) => a.publisher === 'DU');
    const topics = await deps.store.getTopicKeywords();
    const fetchedAt = (deps.now ?? (() => new Date()))();

    const failures = await forEachLimited(du, deps.concurrency ?? 4, async (change) => {
      // Lista zmian nie ma references/keywords – zawsze pobieramy szczegóły.
      const detail = await eli.getAct(change.ELI);
      await deps.store.upsertAct(actToRow(detail, fetchedAt), referencesToRows(detail));
      // Najpierw słowa kluczowe ISAP; gdy nic nie trafiły (lub ich jeszcze nie ma) – wzorce w tytule.
      const byKeywords = assignTopicsByKeywords(topicKeywords(detail), topics);
      const assigned = byKeywords.length > 0 ? byKeywords : assignTopicsByText(detail.title, topicPatterns(topics));
      await deps.store.setKeywordTopics(detail.ELI, assigned);
    });

    return {
      stats: { changes: changes.length, du: du.length, saved: du.length - failures.length, failed: failures.length },
      errors: failures.map((f) => ({ item: f.item.ELI, message: errorMessage(f.error) })),
    };
  });
}

export async function syncProcesses(sejm: SejmClient, deps: SyncDeps): Promise<RunResult> {
  return runJob('sejm-processes', deps, async (since) => {
    const term = await sejm.getCurrentTerm();
    const headers = await sejm.getProcessesModifiedSince(term.num, since);
    const patterns = topicPatterns(await deps.store.getTopicKeywords());
    const processTopics = (p: ProcessHeader) =>
      assignTopicsByText([p.title, p.titleFinal, p.description].filter(Boolean).join('\n'), patterns);
    const fetchedAt = (deps.now ?? (() => new Date()))();
    let missing = 0;

    const failures = await forEachLimited(headers, deps.concurrency ?? 4, async (header) => {
      const details = await sejm.getProcess(term.num, header.number);
      if (!details) {
        // Zniknął między listą a szczegółami – zapisz to, co wiemy z listy (bez etapów).
        missing++;
        await deps.store.upsertProcess(processToRow(header, { fetchedAt }), null);
        await deps.store.setProcessTopics(term.num, header.number, processTopics(header));
        return;
      }
      await deps.store.upsertProcess(processToRow(details, { fetchedAt }), stagesToRows(details));
      await deps.store.setProcessTopics(term.num, details.number, processTopics(details));
    });

    return {
      stats: {
        term: term.num,
        modified: headers.length,
        saved: headers.length - failures.length,
        missingDetails: missing,
        failed: failures.length,
      },
      errors: failures.map((f) => ({ item: `${term.num}/${f.item.number}`, message: errorMessage(f.error) })),
    };
  });
}
