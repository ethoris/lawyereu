// Interfejs warstwy danych. Dwie implementacje: Supabase (produkcja) i mock (dane z data/samples/).
// Ekrany korzystają wyłącznie z tego interfejsu (przez useRepository()).

import type { ActCodeAmendment,
  Act,
  ActReference,
  ActText,
  CodeAmendment,
  CodeArticle,
  CodeExplanation,
  CodeSearchHit,
  CodeListItem,
  CodeToc,
  EuCasePage,
  EuCaseQuery,
  IsoDate,
  LawAct,
  LawActListItem,
  LawCaseLawPage,
  LawCaseLawQuery,
  LawSearchQuery,
  LawTextResult,
  NotificationLogEntry,
  Process,
  ProcessStage,
  Topic,
  WatchedItems,
  WatchedLawInfo,
} from './types';

export interface Page {
  limit: number;
  offset: number;
}

export interface ActListQuery extends Partial<Page> {
  /** Slug tematu (acts.topics zawiera slug). */
  topic?: string | null;
  /** Którykolwiek z tematów (acts.topics && topics) – „Twoje tematy” w Moim radarze. */
  anyTopics?: readonly string[];
  /** Tylko akty ogłoszone w Dz.U. od tej daty (promulgation_date >= since). */
  publishedSince?: IsoDate;
}

export interface BillListQuery extends Partial<Page> {
  topic?: string | null;
  /** Którykolwiek z tematów (processes.topics && topics). */
  anyTopics?: readonly string[];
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

/** Rozmiar strony orzecznictwa (funkcja law-case-law: pageSize=10). */
export const CASE_LAW_PAGE_SIZE = 10;
/** Rozmiar strony orzeczeń TSUE (RPC eu_case_law). */
export const EU_CASES_PAGE_SIZE = 10;

export interface NewEuActsQuery {
  /** Akty z którymkolwiek z tematów. */
  topics: readonly string[];
  /** Akty wydane od tej daty (announcement_date >= since). */
  since: IsoDate;
  limit: number;
}

export interface Repository {
  readonly kind: 'supabase' | 'mock';

  listTopics(): Promise<Topic[]>;

  /** „Weszło”: najnowsze akty DU (wg daty ogłoszenia malejąco). */
  listActs(query?: ActListQuery): Promise<Act[]>;
  /** Kandydaci do „wchodzą w życie w ciągu N dni” (dokładne daty liczy lib/entries). */
  listUpcomingActs(query: UpcomingQuery): Promise<Act[]>;
  getAct(eli: string): Promise<Act | null>;
  /** Tekst aktu odczytany z PDF (RPC act_text); null – tekst jeszcze nie pobrany. */
  getActText(eli: string): Promise<ActText | null>;
  /** Powiązania aktu z innymi aktami (np. „Akty zmienione”). */
  listActReferences(eli: string): Promise<ActReference[]>;
  /** Projekty, z których powstał akt (processes.eli = eli). */
  listProcessesForAct(eli: string): Promise<Process[]>;

  /** „W drodze”: projekty ustaw (wg change_date malejąco). */
  listBills(query?: BillListQuery): Promise<Process[]>;
  getProcess(term: number, number: string): Promise<Process | null>;
  listProcessStages(term: number, number: string): Promise<ProcessStage[]>;

  /** Akty o podanych ELI (kolejność dowolna; brakujących nie ma w wyniku). */
  getActsByElis(elis: readonly string[]): Promise<Act[]>;
  /** Projekty o podanych kluczach (kolejność dowolna). */
  getProcessesByKeys(keys: readonly ProcessKey[]): Promise<Process[]>;

  // --- Kodeksy ---

