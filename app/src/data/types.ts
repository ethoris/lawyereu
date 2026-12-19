// Wiersze tabel z bazy (supabase/migrations/20261217120000_schema.sql) w zakresie, którego używa aplikacja.
// Aplikacja nigdy nie pobiera kolumny `raw` ani kolumn kolejki przetwarzania (text_status itd.).

import type { IsoDate } from '../lib/dates';
import type { StagedEntryDate } from '../lib/entries';
import type { ClosedKind, LegislativeStep } from '../lib/legislative';
import type { ArticleUnit } from '../lib/codeText';
import type { TocItem } from '../lib/codeToc';

export type { ClosedKind, IsoDate, LegislativeStep, StagedEntryDate };

export interface Topic {
  slug: string;
  name: string;
  description: string | null;
  sort_order: number;
}

export interface Act {
  eli: string;
  publisher: string;
  year: number;
  position: number;
  title: string;
  type: string | null;
  status: string | null;
  /** Data aktu („z dnia …”). */
  announcement_date: IsoDate | null;
  /** Data ogłoszenia w Dzienniku Ustaw. */
  promulgation_date: IsoDate | null;
  entry_into_force: IsoDate | null;
  staged_entry_dates: StagedEntryDate[];
  entry_into_force_notes: string | null;
  display_address: string | null;
  in_force: string | null;
  repeal_date: IsoDate | null;
  /** Słowa kluczowe ISAP. */
  keywords: string[];
  topics: string[];
  source_url: string;
  isap_url: string | null;
  change_date: string | null;
  fetched_at: string;
}

export interface Process {
  term: number;
  number: string;
  title: string;
  title_final: string | null;
  document_type: string | null;
  document_type_enum: string | null;
  passed: boolean;
  current_step: LegislativeStep;
  closed_outcome: string | null;
  closed_kind: ClosedKind | null;
  /** Akt w Dz.U. po publikacji – powiązanie projekt → akt. */
  eli: string | null;
  urgency_status: string | null;
  process_start_date: IsoDate | null;
  closure_date: IsoDate | null;
  change_date: string | null;
  topics: string[];
  /** Urzędowy opis projektu z API Sejmu („projekt dotyczy m. in. …”); null – Sejm go nie podał. */
  description: string | null;
  source_url: string;
  fetched_at: string;
}

export interface ProcessStage {
  term: number;
  number: string;
  ordinal: number;
  parent_ordinal: number | null;
  stage_name: string;
  stage_type: string;
  stage_date: IsoDate | null;
  sitting_num: number | null;
  decision: string | null;
  step: LegislativeStep | null;
}

export interface ActReference {
  from_eli: string;
  to_eli: string;
  /** Klucz z references API ELI, np. 'Akty zmienione', 'Podstawa prawna'. */
  ref_type: string;
  art: string | null;
  ref_date: IsoDate | null;
}

/** Kolumny pobierane z bazy – jedno miejsce dla zapytań Supabase. */
export const ACT_COLUMNS =
  'eli,publisher,year,position,title,type,status,announcement_date,promulgation_date,entry_into_force,' +
  'staged_entry_dates,entry_into_force_notes,display_address,in_force,repeal_date,keywords,topics,source_url,' +
  'isap_url,change_date,fetched_at';

export const PROCESS_COLUMNS =
  'term,number,title,title_final,document_type,document_type_enum,passed,current_step,closed_outcome,closed_kind,' +
  'eli,urgency_status,process_start_date,closure_date,change_date,topics,description,source_url,fetched_at';

/** Przypis aktu (wycięty z dołu strony PDF); w clean_text odnośnik ma postać „¹⁴⁾”. */
export interface ActFootnote {
  label: string;
  /** Strona PDF (od 1), na której przypis się zaczyna. */
  page: number;
  pages: number[];
  text: string;
}

/** Tekst aktu odczytany z PDF (RPC act_text); null z RPC – tekstu jeszcze nie pobrano. */
export interface ActText {
  eli: string;
  /** Typ pliku w API ELI (O – tekst ogłoszony, T, U …). */
  text_type: string;
  file_name: string;
  /** Plik PDF w API ELI. */
  source_url: string;
  /** Kiedy pobraliśmy plik. */
  fetched_at: string;
  /** Jeden akapit / jednostka redakcyjna na wiersz. */
  clean_text: string;
  footnotes: ActFootnote[];
  page_count: number | null;
}

export const STAGE_COLUMNS =
  'term,number,ordinal,parent_ordinal,stage_name,stage_type,stage_date,sitting_num,decision,step';

export const REFERENCE_COLUMNS = 'from_eli,to_eli,ref_type,art,ref_date';

