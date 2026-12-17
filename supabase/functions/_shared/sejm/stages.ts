// Etapy procesu legislacyjnego: spłaszczanie drzewa, mapowanie na kroki paska postępu
// (enum public.legislative_step) i wyznaczanie kroku bieżącego / wyniku zakończenia.
//
// Mapowanie (data/sources.md, sekcja „API Sejmu – procesy”, uzupełnione o typy z openapi.json):
//   Start                                         → submitted
//   Reading (I czytanie w komisjach)              → first_reading
//   SejmReading „I czytanie …”                    → first_reading
//   SejmReading „II czytanie …”                   → second_reading
//   SejmReading „III czytanie …”                  → third_reading
//   SenatePosition, SenatePositionConsideration   → senate
//   ToPresident, PresidentSignature, Veto,
//   PresidentToTribunal, PresidentMotionConsideration,
//   ConstitutionalTribunalRuling,
//   ConstitutionInconsistencyRemovalConsideration → president
//   published                                     ← passed && ELI (nie jest etapem w API)
//   pozostałe (ReadingReferral, Referral, CommitteeWork, CommitteeReport, Voting, Opinion,
//   GovermentPosition, PublicHearing, End, brak stageType) → null
//
// Zakończenie bez publikacji (sprawdzone na 51 procesach kadencji 10 z passed=false i closureDate,
// pobranych 2026-12-17; próbki: process_3184.json, process_1041.json, process_1424.json):
//   etap `End` ma w stageName wynik: „Uchwalono” (passed=true), „Odrzucono”, „Wycofano”,
//   „nie uchwalona ponownie po wecie Prezydenta”. Gdy passed=false i jest `End` → zakończony bez
//   publikacji, closed_outcome = stageName etapu End (+ comment, jeśli jest).
//   Procesy niebędące ustawami („wniosek”, „lista kandydatów”, „informacja rządowa”) z closureDate
//   nie mają etapu End – wtedy closed_outcome = decyzja ostatniego etapu albo „Zakończono rozpatrywanie”.
//   Weto bez rozpatrzenia przez Sejm (process_611.json) i skierowanie do TK NIE są zakończeniem:
//   API ma passed=true i End „Uchwalono”, a Sejm może jeszcze odrzucić weto.

import type { ProcessDetails, ProcessStage } from './types.ts';

/** Wartości enum public.legislative_step w kolejności paska postępu. */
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

/** Rodzaj zakończenia bez publikacji (pomocniczo dla UI; brak osobnej kolumny w schemacie). */
export type ClosedKind = 'rejected' | 'withdrawn' | 'veto_upheld' | 'other';

export interface FlatStage {
  /** Kolejność w spłaszczonym drzewie (przejście w głąb, preorder), od 1. */
  ordinal: number;
  /** ordinal rodzica albo null dla etapu najwyższego poziomu. */
  parent_ordinal: number | null;
  /** 0 = etap najwyższego poziomu. */
  depth: number;
  /** Etap z API bez zmian (razem z children – trafia do process_stages.raw). */
  stage: ProcessStage;
}

export interface ProcessProgress {
  current_step: LegislativeStep;
  /** null = proces w toku albo zakończony publikacją / uchwaleniem. */
  closed_outcome: string | null;
  closed_kind: ClosedKind | null;
}

/** Spłaszcza drzewo etapów w głąb, zachowując kolejność z API. */
export function flattenStages(stages: readonly ProcessStage[]): FlatStage[] {
  const out: FlatStage[] = [];
  const visit = (list: readonly ProcessStage[], parent: number | null, depth: number): void => {
    for (const stage of list) {
      const ordinal = out.length + 1;
      out.push({ ordinal, parent_ordinal: parent, depth, stage });
      if (stage.children && stage.children.length > 0) visit(stage.children, ordinal, depth + 1);
    }
  };
  visit(stages, null, 0);
  return out;
}

// „I czytanie…”, „II czytanie…”, „III czytanie…” na początku nazwy etapu. Kolejność alternatyw
// III|II|I jest istotna; kotwica ^ pomija „Skierowano do I czytania…” (to ReadingReferral i tak → null).
const READING_RE = /^\s*(III|II|I)\s+czytani/i;

