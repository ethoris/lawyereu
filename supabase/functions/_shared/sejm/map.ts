// Mapowanie odpowiedzi API Sejmu na wiersze tabel public.processes i public.process_stages
// (supabase/migrations/20261217120000_schema.sql).
//
// Zapis etapów: ordinal zależy od pozycji w drzewie, a API potrafi wstawić etap w środek
// (np. kolejne Referral w ReadingReferral). Zadanie dzienne powinno więc dla zmienionego procesu
// usuwać wszystkie jego process_stages i wstawiać stagesToRows() od nowa (w jednej transakcji/RPC),
// a nie robić upsert po (term, number, ordinal).

import { processApiUrl, SEJM_BASE_URL } from './client.ts';
import { computeProgress, flattenStages, stageToStep, type ClosedKind, type LegislativeStep } from './stages.ts';
import { sejmDateTimeToIso } from './time.ts';
import { isProcessDetails, type ProcessDetails, type ProcessHeader, type ProcessStage } from './types.ts';

/** Wiersz public.processes (bez tematów – te dopisuje sync/metadata.ts po wzorcach z tytułu i opisu). */
export interface ProcessRow {
  term: number;
  number: string;
  title: string;
  title_final: string | null;
  document_type: string | null;
  document_type_enum: string | null;
  passed: boolean;
  /**
   * Tylko gdy da się go wyznaczyć: zawsze dla szczegółów, dla elementu listy tylko 'published'
   * (passed && ELI). Brak klucza → upsert nie nadpisuje wartości w bazie.
   */
  current_step?: LegislativeStep;
  /** Tylko dla szczegółów (null = w toku / uchwalony). Brak klucza dla elementu listy. */
  closed_outcome?: string | null;
  /** Rodzaj zakończenia bez publikacji (dla UI). Tylko dla szczegółów. */
  closed_kind?: ClosedKind | null;
  eli: string | null;
  urgency_status: string | null;
  /** Urzędowy opis projektu z API Sejmu („projekt dotyczy …”) – pokazywany w aplikacji. */
  description: string | null;
  process_start_date: string | null;
  closure_date: string | null;
  /** ISO 8601 UTC (API podaje czas Europe/Warsaw bez strefy). */
  change_date: string | null;
  source_url: string;
  raw: ProcessHeader | ProcessDetails;
  fetched_at: string;
}

/** Wiersz public.process_stages (bez id). */
export interface ProcessStageRow {
  term: number;
  number: string;
  ordinal: number;
  parent_ordinal: number | null;
  stage_name: string;
  /** stageType z API; 'Unknown', gdy API go nie podaje (kolumna jest NOT NULL). */
  stage_type: string;
  stage_date: string | null;
  sitting_num: number | null;
  /** decision; dla SenatePosition – position („wniósł poprawki”). */
  decision: string | null;
  step: LegislativeStep | null;
  /** Etap z API bez `children` (dzieci mają własne wiersze z parent_ordinal). */
  raw: Omit<ProcessStage, 'children'>;
}

export const UNKNOWN_STAGE_TYPE = 'Unknown';

export interface MapOptions {
  /** Chwila pobrania (kolumna fetched_at). Domyślnie teraz. */
  fetchedAt?: Date;
  baseUrl?: string;
}

const emptyToNull = (v: string | undefined | null): string | null => {
  if (v === undefined || v === null) return null;
  const t = v.trim();
  return t === '' ? null : t;
};

/**
 * Proces (element listy albo szczegóły) → wiersz processes. source_url = URL szczegółów w API,
 * raw = cała odpowiedź. Do zapisu preferuj szczegóły – element listy nie ma etapów.
 */
export function processToRow(process: ProcessHeader | ProcessDetails, options: MapOptions = {}): ProcessRow {
  const eli = emptyToNull(process.ELI);
  const row: ProcessRow = {
    term: process.term,
    number: process.number,
    title: process.title,
    title_final: emptyToNull(process.titleFinal),
    document_type: emptyToNull(process.documentType),
    document_type_enum: process.documentTypeEnum ?? null,
    passed: process.passed,
    eli,
    urgency_status: process.urgencyStatus ?? null,
    description: emptyToNull(process.description),
    process_start_date: emptyToNull(process.processStartDate),
    closure_date: emptyToNull(process.closureDate),
    change_date: sejmDateTimeToIso(process.changeDate),
    source_url: processApiUrl(process.term, process.number, options.baseUrl ?? SEJM_BASE_URL),
    raw: process,
    fetched_at: (options.fetchedAt ?? new Date()).toISOString(),
  };

  if (isProcessDetails(process)) {
    const progress = computeProgress(process);
    row.current_step = progress.current_step;
    row.closed_outcome = progress.closed_outcome;
    row.closed_kind = progress.closed_kind;
  } else if (process.passed && eli) {
    row.current_step = 'published';
  }
  return row;
}

/** Drzewo etapów → wiersze process_stages (kolejność w głąb, ordinal od 1). */
export function stagesToRows(process: ProcessDetails): ProcessStageRow[] {
  return flattenStages(process.stages).map(({ ordinal, parent_ordinal, stage }) => {
    const { children: _children, ...raw } = stage;
    return {
      term: process.term,
      number: process.number,
      ordinal,
      parent_ordinal,
      stage_name: stage.stageName,
      stage_type: emptyToNull(stage.stageType) ?? UNKNOWN_STAGE_TYPE,
      stage_date: emptyToNull(stage.date),
      sitting_num: stage.sittingNum ?? stage.voting?.sitting ?? null,
      decision: emptyToNull(stage.decision) ?? (stage.stageType === 'SenatePosition' ? emptyToNull(stage.position) : null),
      step: stageToStep(stage),
      raw,
    };
  });
}
