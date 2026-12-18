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

import { extractText } from 'unpdf';

import {
  actToRow,
  assignTopicsByKeywords,
  pickBestTextFile,
  referencesToRows,
  topicKeywords,
} from '../../supabase/functions/_shared/eli/map.ts';
import type { EliAct } from '../../supabase/functions/_shared/eli/types.ts';
import { processToRow, stagesToRows } from '../../supabase/functions/_shared/sejm/map.ts';
import type { ProcessDetails } from '../../supabase/functions/_shared/sejm/types.ts';
import { extractPages } from '../../supabase/functions/_shared/text/extract.ts';
import { cleanActText } from '../../supabase/functions/_shared/text/clean.ts';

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

const acts = [...byEli.values()]
  .map((detail) => {
    const { raw: _raw, ...row } = actToRow(detail, FETCHED_AT);
    const assigned = assignTopicsByKeywords(topicKeywords(detail), topics);
    return {
      ...row,
      topics: assigned,
      topics_source: assigned.length > 0 ? 'keywords' : null,
    };
  })
  .sort((a, b) => b.position - a.position);

const actReferences = [...byEli.values()].flatMap((detail) => referencesToRows(detail));

// ---------------------------------------------------------------------------
// Procesy – tylko te, dla których są szczegóły z etapami
// ---------------------------------------------------------------------------

const PROCESS_NUMBERS = ['258', '2007', '611', '1041', '1424', '3184', '2557'];

/** Procesy nie mają słów kluczowych ISAP. W danych przykładowych tematy przypisano ręcznie. */
const PROCESS_TOPICS: Record<string, string[]> = {
  '611': ['karne'],
  '1041': ['firma'],
  '1424': ['firma'],
};

const processDetails = PROCESS_NUMBERS.map((n) => readJson<ProcessDetails>('sejm', `process_${n}.json`));

const processes = processDetails.map((p) => {
  // row.description – urzędowy opis projektu z API Sejmu (processes.description).
  const { raw: _raw, ...row } = processToRow(p, { fetchedAt: FETCHED_AT });
  const linkedAct = row.eli ? acts.find((a) => a.eli === row.eli) : undefined;
  const topicsForProcess = PROCESS_TOPICS[p.number] ?? linkedAct?.topics ?? [];
  return {
    ...row,
    topics: topicsForProcess,
    topics_source: topicsForProcess.length > 0 ? 'manual' : null,
  };
});

const processStages = processDetails.flatMap((p) => stagesToRows(p).map(({ raw: _raw, ...row }) => row));

// ---------------------------------------------------------------------------
// Tekst aktu (RPC act_text) – z PDF w data/samples/eli/ przez ten sam ekstraktor (unpdf z katalogu głównego
// repozytorium) i czyszczenie (_shared/text/clean.ts), których używa backend.
// ---------------------------------------------------------------------------

const ACT_TEXT_PDFS: Record<string, string> = {
  'DU/2026/1656': 'act_DU_2026_1656.pdf',
  'DU/2026/1657': 'act_DU_2026_1657.pdf',
};

const actTexts: Record<string, unknown> = {};
for (const [eli, file] of Object.entries(ACT_TEXT_PDFS)) {
  const detail = byEli.get(eli);
  if (!detail) throw new Error(`Brak aktu ${eli} w próbkach`);
  // Plik w data/samples to tekst ogłoszony (typ O, z nagłówkiem Dziennika Ustaw); backend wybiera plik
  // pickBestTextFile – w danych przykładowych liczy się kształt odpowiedzi, nie wybór pliku.
  const ref = detail.texts?.find((t) => t.type === 'O') ?? pickBestTextFile(detail);
  if (!ref) throw new Error(`Akt ${eli} nie ma pliku tekstu w próbkach`);
  const bytes = new Uint8Array(readFileSync(join(samples, 'eli', file)));
  const { pages } = await extractPages(bytes, extractText);
  const cleaned = cleanActText(pages);
  actTexts[eli] = {
    eli,
    text_type: ref.type,
    file_name: ref.fileName,
    source_url: `https://api.sejm.gov.pl/eli/acts/${eli}/text/${ref.type}/${ref.fileName}`,
    fetched_at: FETCHED_AT.toISOString(),
    clean_text: cleaned.cleanText,
    footnotes: cleaned.footnotes,
    page_count: pages.length,
  };
}

// ---------------------------------------------------------------------------

mkdirSync(outDir, { recursive: true });
const write = (name: string, data: unknown) =>
  writeFileSync(join(outDir, name), JSON.stringify(data, null, 1) + '\n', 'utf8');

write('topics.json', topics.map(({ isap_keywords: _k, ...t }) => t));
write('acts.json', acts);
write('act_references.json', actReferences);
write('processes.json', processes);
write('process_stages.json', processStages);
write('act_texts.json', actTexts);
write('meta.json', { fetched_at: FETCHED_AT.toISOString(), source: 'data/samples (API Sejmu i ELI)' });

console.log(
  `topics: ${topics.length}, acts: ${acts.length}, act_references: ${actReferences.length}, ` +
    `processes: ${processes.length}, process_stages: ${processStages.length}, act_texts: ${Object.keys(actTexts).length}`,
);
