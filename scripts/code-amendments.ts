// npm run codes:amendments -- [kp kc …] [--force]
//
// Zmiany kodeksów po tekście jednolitym → public.code_amendments (aplikacja: „Ten artykuł zmieniono aktem …”).
// Dla bieżącego tekstu jednolitego każdego kodeksu: lista ISAP „Nowelizacje po tekście jednolitym” (API ELI) →
// tekst każdego aktu zmieniającego (PDF → Storage → source_texts) → rozpoznane zmieniane artykuły.
// Już przetworzone akty (ten sam tekst jednolity i wersja parsera) są pomijane; --force przetwarza wszystko.
// Uruchamiać po codes:sync (wymaga bieżących wersji kodeksów w bazie). Env: SUPABASE_URL, SUPABASE_SECRET_KEY.

import { extractText } from 'unpdf';
import { syncCodeAmendments } from '../supabase/functions/_shared/codes/amendment-sync.ts';
import { CODES, type CodeCatalogEntry, findCode } from '../supabase/functions/_shared/codes/catalog.ts';
import { SupabaseAmendmentStore } from '../supabase/functions/_shared/codes/supabase-store.ts';
import { EliClient } from '../supabase/functions/_shared/eli/client.ts';
import { SupabaseQueueStore } from '../supabase/functions/_shared/queue/supabase-store.ts';
import { adminClient, errorMessage, parseArgs, sha256Hex } from './lib.ts';

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  let codes: CodeCatalogEntry[] = [...CODES];
  if (args.positional.length > 0) {
    codes = args.positional.map((k) => {
      const c = findCode(k);
      if (!c) throw new Error(`Nieznany kodeks '${k}'. Dostępne: ${CODES.map((x) => x.slug).join(', ')}`);
      return c;
    });
  }
  const db = adminClient();
  const eli = new EliClient();
  const deps = {
    store: new SupabaseAmendmentStore(db),
    eli,
    queue: {
      store: new SupabaseQueueStore(db),
      eli,
      extractText,
      sha256: sha256Hex,
      maxPdfBytes: Number.POSITIVE_INFINITY,
    },
    log: (m: string) => console.log(m),
  };
  let failed = 0;
  for (const code of codes) {
    const t0 = Date.now();
    try {
      const r = await syncCodeAmendments(code, deps, { force: args.flags.has('force') });
      failed += r.failed;
      console.log(
        `${code.shortName}: ${r.tjEli ?? 'brak wersji'} – nowelizacji ${r.listed}, przetworzono ${r.processed}, ` +
          `pominięto ${r.skipped}, błędów ${r.failed} [${Date.now() - t0} ms]`,
      );
    } catch (e) {
      failed++;
      console.error(`${code.shortName}: BŁĄD ${errorMessage(e)}`);
    }
  }
  return failed > 0 ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(errorMessage(e));
    process.exit(1);
  },
);
