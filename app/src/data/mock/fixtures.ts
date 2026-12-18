// Dane przykładowe z prawdziwych odpowiedzi API (data/samples/, pobrane 2026-12-17), zmapowane
// mapperami backendu na wiersze tabel. Regeneracja: `npm run fixtures` (scripts/build-mock-fixtures.mts).
//
// Tekst aktu (act_texts.json) mają tylko DU/2026/1656 i DU/2026/1657 – odczytany z PDF w data/samples/eli/ tym samym
// czyszczeniem co w backendzie; pozostałe akty pokazują stan „Tekst aktu jest w przygotowaniu”.

import type {
  Act,
  ActReference,
  ActText,
  CodeAmendment,
  CodeExplanation,
  CodeListItem,
  Process,
  ProcessStage,
  Topic,
} from '../types';
import { mockCodeAmendments } from './mockAmendments';
import { expandUnits, type CompactUnit, type MockCode } from './mockCodes';
import actReferences from './fixtures/act_references.json';
import actTexts from './fixtures/act_texts.json';
import acts from './fixtures/acts.json';
import codeExplanations from './fixtures/code_explanations.json';
import codeKp from './fixtures/code_kp.json';
import codes from './fixtures/codes.json';
import meta from './fixtures/meta.json';
import processStages from './fixtures/process_stages.json';
import processes from './fixtures/processes.json';
import topics from './fixtures/topics.json';

export interface Fixtures {
  topics: Topic[];
  acts: Act[];
  actReferences: ActReference[];
  /** Teksty aktów (RPC act_text), wg ELI. */
  actTexts: Record<string, ActText>;
  processes: Process[];
  processStages: ProcessStage[];
  meta: { fetched_at: string; source: string };
  /** Kodeksy (scripts/build-code-fixtures.mts – z lokalnej bazy z prawdziwymi tekstami). */
  codes: CodeListItem[];
  /** Teksty kodeksów w danych przykładowych (fragment Kodeksu pracy), wg code_eli. */
  codeTexts: Record<string, MockCode>;
  /** Orzecznictwo (i objaśnienia oficjalne, jeśli są) do fragmentu Kodeksu pracy. */
  codeExplanations: (CodeExplanation & { code_eli: string })[];
  /** Zmiany po tekście jednolitym, wg code_eli – dane ilustracyjne (mockAmendments.ts). */
  codeAmendments: Readonly<Record<string, CodeAmendment[]>>;
}

function mockCode(file: { code_eli: string; fragment: string; units: unknown[] }, list: CodeListItem[]): MockCode {
  const info = list.find((c) => c.code_eli === file.code_eli);
  if (!info) throw new Error(`Brak ${file.code_eli} w codes.json`);
  const { sort_order: _s, article_count: _a, ...rest } = info;
  return { info: rest, fragment: file.fragment, units: expandUnits(file.units as CompactUnit[]) };
}

const codeList = codes as CodeListItem[];

// JSON wnioskuje `string` tam, gdzie typy mają unie literałów (np. current_step) – stąd rzutowanie.
export const fixtures: Fixtures = {
  topics: topics as Topic[],
  acts: acts as unknown as Act[],
  actReferences: actReferences as ActReference[],
  actTexts: actTexts as Record<string, ActText>,
  processes: processes as unknown as Process[],
  processStages: processStages as unknown as ProcessStage[],
  meta,
  codes: codeList,
  codeTexts: { [codeKp.code_eli]: mockCode(codeKp, codeList) },
  codeExplanations: codeExplanations as unknown as (CodeExplanation & { code_eli: string })[],
  codeAmendments: mockCodeAmendments,
};
