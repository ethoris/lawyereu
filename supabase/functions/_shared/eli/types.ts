import type { StagedEntryDate } from './entry-dates.ts';
// Typy odpowiedzi API ELI (https://api.sejm.gov.pl/eli).
// Wyprowadzone z prawdziwych próbek w data/samples/eli/ (pobrane 2026-12-17) i openapi.json.
// Pole jest opcjonalne, jeśli w którejkolwiek próbce go brakuje.

/** Typ pliku z tekstem aktu (`texts[].type`). */
export type EliTextType =
  | 'O' // oryginał (PDF z Dziennika)
  | 'I' // ten sam PDF co O (w próbkach zawsze ta sama nazwa pliku)
  | 'T' // tekst aktu ze strony ISAP (…L.pdf)
  | 'U' // tekst ujednolicony ISAP (…Lj.pdf) – uwzględnia zmiany po obwieszczeniu
  | 'H'; // HTML (text.html) – tylko akty do 2024 r.

export const ELI_TEXT_TYPES: readonly EliTextType[] = ['O', 'I', 'T', 'U', 'H'];

export type EliInForce = 'IN_FORCE' | 'NOT_IN_FORCE' | 'UNKNOWN';

/** Klucze `references` spotkane w próbkach. API może zwrócić też inne – dlatego `references` to Record<string, …>. */
export type EliReferenceType =
  | 'Akty uchylające'
  | 'Akty uchylone'
  | 'Akty uznane za uchylone'
  | 'Akty wykonawcze'
  | 'Akty zmienione'
  | 'Akty zmieniające'
  | 'Inf. o tekście jednolitym'
  | 'Nowelizacje po tekście jednolitym'
  | 'Odesłania'
  | 'Orzeczenie TK'
  | 'Podstawa prawna'
  | 'Podstawa prawna z art.'
  | 'Przepisy wprowadzające'
  | 'Sprostowanie'
  | 'Tekst jednolity dla aktu'
  | 'Uchylenia wynikające z';

export interface EliReference {
  /** ELI aktu powiązanego, np. 'DU/2026/1245'. */
  id: string;
  /** Np. 'art. 16 ust. 1' – tylko przy niektórych typach (np. 'Podstawa prawna z art.'). */
  art?: string;
  /** yyyy-MM-dd – np. data wejścia w życie zmiany / uchylenia. */
  date?: string;
}

export type EliReferences = Readonly<Partial<Record<EliReferenceType, readonly EliReference[]>>> &
  Readonly<Record<string, readonly EliReference[] | undefined>>;

export interface EliText {
  fileName: string;
  type: EliTextType;
}

export interface EliPrint {
  term: number;
  number: string;
  link: string;
  linkPrintAPI: string;
  linkProcessAPI: string;
}

export interface EliDirective {
  address: string;
  date: string;
  title: string;
}

/**
 * Akt – ten sam kształt zwracają: GET /eli/acts/{publisher}/{year}/{pos},
 * elementy `items` z /eli/changes/acts i z /eli/acts/search.
 */
export interface EliAct {
  /** Adres publikacji, np. 'WDU20260001245' (używany przez ISAP). */
  address: string;
  /** ELI, np. 'DU/2026/1245'. */
  ELI: string;
  publisher: string; // 'DU' | 'MP' (w próbkach)
  year: number;
  /** Numer tomu (przed 2012 r.), po 2012 r. zawsze 0. */
  volume: number;
  pos: number;
  title: string;
  /** Np. 'Dz.U. 2026 poz. 1245'. */
  displayAddress: string;
  /** Np. 'Ustawa', 'Rozporządzenie', 'Obwieszczenie', 'Postanowienie', 'Komunikat', 'Umowa międzynarodowa', 'Uchwała'. */
  type: string;
  /** Np. 'obowiązujący', 'uznany za uchylony', 'akt jednorazowy', 'bez statusu', 'akt posiada tekst jednolity'. */
  status: string;
  /** Data wydania aktu (yyyy-MM-dd). */
  announcementDate: string;
  /** Data ogłoszenia w Dzienniku (yyyy-MM-dd). Brak w 1 ze 100 elementów changes_acts.json. */
  promulgation?: string;
  /** Data ostatniej zmiany rekordu, BEZ strefy (czas Europe/Warsaw), np. '2026-12-01T10:00:38'. */
  changeDate: string;
  /** Data wejścia w życie (yyyy-MM-dd). Brak m.in. w obwieszczeniach (teksty jednolite). */
  entryIntoForce?: string;
  validFrom?: string;
  repealDate?: string;
  expirationDate?: string;
  legalStatusDate?: string;
  inForce: EliInForce;
  /** Wolny tekst, np. późniejsze terminy wejścia w życie poszczególnych przepisów. */
  comments?: string;
  textHTML: boolean;
  textPDF: boolean;
  keywords: string[];
  /** Nazwy własne (instytucje, państwa), np. 'Inspekcja Pracy' – też ze słownika /eli/keywords. */
  keywordsNames: string[];
  releasedBy: string[];
  authorizedBody: string[];
  obligated: string[];
  directives: EliDirective[];
  previousTitle: string[];
  prints: EliPrint[];
  references: EliReferences;
  texts: EliText[];
}

