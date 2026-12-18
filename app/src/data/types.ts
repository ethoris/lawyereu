// Wiersze tabel z bazy (supabase/migrations/20261217120000_schema.sql) w zakresie, którego używa aplikacja.
// Aplikacja nigdy nie pobiera kolumny `raw` ani kolumn kolejki przetwarzania (text_status itd.).

import type { IsoDate } from '../lib/dates';
import type { StagedEntryDate } from '../lib/entries';
import type { ClosedKind, LegislativeStep } from '../lib/legislative';

export type { ClosedKind, IsoDate, LegislativeStep, StagedEntryDate };

/** summary_details z kolejki process-queue: {key_changes[], affected[], input_truncated, input, usage}. */
export interface SummaryDetails {
  key_changes?: string[];
  affected?: string[];
  input_truncated?: boolean;
  /** 'title' = model widział tylko tytuł (brak tekstu PDF). */
  input?: 'text' | 'title';
}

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
  keywords: string[];
  topics: string[];
  summary_ai: string | null;
  summary_details: SummaryDetails | null;
  summary_model: string | null;
  summary_generated_at: string | null;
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
  summary_ai: string | null;
  summary_details: SummaryDetails | null;
  summary_model: string | null;
  summary_generated_at: string | null;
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
  'staged_entry_dates,entry_into_force_notes,display_address,in_force,repeal_date,keywords,topics,summary_ai,' +
  'summary_details,summary_model,summary_generated_at,source_url,isap_url,change_date,fetched_at';

export const PROCESS_COLUMNS =
  'term,number,title,title_final,document_type,document_type_enum,passed,current_step,closed_outcome,closed_kind,' +
  'eli,urgency_status,process_start_date,closure_date,change_date,topics,summary_ai,summary_details,summary_model,' +
  'summary_generated_at,source_url,fetched_at';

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
