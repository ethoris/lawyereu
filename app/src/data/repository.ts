// Interfejs warstwy danych. Dwie implementacje: Supabase (produkcja) i mock (dane z data/samples/).
// Ekrany korzystają wyłącznie z tego interfejsu (przez useRepository()).

import type { Act, ActReference, IsoDate, Process, ProcessStage, Topic } from './types';

export interface Page {
  limit: number;
  offset: number;
}

export interface ActListQuery extends Partial<Page> {
  /** Slug tematu (acts.topics zawiera slug). */
  topic?: string | null;
  /** Tylko akty ogłoszone w Dz.U. od tej daty (promulgation_date >= since). */
  publishedSince?: IsoDate;
}

export interface BillListQuery extends Partial<Page> {
  topic?: string | null;
  /** Tylko projekty zmienione od tej chwili (change_date >= since, ISO timestamp). */
  changedSince?: string;
}

export interface UpcomingQuery {
  from: IsoDate;
  to: IsoDate;
  /**
   * Akty z etapowymi datami wejścia w życie ogłoszone od tej daty też trafiają do wyniku
   * (data główna może być w przeszłości, a etap w oknie) – filtrowanie dat robi lib/entries.
   */
  stagedPublishedSince: IsoDate;
  topic?: string | null;
}

/** Akty pokazywane w „Weszło”: Dziennik Ustaw bez obwieszczeń (teksty jednolite niczego nie zmieniają). */
export const WESZLO_PUBLISHER = 'DU';
export const WESZLO_EXCLUDED_TYPES: readonly string[] = ['Obwieszczenie'];

/** Projekty w „W drodze”: tylko projekty ustaw. */
export const BILL_DOCUMENT_TYPE = 'BILL';

export const DEFAULT_PAGE_SIZE = 30;

export interface Repository {
  readonly kind: 'supabase' | 'mock';

  listTopics(): Promise<Topic[]>;

  /** „Weszło”: najnowsze akty DU (wg daty ogłoszenia malejąco). */
  listActs(query?: ActListQuery): Promise<Act[]>;
  /** Kandydaci do „wchodzą w życie w ciągu N dni” (dokładne daty liczy lib/entries). */
  listUpcomingActs(query: UpcomingQuery): Promise<Act[]>;
  getAct(eli: string): Promise<Act | null>;
  /** Powiązania aktu z innymi aktami (np. „Akty zmienione”). */
  listActReferences(eli: string): Promise<ActReference[]>;
  /** Projekty, z których powstał akt (processes.eli = eli). */
  listProcessesForAct(eli: string): Promise<Process[]>;

  /** „W drodze”: projekty ustaw (wg change_date malejąco). */
  listBills(query?: BillListQuery): Promise<Process[]>;
  getProcess(term: number, number: string): Promise<Process | null>;
  listProcessStages(term: number, number: string): Promise<ProcessStage[]>;
}