/** Zapytanie odesłane przez API w `searchQuery` (pola różnią się zależnie od parametrów). */
export interface EliSearchQuery {
  comparator?: { column: string; dir: string };
  dateEffectType?: string;
  dateType?: string;
  pubDateType?: string;
  pubDateFrom?: string;
  pubDateTo?: string;
  exile?: boolean;
  statusInForce?: boolean;
  position?: number;
  volume?: number;
  year?: number;
  publisher?: string;
  publisherName?: string;
  title?: string;
  type?: string[];
  keyword?: string[];
}

/** Lista aktów: /eli/changes/acts i /eli/acts/search. */
export interface EliActList {
  count: number;
  offset: number;
  totalCount: number;
  items: EliAct[];
  searchQuery?: EliSearchQuery;
}

/** Parametry GET /eli/acts/search (wg openapi.json; daty w formacie yyyy-MM-dd). */
export interface EliSearchParams {
  publisher?: string;
  year?: number;
  volume?: number;
  position?: number;
  /** Np. 'Ustawa' – nieznany typ daje 200 z count 0, nie błąd. */
  type?: string;
  title?: string;
  /** Wysyłane jako lista rozdzielona przecinkami. */
  keyword?: readonly string[];
  /** true → tylko obowiązujące ('1'). */
  inForce?: boolean;
  date?: string;
  dateFrom?: string;
  dateTo?: string;
  dateEffect?: string;
  dateEffectFrom?: string;
  dateEffectTo?: string;
  pubDate?: string;
  pubDateFrom?: string;
  pubDateTo?: string;
  sortBy?: 'publisher' | 'position' | 'title' | 'change';
  sortDir?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

// ---------------------------------------------------------------------------
// Wiersze tabel (supabase/migrations/20261217120000_schema.sql)
// ---------------------------------------------------------------------------

/**
 * Kolumny tabeli `acts` wyliczane z odpowiedzi API. Kolumny zależne od dalszego przetwarzania
 * (topics, topics_source) celowo pominięte – upsert nie może ich nadpisywać.
 */
export interface ActRow {
  eli: string;
  publisher: string;
  year: number;
  position: number;
  title: string;
  type: string | null;
  status: string | null;
  announcement_date: string | null;
  promulgation_date: string | null;
  entry_into_force: string | null;
  /** Etapowe daty wejścia w życie rozpoznane z `comments` (zob. entry-dates.ts). */
  staged_entry_dates: StagedEntryDate[];
  /** Pełny tekst `comments` – także zdania, których nie dało się zamienić na datę. */
  entry_into_force_notes: string | null;
  valid_from: string | null;
  display_address: string | null;
  in_force: string | null;
  repeal_date: string | null;
  keywords: string[];
  has_html: boolean;
  has_pdf: boolean;
  source_url: string;
  isap_url: string | null;
  /** ISO 8601 z offsetem UTC (changeDate z API przeliczony z czasu Europe/Warsaw). */
  change_date: string | null;
  raw: EliAct;
  /** Tylko gdy podano fetchedAt – inaczej pomijamy i działa default now() przy insercie. */
  fetched_at?: string;
}

export interface ActReferenceRow {
  from_eli: string;
  to_eli: string;
  ref_type: string;
  art: string | null;
  ref_date: string | null;
}

/** Minimalny kształt wiersza `topics` potrzebny do przypisania tematów. */
export interface TopicKeywords {
  slug: string;
  isap_keywords: readonly string[];
  /** Wzorce do tytułu/opisu (zob. _shared/topics.ts) – gdy słowa kluczowe nic nie dały. */
  title_patterns?: readonly string[];
}

export interface TextFileRef {
  type: EliTextType;
  fileName: string;
}
