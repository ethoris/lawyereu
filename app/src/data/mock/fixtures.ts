// Dane przykładowe z prawdziwych odpowiedzi API (data/samples/, pobrane 2026-12-17), zmapowane
// mapperami backendu na wiersze tabel. Regeneracja: `npm run fixtures` (scripts/build-mock-fixtures.mts).
//
// Streszczenia AI w danych przykładowych mają tylko DU/2026/1656 i DU/2026/1657 – napisane ręcznie na podstawie
// PDF (summary_model = 'fixture …'); pozostałe pozycje pokazują stan „Streszczenie w przygotowaniu”.

import type { Act, ActReference, Process, ProcessStage, Topic } from '../types';
import actReferences from './fixtures/act_references.json';
import acts from './fixtures/acts.json';
import meta from './fixtures/meta.json';
import processStages from './fixtures/process_stages.json';
import processes from './fixtures/processes.json';
import topics from './fixtures/topics.json';

export interface Fixtures {
  topics: Topic[];
  acts: Act[];
  actReferences: ActReference[];
  processes: Process[];
  processStages: ProcessStage[];
  meta: { fetched_at: string; source: string };
}

// JSON wnioskuje `string` tam, gdzie typy mają unie literałów (np. current_step) – stąd rzutowanie.
export const fixtures: Fixtures = {
  topics: topics as Topic[],
  acts: acts as unknown as Act[],
  actReferences: actReferences as ActReference[],
  processes: processes as unknown as Process[],
  processStages: processStages as unknown as ProcessStage[],
  meta,
};
