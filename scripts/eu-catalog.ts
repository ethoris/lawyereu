// npm run eu:catalog -- [--dry-run]
//
// Prawo UE → public.law_acts (publisher 'EU') i public.eu_cases (ADR 003, docs/decyzje/003-prawo-ue.md):
// obowiązujące rozporządzenia i dyrektywy z polskim tytułem, ich najnowsze wersje skonsolidowane oraz orzeczenia
// TSUE, które je interpretują. Źródło: CELLAR (Urząd Publikacji UE), zapytania SPARQL w kilku zakresach naraz.
// Akty, których nie ma już na liście obowiązujących, są usuwane – tylko gdy lista jest pełna (zgodna z licznikiem).
// Zmiany względem bazy → notification_events (nie przy pierwszym wczytaniu). Env: SUPABASE_URL, SUPABASE_SECRET_KEY.

import { casesQuery, EU_CASES_PAGE, euCaseRow, type EuCaseRow } from '../supabase/functions/_shared/eu/cases.ts';
import {
  consolidatedQuery,
  EU_ACTS_PAGE,
  EU_CONSOLIDATED_PAGE,
  type EuActRow,
  euActRow,
  fetchKeyset,
  fetchRanges,
  inForceActsQuery,
  inForceCountQuery,
  latestConsolidated,
} from '../supabase/functions/_shared/eu/catalog.ts';
import { CellarClient } from '../supabase/functions/_shared/eu/client.ts';
import { euEvents } from '../supabase/functions/_shared/eu/events.ts';
import { SupabaseEuStore } from '../supabase/functions/_shared/eu/supabase-store.ts';
import { warsawDate } from '../supabase/functions/_shared/law/case-law.ts';
import { SupabaseLawCatalogStore } from '../supabase/functions/_shared/law/supabase-store.ts';
import { adminClient, errorMessage, parseArgs } from './lib.ts';

/** Zakresy o podobnej wielkości, pobierane równolegle (4 + 2 zapytania naraz – publiczny serwis, nie więcej). */
const ACT_BOUNDS = ['', '32012', '32018', '32022'];
/** Licznik i lista różnią się o pojedyncze pozycje (literały różnych typów). Mniej niż tyle = lista niepełna. */
const COMPLETE_RATIO = 0.998;
/** Nagły ubytek to raczej błąd źródła niż uchylenie setek aktów – wtedy nie usuwamy. */
const MAX_STALE_RATIO = 0.05;

async function main(): Promise<number> {
  const dryRun = parseArgs(process.argv.slice(2)).flags.has('dry-run');
  const cellar = new CellarClient();
  const now = new Date();
  const t0 = Date.now();
  const [actRows, consolidated, caseRows] = await Promise.all([
    fetchRanges(cellar, inForceActsQuery, 'celex', EU_ACTS_PAGE, ACT_BOUNDS),
    fetchKeyset(cellar, (after) => consolidatedQuery(after), 'celex', EU_CONSOLIDATED_PAGE),
    fetchKeyset(cellar, (after) => casesQuery(after), 'case', EU_CASES_PAGE),
  ]);
  const count = await cellar.sparql(inForceCountQuery());
  const expected = Number(count[0]?.n ?? Number.NaN);
  const complete = actRows.length >= expected * COMPLETE_RATIO;
  const latest = latestConsolidated(consolidated.map((r) => r.celex ?? ''), warsawDate(now));
  const acts = actRows.map((r) => euActRow(r, latest, now)).filter((r): r is EuActRow => r !== null);
  const known = new Set(acts.map((a) => a.eli));
  const cases = caseRows.map((r) => euCaseRow(r, known, now)).filter((r): r is EuCaseRow => r !== null);
  console.log(
    `CELLAR: ${actRows.length} obowiązujących aktów (licznik ${expected}${complete ? '' : ' – LISTA NIEPEŁNA'}), ` +
      `z polskim tytułem ${acts.length}, z wersją skonsolidowaną ${acts.filter((a) => a.tj_eli).length}, ` +
      `orzeczeń TSUE ${cases.length} (${Math.round((Date.now() - t0) / 1000)} s)`,
  );
  const types = new Map<string, number>();
  for (const a of acts) types.set(`${a.type} (${a.kind})`, (types.get(`${a.type} (${a.kind})`) ?? 0) + 1);
  for (const [t, n] of [...types].sort()) console.log(`  ${t}: ${n}`);
  if (dryRun) return 0;

  const db = adminClient();
  const store = new SupabaseEuStore(db);
  const catalog = new SupabaseLawCatalogStore(db);
  const before = await store.stateBefore();
  const events = euEvents(before, acts, cases, await store.watchedElis(), now);
  await catalog.upsertActs(acts);
  await store.upsertCases(cases);
  await store.insertEvents(events);
  console.log(`Zapisano ${acts.length} aktów i ${cases.length} orzeczeń; zdarzeń do powiadomień: ${events.length}`);

  const stale = [...before.acts.keys()].filter((e) => !known.has(e));
  if (stale.length === 0) return 0;
  if (!complete || stale.length > before.acts.size * MAX_STALE_RATIO) {
    console.log(`Pomijam usuwanie ${stale.length} aktów spoza listy (lista niepełna albo zbyt duży ubytek)`);
    return 0;
  }
  await catalog.deleteActs(stale);
  const fresh = new Set(cases.map((c) => c.celex));
  const staleCases = [...before.cases].filter((c) => !fresh.has(c));
  await store.deleteCases(staleCases);
  console.log(`Usunięto ${stale.length} aktów już nieobowiązujących i ${staleCases.length} orzeczeń bez aktu w katalogu`);
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(errorMessage(e));
    process.exit(1);
  },
);