// ---------------------------------------------------------------------------
// Dane użytkownika (supabase/migrations/20261218110000_notifications.sql; RLS „own rows”)
// ---------------------------------------------------------------------------

/** Obserwowany akt (user_watched_acts) z danymi aktu; act = null, gdy aktu nie ma (jeszcze) w bazie. */
export interface WatchedAct {
  eli: string;
  created_at: string;
  act: Act | null;
  /** Akt spoza „Weszło” z katalogu „Prawo” (law_acts) – tytuł i adres do ekranu /prawo/…; null – brak w katalogu. */
  law?: WatchedLawInfo | null;
}

export interface WatchedLawInfo {
  title: string;
  subject: string;
  type: string | null;
  display_address: string | null;
}

/** Obserwowany projekt (user_watched_processes) z danymi projektu. */
export interface WatchedProcess {
  term: number;
  number: string;
  created_at: string;
  process: Process | null;
}

export interface WatchedItems {
  acts: WatchedAct[];
  processes: WatchedProcess[];
}

/** Wiersz notification_log (historia powiadomień; zapis wyłącznie backend). */
export interface NotificationLogEntry {
  id: number;
  event_key: string;
  reason: string;
  topic_slug: string | null;
  status: string;
  created_at: string;
}

export const NOTIFICATION_LOG_COLUMNS = 'id,event_key,reason,topic_slug,status,created_at';

// ---------------------------------------------------------------------------
// Kodeksy (supabase/migrations/20261218130000_codes_explanations.sql, RPC z 20261218140000_codes_app_rpc.sql)
// ---------------------------------------------------------------------------

/** Bieżąca wersja kodeksu i jej źródło (RPC code_version_info; kolumny wersji null, gdy kodeksu nie pobrano). */
export interface CodeInfo {
  code_eli: string;
  slug: string;
  name: string;
  short_name: string;
  version_id: number | null;
  /** Tekst jednolity, z którego pochodzi tekst w aplikacji, np. 'DU/2026/1245'. */
  tj_eli: string | null;
  valid_from: IsoDate | null;
  parsed_at: string | null;
  /** Plik PDF tekstu jednolitego w API ELI. */
  source_url: string | null;
  /** Kiedy pobraliśmy plik. */
  fetched_at: string | null;
}

/** Pozycja listy kodeksów (RPC list_codes). */
export interface CodeListItem extends CodeInfo {
  sort_order: number;
  article_count: number | null;
}

export type { ArticleUnit, TocItem };

/** Spis treści (RPC code_toc). */
export interface CodeToc {
  code: CodeInfo;
  items: TocItem[];
}

export interface ProvisionLink {
  path: string;
  label: string;
}

/** Artykuł z otoczeniem (RPC code_article). article = [] – nie ma takiego artykułu. */
export interface CodeArticle {
  code: CodeInfo;
  /** Jednostki brzmienia obowiązującego (artykuł + §/pkt…), w kolejności tekstu. */
  article: ArticleUnit[];
  /** Drugie, przyszłe brzmienie (path z '@future'); zwykle puste. */
  future: ArticleUnit[];
  /** Nagłówki nad artykułem, od najwyższego. */
  ancestors: { unit_type: string; label: string; text: string; path: string }[];
  prev: ProvisionLink | null;
  next: ProvisionLink | null;
}

/** Wynik wyszukiwania po tekście (RPC search_code). */
export interface CodeSearchHit {
  path: string;
  unit_type: string;
  label: string;
  is_repealed: boolean;
  variant: string | null;
  ordinal: number;
  snippet: string;
}

/** explanations.details dla orzeczeń (supabase/functions/_shared/saos/case-law.ts). */
export interface CaseLawDetails {
  saos_id?: number;
  court?: string;
  court_type?: string;
  judgment_type?: string;
  judgment_date?: string;
  case_numbers?: string[];
  referenced_paths?: string[];
  keywords?: string[];
  /** Tylko oficjalne objaśnienia (scripts/official-sync.ts): urząd i data sprawdzenia linku. */
  publisher?: string;
  checked_at?: string;
}

/** Objaśnienie przepisu z bazy: oficjalne (link + tytuł + jedno zdanie) albo orzeczenie z SAOS. */
export interface CodeExplanation {
  id: number;
  kind: 'official' | 'case_law';
  path: string;
  content_hash: string;
  title: string | null;
  content: string | null;
  source_url: string | null;
  details: CaseLawDetails | null;
  generated_at: string;
}

export const EXPLANATION_COLUMNS = 'id,kind,path,content_hash,title,content,source_url,details,generated_at';

// ---------------------------------------------------------------------------
// Zmiany kodeksu po tekście jednolitym (supabase/migrations/20261218150000_code_amendments.sql, RPC code_amendments)
// ---------------------------------------------------------------------------

