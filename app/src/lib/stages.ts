// Oś etapów z process_stages: wiersze są spłaszczonym drzewem (ordinal w kolejności w głąb, parent_ordinal).

import { isLegislativeStep, STEP_LABELS, type LegislativeStep } from './legislative';

export interface StageRowLike {
  ordinal: number;
  parent_ordinal: number | null;
  stage_name: string;
  stage_date: string | null;
  decision: string | null;
  step: LegislativeStep | string | null;
}

export interface TimelineItem<T extends StageRowLike> {
  stage: T;
  /** 0 = etap główny, 1+ = podetap. */
  depth: number;
  /** Krok paska, który ten etap wyznacza (np. „I czytanie”), jeśli dotyczy. */
  stepLabel: string | null;
}

/** Sortuje po ordinal i liczy głębokość. Cykl lub brak rodzica traktujemy jak etap główny. */
export function buildTimeline<T extends StageRowLike>(stages: readonly T[]): TimelineItem<T>[] {
  const sorted = [...stages].sort((a, b) => a.ordinal - b.ordinal);
  const parentOf = new Map(sorted.map((s) => [s.ordinal, s.parent_ordinal]));
  const depthOf = (ordinal: number): number => {
    let depth = 0;
    let parent = parentOf.get(ordinal) ?? null;
    const seen = new Set<number>([ordinal]);
    while (parent !== null && parentOf.has(parent) && !seen.has(parent)) {
      seen.add(parent);
      depth += 1;
      parent = parentOf.get(parent) ?? null;
    }
    return depth;
  };
  return sorted.map((stage) => ({
    stage,
    depth: depthOf(stage.ordinal),
    stepLabel: isLegislativeStep(stage.step) ? STEP_LABELS[stage.step] : null,
  }));
}

/** Najpóźniejsza data etapu ('YYYY-MM-DD') albo null. */
export function lastStageDate(stages: readonly StageRowLike[]): string | null {
  let last: string | null = null;
  for (const s of stages) if (s.stage_date && (last === null || s.stage_date > last)) last = s.stage_date;
  return last;
}
