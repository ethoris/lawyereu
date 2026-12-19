// npm run law:catalog -- [--dry-run] [--types=Ustawa,Rozporządzenie]
//
// Katalog całego obowiązującego prawa z Dziennika Ustaw → public.law_acts (ADR 002, docs/decyzje/002-cale-prawo.md).
// Pełne listy obowiązujących aktów z API ELI (/eli/acts/search?publisher=DU&type=…&inForce=1, strony po 500,
// przerwa 0,3 s), obwieszczenia → najnowszy tekst jednolity, filtr statusu, przedmiot i rodzaj aktu, tematy.
// Akty, których nie ma już na liście obowiązujących, są usuwane – TYLKO gdy wszystkie listy pobrały się w całości
// i bez filtra --types. Env: SUPABASE_URL, SUPABASE_SECRET_KEY (poza --dry-run).

import { EliClient } from '../supabase/functions/_shared/eli/client.ts';
import type { EliAct, TopicKeywords } from '../supabase/functions/_shared/eli/types.ts';
import {
  buildCatalog,
  catalogStats,
  fetchInForceList,
  LAW_CATALOG_TYPES,
  staleElis,
  TJ_NOTICE_TYPE,
} from '../supabase/functions/_shared/law/catalog.ts';
import { SupabaseLawCatalogStore } from '../supabase/functions/_shared/law/supabase-store.ts';
import { adminClient, errorMessage, parseArgs } from './lib.ts';

const PAUSE_MS = 300;

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const dryRun = args.flags.has('dry-run');
  const typesArg = args.options.get('types');
  const types = typesArg ? typesArg.split(',').map((t) => t.trim()).filter(Boolean) : [...LAW_CATALOG_TYPES];
  for (const t of types) {
    if (!(LAW_CATALOG_TYPES as readonly string[]).includes(t)) {
      throw new Error(`Nieznany typ '${t}'. Dostępne: ${LAW_CATALOG_TYPES.join(', ')}`);
    }
  }
  const partialTypes = types.length !== LAW_CATALOG_TYPES.length;

  const store = dryRun ? null : new SupabaseLawCatalogStore(adminClient());
  const topics: TopicKeywords[] = store ? await store.getTopics() : [];
  const eli = new EliClient();
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const t0 = Date.now();

  const items: EliAct[] = [];
  let notices: EliAct[] = [];
  let allComplete = true;
  for (const type of [...types, TJ_NOTICE_TYPE]) {
    const list = await fetchInForceList(eli, type, { pauseMs: PAUSE_MS, sleep });
    await sleep(PAUSE_MS);
    if (!list.complete) allComplete = false;
    console.log(
      `${type}: ${list.items.length} pozycji (totalCount ${list.totalCount}, stron ${list.pages})` +
        (list.complete ? '' : ' – NIEPEŁNA LISTA'),
    );
    if (type === TJ_NOTICE_TYPE) notices = list.items;
    else items.push(...list.items);
  }

  const fetchedAt = new Date();
  const rows = buildCatalog(items, notices, topics, fetchedAt);
  const stats = catalogStats(rows);
  console.log(`Katalog: ${rows.length} aktów (pobrano ${items.length}, ${Math.round((Date.now() - t0) / 1000)} s)`);
  for (const [type, s] of Object.entries(stats)) {
    console.log(`  ${type}: base ${s.base}, amending ${s.amending}, ratification ${s.ratification}`);
  }
  console.log(`  z tekstem jednolitym: ${rows.filter((r) => r.tj_eli).length}, kodeksy: ${rows.filter((r) => r.code_slug).length}`);
  if (!store) {
    console.log('--dry-run: bez zapisu (tematy nie są liczone – wymagają bazy)');
    return 0;
  }

  await store.upsertActs(rows);
  console.log(`Zapisano ${rows.length} wierszy law_acts`);

  if (partialTypes) {
    console.log('--types: pomijam usuwanie aktów spoza listy (lista niepełna)');
  } else {
    const stale = staleElis(await store.listElis('DU'), rows, allComplete);
    if (!allComplete) console.log('Któraś lista niepełna – pomijam usuwanie aktów');
    else if (stale.length > 0) {
      await store.deleteActs(stale);
      console.log(`Usunięto ${stale.length} aktów, których nie ma już na liście obowiązujących: ${stale.slice(0, 10).join(', ')}${stale.length > 10 ? ' …' : ''}`);
    } else console.log('Brak aktów do usunięcia');
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(errorMessage(e));
    process.exit(1);
  },
);
