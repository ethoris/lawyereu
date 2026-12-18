// Generuje dane przykładowe aplikacji (src/data/mock/fixtures/*.json) z prawdziwych próbek API
// w data/samples/ – przez te same mappery, których używa backend (supabase/functions/_shared).
// Dzięki temu wiersze mają dokładnie kształt tabel z bazy (bez kolumny raw).
//
// Uruchomienie (z katalogu app/, Node >= 23.6 – natywne usuwanie typów TS):
//   npm run fixtures
//
// Skrypt czyta pliki spoza app/ tylko do odczytu. Wynik (JSON) jest commitowany – aplikacja
// w trybie mock nie potrzebuje ani sieci, ani tego skryptu.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { actToRow, assignTopicsByKeywords, referencesToRows, topicKeywords } from '../../supabase/functions/_shared/eli/map.ts';
import type { EliAct } from '../../supabase/functions/_shared/eli/types.ts';
import { processToRow, stagesToRows } from '../../supabase/functions/_shared/sejm/map.ts';
import type { ProcessDetails } from '../../supabase/functions/_shared/sejm/types.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const samples = join(repo, 'data', 'samples');
const outDir = join(here, '..', 'src', 'data', 'mock', 'fixtures');

/** Próbki pobrano 2026-12-17 (data/sources.md). */
const FETCHED_AT = new Date('2026-12-17T20:50:00Z');

const readJson = <T>(...parts: string[]): T => JSON.parse(readFileSync(join(samples, ...parts), 'utf8')) as T;

// ---------------------------------------------------------------------------
// Tematy – z supabase/seed.sql (slug, nazwa, opis, słowa kluczowe ISAP, kolejność)
// ---------------------------------------------------------------------------

interface SeedTopic {
  slug: string;
  name: string;
  description: string | null;
  isap_keywords: string[];
  sort_order: number;
}

function parseSeedTopics(sql: string): SeedTopic[] {
  const re = /\('([^']+)',\s*'([^']+)',\s*'([^']*)',\s*array\[([\s\S]*?)\],\s*(\d+)\)/g;
  const topics: SeedTopic[] = [];
  for (const m of sql.matchAll(re)) {
    const keywords = [...m[4]!.matchAll(/'([^']*)'/g)].map((k) => k[1]!);
    topics.push({ slug: m[1]!, name: m[2]!, description: m[3] || null, isap_keywords: keywords, sort_order: Number(m[5]) });
  }
  return topics;
}

const topics = parseSeedTopics(readFileSync(join(repo, 'supabase', 'seed.sql'), 'utf8'));
if (topics.length < 5) throw new Error(`Za mało tematów w seed.sql: ${topics.length}`);

// ---------------------------------------------------------------------------
// Akty DU z 2026 r. (pełne szczegóły są w changes/acts i w wynikach wyszukiwania)
// ---------------------------------------------------------------------------

const actSources: EliAct[] = [
  ...readJson<{ items: EliAct[] }>('eli', 'changes_acts.json').items,
  ...readJson<{ items: EliAct[] }>('eli', 'search_title.json').items,
  ...readJson<{ items: EliAct[] }>('eli', 'search_ustawy_2026_b.json').items,
  ...readJson<{ items: EliAct[] }>('eli', 'search_keyword.json').items,
  readJson<EliAct>('sejm', 'eli_DU_2026_1686.json'),
  readJson<EliAct>('eli', 'act_DU_2024_1562.json'), // etapowe wejście w życie, w tym data w przyszłości
];

const byEli = new Map<string, EliAct>();
for (const act of actSources) {
  if (act.publisher !== 'DU') continue;
  if (act.year !== 2026 && act.ELI !== 'DU/2024/1562') continue;
  const prev = byEli.get(act.ELI);
  // Wolimy wersję z `comments` (etapowe daty) – nie każda odpowiedź je zawiera.
  if (!prev || (!prev.comments && act.comments)) byEli.set(act.ELI, act);
}

/**
 * Streszczenia przykładowe – napisane ręcznie na podstawie PDF z data/samples/eli/ (act_DU_2026_1656.pdf,
 * act_DU_2026_1657.pdf) w formacie wyniku kolejki process-queue. W prawdziwej bazie generuje je Claude.
 */
