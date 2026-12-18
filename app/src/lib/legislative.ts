// Etapy procesu legislacyjnego → pasek postępu i opisy statusu (UI „W drodze”).
// Kroki = enum public.legislative_step (supabase/migrations/20261217120000_schema.sql).

export const LEGISLATIVE_STEPS = [
  'submitted',
  'first_reading',
  'second_reading',
  'third_reading',
  'senate',
  'president',
  'published',
] as const;

export type LegislativeStep = (typeof LEGISLATIVE_STEPS)[number];

export type ClosedKind = 'rejected' | 'withdrawn' | 'veto_upheld' | 'other';

export const STEP_LABELS: Record<LegislativeStep, string> = {
  submitted: 'Wpłynięcie',
  first_reading: 'I czytanie',
  second_reading: 'II czytanie',
  third_reading: 'III czytanie',
  senate: 'Senat',
  president: 'Prezydent',
  published: 'Publikacja',
};

/** Krótkie etykiety pod paskiem (7 kroków musi się zmieścić na wąskim ekranie). */
export const STEP_SHORT_LABELS: Record<LegislativeStep, string> = {
  submitted: 'Wpł.',
  first_reading: 'I',
  second_reading: 'II',
  third_reading: 'III',
  senate: 'Senat',
  president: 'Prez.',
  published: 'Dz.U.',
};

/** „Odrzucony w I czytaniu”, „Wycofany przed I czytaniem” – miejscownik etapu, na którym prace się skończyły. */
const STEP_LOCATIVE: Record<LegislativeStep, string> = {
  submitted: 'przed I czytaniem',
  first_reading: 'w I czytaniu',
  second_reading: 'w II czytaniu',
  third_reading: 'w III czytaniu',
  senate: 'na etapie Senatu',
  president: 'na etapie Prezydenta',
  published: 'po publikacji',
};

export function isLegislativeStep(value: unknown): value is LegislativeStep {
  return typeof value === 'string' && (LEGISLATIVE_STEPS as readonly string[]).includes(value);
}

export function stepIndex(step: LegislativeStep): number {
  return LEGISLATIVE_STEPS.indexOf(step);
}

/**
 * done – krok zakończony; current – tu jest projekt; stopped – tu prace się zakończyły bez publikacji;
 * todo – jeszcze przed projektem; skipped – nie zostanie osiągnięty (projekt zakończony wcześniej).
 */
export type SegmentState = 'done' | 'current' | 'stopped' | 'todo' | 'skipped';

export interface ProgressSegment {
  step: LegislativeStep;
  label: string;
  shortLabel: string;
  state: SegmentState;
}

export interface ProcessProgressFields {
  current_step: LegislativeStep | string | null;
  closed_kind: ClosedKind | string | null;
}

const asStep = (value: unknown): LegislativeStep => (isLegislativeStep(value) ? value : 'submitted');

export function isClosed(p: ProcessProgressFields): boolean {
  return p.closed_kind !== null && p.closed_kind !== undefined && asStep(p.current_step) !== 'published';
}

export function progressSegments(p: ProcessProgressFields): ProgressSegment[] {
  const current = stepIndex(asStep(p.current_step));
  const published = asStep(p.current_step) === 'published';
  const closed = isClosed(p);
  return LEGISLATIVE_STEPS.map((step, i) => {
    let state: SegmentState;
    if (published || i < current) state = 'done';
    else if (i === current) state = closed ? 'stopped' : 'current';
    else state = closed ? 'skipped' : 'todo';
    return { step, label: STEP_LABELS[step], shortLabel: STEP_SHORT_LABELS[step], state };
  });
}

/** Opis zakończenia bez publikacji, np. „Odrzucony w I czytaniu”. null, gdy projekt nie jest zakończony. */
export function closedLabel(kind: ClosedKind | string | null, step: LegislativeStep | string | null): string | null {
  if (!kind) return null;
  const where = STEP_LOCATIVE[asStep(step)];
  switch (kind) {
    case 'rejected':
      return `Odrzucony ${where}`;
    case 'withdrawn':
      return `Wycofany ${where}`;
    case 'veto_upheld':
      return 'Weto Prezydenta – ustawa nie została ponownie uchwalona';
    default:
      return 'Prace zakończone bez uchwalenia ustawy';
  }
}

export type ProcessTone = 'progress' | 'published' | 'closed';

export interface ProcessStatus {
  tone: ProcessTone;
  label: string;
}

export interface ProcessStatusFields extends ProcessProgressFields {
  eli: string | null;
}

export function processStatus(p: ProcessStatusFields): ProcessStatus {
  const step = asStep(p.current_step);
  if (step === 'published') {
    return { tone: 'published', label: 'Opublikowana w Dzienniku Ustaw' };
  }
  if (isClosed(p)) {
    return { tone: 'closed', label: closedLabel(p.closed_kind, step) ?? 'Prace zakończone' };
  }
  return { tone: 'progress', label: `Etap: ${STEP_LABELS[step]}` };
}

/** Opis paska dla czytników ekranu. */
export function progressAccessibilityLabel(p: ProcessStatusFields): string {
  const step = asStep(p.current_step);
  const status = processStatus(p);
  if (status.tone === 'progress') {
    return `Postęp prac: krok ${stepIndex(step) + 1} z ${LEGISLATIVE_STEPS.length}, ${STEP_LABELS[step]}`;
  }
  return `Postęp prac: ${status.label}`;
}

/**
 * Urzędowy opis projektu z API Sejmu (processes.description) do wyświetlenia: bez zbędnych spacji, z wielkiej litery
 * („projekt dotyczy …” → „Projekt dotyczy …”). Treść bez zmian. Pusty / brak → null.
 */
export function processDescriptionText(description: string | null | undefined): string | null {
  const text = (description ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  return text.charAt(0).toLocaleUpperCase('pl') + text.slice(1);
}
