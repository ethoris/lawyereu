// Repozytorium na danych przykładowych (src/data/mock/fixtures/*.json – wygenerowane z data/samples/
// przez scripts/build-mock-fixtures.mts). Zachowuje się jak SupabaseRepository: te same filtry i kolejność.

import {
  BILL_DOCUMENT_TYPE,
  DEFAULT_PAGE_SIZE,
  WESZLO_EXCLUDED_TYPES,
  WESZLO_PUBLISHER,
  type ActListQuery,
  type BillListQuery,
  type Repository,
  type UpcomingQuery,
} from '../repository';
import type { Act, ActReference, Process, ProcessStage, Topic } from '../types';
import { fixtures, type Fixtures } from './fixtures';

const byPublishedDesc = (a: Act, b: Act): number =>
  (b.promulgation_date ?? '').localeCompare(a.promulgation_date ?? '') || b.year - a.year || b.position - a.position;

const byChangeDesc = (a: Process, b: Process): number => (b.change_date ?? '').localeCompare(a.change_date ?? '');

const page = <T>(items: T[], q: { limit?: number; offset?: number } | undefined): T[] => {
  const offset = q?.offset ?? 0;
  return items.slice(offset, offset + (q?.limit ?? DEFAULT_PAGE_SIZE));
};

const hasTopic = (topics: readonly string[], topic: string | null | undefined): boolean => !topic || topics.includes(topic);

const isWeszloAct = (a: Act): boolean =>
  a.publisher === WESZLO_PUBLISHER && !WESZLO_EXCLUDED_TYPES.includes(a.type ?? '');

export class MockRepository implements Repository {
  readonly kind = 'mock' as const;

  constructor(
    private readonly data: Fixtures = fixtures,
    /** Sztuczne opóźnienie (ms), żeby w trybie mock było widać stany ładowania. */
    private readonly latencyMs = 0,
  ) {}

  private async delay<T>(value: T): Promise<T> {
    if (this.latencyMs > 0) await new Promise((r) => setTimeout(r, this.latencyMs));
    return value;
  }

  listTopics(): Promise<Topic[]> {
    return this.delay([...this.data.topics].sort((a, b) => a.sort_order - b.sort_order));
  }

  listActs(q?: ActListQuery): Promise<Act[]> {
    const since = q?.publishedSince;
    const items = this.data.acts
      .filter(isWeszloAct)
      .filter((a) => hasTopic(a.topics, q?.topic))
      .filter((a) => !since || (a.promulgation_date !== null && a.promulgation_date >= since))
      .sort(byPublishedDesc);
    return this.delay(page(items, q));
  }

  listUpcomingActs(q: UpcomingQuery): Promise<Act[]> {
    const items = this.data.acts
      .filter(isWeszloAct)
      .filter((a) => hasTopic(a.topics, q.topic))
      .filter(
        (a) =>
          (a.entry_into_force !== null && a.entry_into_force >= q.from && a.entry_into_force <= q.to) ||
          (a.staged_entry_dates.length > 0 &&
            a.promulgation_date !== null &&
            a.promulgation_date >= q.stagedPublishedSince),
      )
      .sort(byPublishedDesc);
    return this.delay(items);
  }

  getAct(eli: string): Promise<Act | null> {
    return this.delay(this.data.acts.find((a) => a.eli === eli) ?? null);
  }

  listActReferences(eli: string): Promise<ActReference[]> {
    return this.delay(this.data.actReferences.filter((r) => r.from_eli === eli));
  }

  listProcessesForAct(eli: string): Promise<Process[]> {
    return this.delay(this.data.processes.filter((p) => p.eli === eli).sort(byChangeDesc));
  }

  listBills(q?: BillListQuery): Promise<Process[]> {
    const since = q?.changedSince;
    const items = this.data.processes
      .filter((p) => p.document_type_enum === BILL_DOCUMENT_TYPE)
      .filter((p) => hasTopic(p.topics, q?.topic))
      .filter((p) => !since || (p.change_date !== null && new Date(p.change_date) >= new Date(since)))
      .sort(byChangeDesc);
    return this.delay(page(items, q));
  }

  getProcess(term: number, number: string): Promise<Process | null> {
    return this.delay(this.data.processes.find((p) => p.term === term && p.number === number) ?? null);
  }

  listProcessStages(term: number, number: string): Promise<ProcessStage[]> {
    return this.delay(
      this.data.processStages.filter((s) => s.term === term && s.number === number).sort((a, b) => a.ordinal - b.ordinal),
    );
  }
}