const MOCK_SUMMARIES: Record<string, { summary: string; key_changes: string[]; affected: string[] }> = {
  'DU/2026/1656': {
    summary:
      'Ustawa zmienia zasady udostępniania danych z rejestru PESEL instytucjom finansowym. Banki, SKOK-i, firmy inwestycyjne, TFI i zakłady ubezpieczeń mogą odpłatnie otrzymywać dane o serii, numerze i dacie ważności nowych dowodów osobistych swoich klientów, aby zaktualizować te dane.',
    key_changes: [
      'Nowe brzmienie art. 49a ustawy o ewidencji ludności',
      'Krąg instytucji finansowych, którym udostępnia się dane o dowodach osobistych klientów, obejmuje m.in. firmy inwestycyjne, TFI i zakłady ubezpieczeń',
      'Część instytucji może otrzymywać dane za pośrednictwem instytucji utworzonej na podstawie Prawa bankowego',
      'Dotychczasowe przepisy wykonawcze wydane na podstawie art. 56 zachowują moc',
    ],
    affected: ['banki i SKOK-i', 'firmy inwestycyjne i TFI', 'zakłady ubezpieczeń', 'klienci tych instytucji'],
  },
  'DU/2026/1657': {
    summary:
      'Ustawa zmienia Kodeks postępowania karnego w zakresie pouczeń dla uczestników postępowania. Rozszerza treść pouczeń dla zatrzymanych, podejrzanych, pokrzywdzonych, świadków i oskarżonych oraz wprowadza osobne wzory pouczeń dla osób, które nie ukończyły 18 lat.',
    key_changes: [
      'Wzory pouczeń z tłumaczeniami na języki obce będą publikowane na stronie Ministerstwa Sprawiedliwości',
      'Zatrzymany i tymczasowo aresztowany są pouczani o prawie do odszkodowania za niewątpliwie niesłuszne zatrzymanie lub areszt',
      'Rozszerzona treść pouczeń dla podejrzanego, pokrzywdzonego i świadka',
      'Odrębne wzory pouczeń dla osób, które nie ukończyły 18 lat; pouczenie doręcza się też ich przedstawicielowi',
    ],
    affected: ['podejrzani i oskarżeni', 'pokrzywdzeni', 'świadkowie', 'osoby poniżej 18 lat w postępowaniu karnym'],
  },
};

const MOCK_MODEL = 'fixture (ręcznie, na podstawie PDF)';

const acts = [...byEli.values()]
  .map((detail) => {
    const { raw: _raw, ...row } = actToRow(detail, FETCHED_AT);
    const assigned = assignTopicsByKeywords(topicKeywords(detail), topics);
    const summary = MOCK_SUMMARIES[detail.ELI];
    return {
      ...row,
      topics: assigned,
      topics_source: assigned.length > 0 ? 'keywords' : null,
      summary_ai: summary?.summary ?? null,
      summary_details: summary
        ? { key_changes: summary.key_changes, affected: summary.affected, input_truncated: false, input: 'text' }
        : null,
      summary_model: summary ? MOCK_MODEL : null,
      summary_generated_at: summary ? FETCHED_AT.toISOString() : null,
    };
  })
  .sort((a, b) => b.position - a.position);

const actReferences = [...byEli.values()].flatMap((detail) => referencesToRows(detail));

// ---------------------------------------------------------------------------
// Procesy – tylko te, dla których są szczegóły z etapami
// ---------------------------------------------------------------------------

const PROCESS_NUMBERS = ['258', '2007', '611', '1041', '1424', '3184', '2557'];

/** Procesy nie mają słów kluczowych ISAP – tematy nadaje AI. W danych przykładowych: ręcznie. */
const PROCESS_TOPICS: Record<string, string[]> = {
  '611': ['karne'],
  '1041': ['firma'],
  '1424': ['firma'],
};

const processDetails = PROCESS_NUMBERS.map((n) => readJson<ProcessDetails>('sejm', `process_${n}.json`));

const processes = processDetails.map((p) => {
  const { raw: _raw, ...row } = processToRow(p, { fetchedAt: FETCHED_AT });
  const linkedAct = row.eli ? acts.find((a) => a.eli === row.eli) : undefined;
  const topicsForProcess = PROCESS_TOPICS[p.number] ?? linkedAct?.topics ?? [];
  return {
    ...row,
    topics: topicsForProcess,
    topics_source: topicsForProcess.length > 0 ? 'manual' : null,
    summary_ai: null,
    summary_details: null,
    summary_model: null,
    summary_generated_at: null,
  };
});

const processStages = processDetails.flatMap((p) => stagesToRows(p).map(({ raw: _raw, ...row }) => row));

// ---------------------------------------------------------------------------

mkdirSync(outDir, { recursive: true });
const write = (name: string, data: unknown) =>
  writeFileSync(join(outDir, name), JSON.stringify(data, null, 1) + '\n', 'utf8');

write('topics.json', topics.map(({ isap_keywords: _k, ...t }) => t));
write('acts.json', acts);
write('act_references.json', actReferences);
write('processes.json', processes);
write('process_stages.json', processStages);
write('meta.json', { fetched_at: FETCHED_AT.toISOString(), source: 'data/samples (API Sejmu i ELI)' });

console.log(
  `topics: ${topics.length}, acts: ${acts.length}, act_references: ${actReferences.length}, ` +
    `processes: ${processes.length}, process_stages: ${processStages.length}`,
);