  /** Lista kodeksów (kolejność sort_order) z bieżącym tekstem jednolitym i datą pobrania. */
  listCodes(): Promise<CodeListItem[]>;
  /** Spis treści bieżącej wersji (nagłówki + artykuły z początkiem tekstu); null – nieznany kodeks. */
  getCodeToc(codeEli: string): Promise<CodeToc | null>;
  /** Artykuł (ścieżka bez wariantu, np. 'art=22^1') z brzmieniem przyszłym, nagłówkami i sąsiadami. */
  getCodeArticle(codeEli: string, articlePath: string): Promise<CodeArticle | null>;
  /** Wyszukiwanie po tekście (artykuły i nagłówki zawierające wszystkie słowa), w kolejności tekstu. */
  searchCode(codeEli: string, query: string, limit?: number): Promise<CodeSearchHit[]>;
  /** Objaśnienia oficjalne i orzecznictwo dla artykułu (i jego części). */
  listArticleExplanations(codeEli: string, articlePath: string): Promise<CodeExplanation[]>;
  /**
   * Akty zmieniające kodeks po bieżącym tekście jednolitym (RPC code_amendments), od najwcześniej wchodzących
   * w życie (bez daty – na końcu). Pusta tablica – brak zmian albo nieznany kodeks.
   */
  listCodeAmendments(codeEli: string): Promise<CodeAmendment[]>;
  /** Kodeksy zmieniane przez dany akt (tabela code_amendments) – tytuł i daty aktu spoza „Weszło”. */
  listAmendmentsByAct(actEli: string): Promise<ActCodeAmendment[]>;

  // --- Prawo: katalog obowiązujących aktów DU (docs/decyzje/002-cale-prawo.md) ---

  /**
   * RPC search_law: każde słowo zapytania w tytule; bez zapytania – Konstytucja, kodeksy, potem akty wg daty
   * ogłoszenia malejąco. Domyślnie tylko akty bazowe (kinds = ['base']).
   */
  searchLaw(query: LawSearchQuery): Promise<LawActListItem[]>;
  /** RPC law_act; null – aktu nie ma w katalogu (np. uchylony, objęty tekstem jednolitym, obwieszczenie). */
  getLawAct(eli: string): Promise<LawAct | null>;
  /** Tekst z bazy (RPC law_text), a gdy go nie ma – funkcja law-text (pobiera albo odkłada duży PDF). */
  getLawText(eli: string): Promise<LawTextResult>;
  /** Orzeczenia z SAOS do aktu (funkcja law-case-law, 10 na stronę, od najnowszych). */
  listLawCaseLaw(eli: string, query?: LawCaseLawQuery): Promise<LawCaseLawPage>;
  /** Orzeczenia TSUE do aktu UE (RPC eu_case_law), od najnowszych. */
  listEuCases(eli: string, query?: EuCaseQuery): Promise<EuCasePage>;
  /** Nowe akty UE (także zmieniające) z podanych tematów, od najnowszych – „Mój radar”. */
  listNewEuActs(query: NewEuActsQuery): Promise<LawActListItem[]>;
  /** Tytuły aktów z katalogu „Prawo” (law_acts) – obserwowane i historia powiadomień. Brakujących nie ma w wyniku. */
  getLawTitles(elis: readonly string[]): Promise<(WatchedLawInfo & { eli: string })[]>;

  // --- Dane użytkownika (sesja anonimowa; w trybie mock – w pamięci) ---

  /** Slugi tematów wybranych przez użytkownika (user_topics). */
  listMyTopics(): Promise<string[]>;
  setTopicFollowed(slug: string, followed: boolean): Promise<void>;
  /** Obserwowane akty i projekty, od ostatnio dodanych. */
  listWatched(): Promise<WatchedItems>;
  setActWatched(eli: string, watched: boolean): Promise<void>;
  setProcessWatched(term: number, number: string, watched: boolean): Promise<void>;
  /** RPC register_push_token – po zalogowaniu i przy każdym starcie, gdy powiadomienia są włączone. */
  registerPushToken(token: string, platform: 'android' | 'ios'): Promise<void>;
  /** Wyrejestrowanie: token tego urządzenia albo (null) wszystkie tokeny użytkownika. */
  unregisterPushToken(token: string | null): Promise<void>;
  /** Historia powiadomień (notification_log), od najnowszych. */
  listNotificationLog(page?: Partial<Page>): Promise<NotificationLogEntry[]>;
  /** RPC delete_my_data – usuwa konto anonimowe i wszystkie dane użytkownika (kaskady w bazie). */
  deleteMyData(): Promise<void>;
}

export interface ProcessKey {
  term: number;
  number: string;
}