export type AmendmentOp = 'change' | 'add' | 'repeal';

/** Artykuł kodeksu zmieniany przez akt. article – numer jak w ścieżce po 'art=' ('22^1', '18^3a', '607ya'). */
export interface AmendedArticle {
  article: string;
  op: AmendmentOp;
  /** Numer rozpoznany pewnie (jest w tekście kodeksu albo zgadza się z nowym brzmieniem). */
  resolved: boolean;
}

/**
 * Akt zmieniający kodeks, którego zmian nie ma jeszcze w bieżącym tekście jednolitym (ISAP: „Nowelizacje po tekście
 * jednolitym”). Może już obowiązywać (entry_into_force w przeszłości) albo wejść w życie później.
 */
/** Zmiana kodeksu widziana od strony aktu zmieniającego (ekran aktu spoza „Weszło”). */
export interface ActCodeAmendment extends CodeAmendment {
  code_eli: string;
}

export interface CodeAmendment {
  act_eli: string;
  act_title: string;
  /** Data aktu („z dnia …”). */
  act_date: IsoDate | null;
  /** Data ogłoszenia w Dzienniku Ustaw. */
  announcement_date: IsoDate | null;
  /** Wejście w życie aktu (część przepisów może wejść później). */
  entry_into_force: IsoDate | null;
  articles: AmendedArticle[];
  /** parsed – artykuły rozpoznane; not_found / no_text – nie rozpoznano (brak przepisu zmieniającego / brak tekstu). */
  status: 'parsed' | 'not_found' | 'no_text';
  /** Strona aktu w API ELI. */
  source_url: string;
  fetched_at: string;
}

// ---------------------------------------------------------------------------
// „Prawo”: katalog obowiązujących aktów DU + orzecznictwo (docs/decyzje/002-cale-prawo.md;
// migracja 20261219100000_law_catalog.sql, RPC search_law / law_act / law_text, funkcje law-text i law-case-law)
// ---------------------------------------------------------------------------

/** Rodzaj aktu z przedmiotu tytułu: bazowy, zmieniający („o zmianie …”, „zmieniająca …”), ratyfikacyjny. */
export type LawKind = 'base' | 'amending' | 'ratification';

/** Pozycja wyniku RPC search_law. */
export interface LawActListItem {
  eli: string;
  title: string;
  /** Przedmiot aktu, np. „Prawo o ruchu drogowym”, „o podatku dochodowym od osób fizycznych”, „w sprawie …”. */
  subject: string;
  type: string;
  status: string | null;
  kind: LawKind;
  display_address: string | null;
  promulgation_date: IsoDate | null;
  /** Data aktu („z dnia …”); tylko na liście nowych aktów UE – tam nie ma daty ogłoszenia. */
  announcement_date?: IsoDate | null;
  entry_into_force: IsoDate | null;
  /** Najnowszy tekst jednolity (obwieszczenie) albo null. */
  tj_eli: string | null;
  /** Kodeks z tabeli codes (ekran /kodeks/[slug]) albo null. */
  code_slug: string | null;
  /** Tekst jest już w bazie (law_texts.status = 'done'). */
  has_text: boolean;
}

/** Akt zmieniający ogłoszony po tekście jednolitym (ISAP: „Nowelizacje po tekście jednolitym”). */
export interface LawAmendmentAfterTj {
  eli: string;
  /** Data aktu zmieniającego („z dnia …”). */
  date: IsoDate | null;
}

/** Stan tekstu aktu w bazie (law_texts) – część odpowiedzi RPC law_act. */
export interface LawTextInfo {
  status: 'done' | 'deferred' | 'failed';
  /** Akt, z którego pochodzi tekst: tekst jednolity albo sam akt. */
  source_eli: string;
  source_kind: 'tj' | 'act';
  format: 'html' | 'pdf' | null;
  /** Adres pliku / HTML w API ELI. */
  source_url: string | null;
  fetched_at: string | null;
}