function readingNumber(stageName: string): 1 | 2 | 3 | null {
  const m = READING_RE.exec(stageName);
  if (!m || !m[1]) return null;
  const roman = m[1].toUpperCase();
  return roman === 'III' ? 3 : roman === 'II' ? 2 : 1;
}

const READING_STEPS: Record<1 | 2 | 3, LegislativeStep> = {
  1: 'first_reading',
  2: 'second_reading',
  3: 'third_reading',
};

const PRESIDENT_TYPES: ReadonlySet<string> = new Set([
  'ToPresident',
  'PresidentSignature',
  'Veto',
  'PresidentToTribunal',
  'PresidentMotionConsideration',
  'ConstitutionalTribunalRuling',
  'ConstitutionInconsistencyRemovalConsideration',
]);

/** Krok paska, na który wpływa etap, albo null. Nie zwraca 'published' (to nie jest etap w API). */
export function stageToStep(stage: ProcessStage): LegislativeStep | null {
  switch (stage.stageType) {
    case 'Start':
      return 'submitted';
    case 'Reading': {
      // W próbkach wyłącznie „I czytanie w komisjach”.
      const n = readingNumber(stage.stageName);
      return n ? READING_STEPS[n] : 'first_reading';
    }
    case 'SejmReading': {
      const n = readingNumber(stage.stageName);
      return n ? READING_STEPS[n] : null;
    }
    case 'SenatePosition':
    case 'SenatePositionConsideration':
      return 'senate';
    default:
      return stage.stageType !== undefined && PRESIDENT_TYPES.has(stage.stageType) ? 'president' : null;
  }
}

export function stepIndex(step: LegislativeStep): number {
  return LEGISLATIVE_STEPS.indexOf(step);
}

/** Wynik zakończenia bez publikacji → rodzaj. */
export function classifyOutcome(outcome: string): ClosedKind {
  const t = outcome.toLowerCase();
  if (t.includes('wecie') || t.includes('weto')) return 'veto_upheld';
  if (t.startsWith('wycofan') || t.includes('wycofano')) return 'withdrawn';
  if (t.startsWith('odrzuc') || t.includes('odrzucono') || t.includes('odrzucony')) return 'rejected';
  return 'other';
}

/** End oznaczający uchwalenie – nie jest zakończeniem bez publikacji (nawet przy passed=false). */
const POSITIVE_END_RE = /^\s*(uchwalono|podjęto uchwałę)\s*$/i;

export const CLOSED_GENERIC = 'Zakończono rozpatrywanie';

/**
 * Krok bieżący = najdalszy krok osiągnięty w którymkolwiek etapie (w całym drzewie),
 * 'published', gdy passed && ELI. closed_outcome wg opisu na początku pliku.
 */
export function computeProgress(process: ProcessDetails): ProcessProgress {
  const flat = flattenStages(process.stages);
  const published = process.passed && Boolean(process.ELI);

  let best = 0; // submitted – proces istnieje, więc wpłynął
  for (const { stage } of flat) {
    const step = stageToStep(stage);
    if (step) best = Math.max(best, stepIndex(step));
  }
  if (published) best = stepIndex('published');
  const current_step = LEGISLATIVE_STEPS[best] ?? 'submitted';

  if (published || process.passed) return { current_step, closed_outcome: null, closed_kind: null };

  let end: ProcessStage | undefined;
  for (const { stage } of flat) if (stage.stageType === 'End') end = stage;

  let closed_outcome: string | null = null;
  if (end) {
    if (POSITIVE_END_RE.test(end.stageName)) return { current_step, closed_outcome: null, closed_kind: null };
    const name = end.stageName.trim();
    const comment = end.comment?.trim();
    closed_outcome = comment ? `${name} – ${comment}` : name;
  } else if (process.closureDate) {
    const last = process.stages[process.stages.length - 1];
    closed_outcome = last?.decision?.trim() || CLOSED_GENERIC;
  }

  return {
    current_step,
    closed_outcome,
    closed_kind: closed_outcome === null ? null : classifyOutcome(closed_outcome),
  };
}