/** RPC law_act: wszystkie pola law_acts + stan tekstu. */
export interface LawAct {
  eli: string;
  publisher: string;
  year: number;
  position: number;
  title: string;
  subject: string;
  type: string;
  status: string | null;
  in_force: string | null;
  kind: LawKind;
  announcement_date: IsoDate | null;
  promulgation_date: IsoDate | null;
  entry_into_force: IsoDate | null;
  display_address: string | null;
  keywords: string[];
  topics: string[];
  has_html: boolean;
  tj_eli: string | null;
  /** Np. „Dz.U. 2024 poz. 1251”. */
  tj_display: string | null;
  /** Data obwieszczenia o tekście jednolitym („z dnia …”). */
  tj_announcement_date: IsoDate | null;
  tj_has_html: boolean | null;
  amendments_after_tj: LawAmendmentAfterTj[];
  /** Liczba aktów zmieniających (ISAP „Akty zmieniające”). */
  amending_count: number;
  /** Orzeczenia Trybunału Konstytucyjnego ogłoszone w Dz.U. (ISAP „Orzeczenie TK”). */
  tk_rulings: { eli: string }[];
  /** Liczba aktów wykonawczych (ISAP „Akty wykonawcze”). */
  executive_count: number;
  code_slug: string | null;
  /** Liczba orzeczeń TSUE dotyczących aktu (tylko akty UE, tabela eu_cases). */
  eu_case_count?: number;
  /** Kod Dziennika dla SAOS (lawJournalEntryCode), np. '1997/602'. */
  saos_code: string | null;
  source_url: string;
  isap_url: string | null;
  change_date: string | null;
  fetched_at: string;
  text: LawTextInfo | null;
}

/** Przypis tekstu (law_texts.footnotes); w clean_text odnośnik ma postać „¹⁴⁾”. */
export interface LawFootnote {
  label: string;
  text: string;
  /** Strona PDF (od 1); null dla tekstów z HTML. */
  page?: number | null;
  pages?: number[];
}

/** RPC law_text / odpowiedź funkcji law-text: tekst aktu (jeden przepis / akapit na wiersz). */
export interface LawText {
  eli: string;
  source_eli: string;
  source_kind: 'tj' | 'act';
  format: 'html' | 'pdf';
  source_url: string;
  fetched_at: string | null;
  clean_text: string;
  footnotes: LawFootnote[];
}

/** Wynik pobierania tekstu: gotowy, odłożony (duży PDF – pobierze go zadanie offline) albo niedostępny. */
export type LawTextResult =
  | { status: 'ready'; text: LawText }
  | { status: 'deferred'; pdf_url: string | null }
  | { status: 'unavailable'; reason: string | null; pdf_url: string | null };

/** Rodzaje sądów w SAOS (NSA i WSA nie ma w SAOS). */
export type SaosCourtType = 'COMMON' | 'SUPREME' | 'CONSTITUTIONAL_TRIBUNAL' | 'NATIONAL_APPEAL_CHAMBER';

/** Orzeczenie z SAOS (funkcja law-case-law). */
export interface LawCaseLawItem {
  id: number;
  /** Strona orzeczenia w SAOS. */
  url: string;
  court_type: string;
  court_name: string;
  case_numbers: string[];
  judgment_date: IsoDate;
  /** SENTENCE, DECISION, RESOLUTION, REASONS, REGULATION. */
  judgment_type: string;
  keywords: string[];
  /** Zwykły tekst ≤ 400 znaków wokół wzmianki o akcie / frazie albo null. */
  fragment: string | null;
}

export interface LawCaseLawPage {
  eli: string;
  /** Liczba wszystkich orzeczeń (przy podanych filtrach). */
  total: number;
  page: number;
  page_size: number;
  fetched_at: string;
  /** Zapytanie do SAOS, z którego pochodzi wynik. */
  source_url: string;
  items: LawCaseLawItem[];
}

export interface LawCaseLawQuery {
  court?: SaosCourtType | null;
  /** Fraza w treści orzeczenia, np. „art. 10”. */
  q?: string | null;
  /** Numer strony od 0. */
  page?: number;
}

/** Orzeczenie Trybunału Sprawiedliwości UE / Sądu UE (tabela eu_cases, RPC eu_case_law). */
export interface EuCase {
  celex: string;
  ecli: string | null;
  /** Np. „C-164/23”. */
  case_number: string | null;
  judgment_date: IsoDate | null;
  /** SENTENCE, DECISION. */
  judgment_type: string;
  court: string;
  /** Nagłówek urzędowy („Wyrok Trybunału (trzecia izba) z dnia …”). */
  heading: string | null;
  parties: string | null;
  request: string | null;
  /** Urzędowe hasła orzeczenia. */
  keywords: string | null;
  /** Strona orzeczenia w EUR-Lex. */
  source_url: string;
  fetched_at: string;
}

export interface EuCasePage {
  total: number;
  items: EuCase[];
}

export interface EuCaseQuery {
  /** Słowa w sygnaturze, stronach i hasłach. */
  q?: string | null;
  limit?: number;
  offset?: number;
}

export interface LawSearchQuery {
  /** Słowa, które muszą wystąpić w tytule (bez wielkości liter); puste – lista domyślna. */
  query?: string | null;
  /** Typy aktów (law_acts.type); null – wszystkie. */
  types?: readonly string[] | null;
  /** Domyślnie tylko akty bazowe. */
  kinds?: readonly LawKind[];
  topic?: string | null;
  limit?: number;
  offset?: number;
}
