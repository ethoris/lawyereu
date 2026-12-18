// npm run codes:sync -- [kp kc …] [--dry-run]
//
// Dla każdego kodeksu z katalogu (supabase/functions/_shared/codes/catalog.ts): najnowszy tekst jednolity
// z API ELI → PDF (Storage act-files + source_files) → tekst (source_texts) → struktura (code_versions +
// code_units, is_current). Bez zmian w źródle i parserze – nic nie zapisuje („unchanged”).
// --dry-run: pobiera i parsuje, nie łączy się z bazą (nie wymaga SUPABASE_*).
// Env: SUPABASE_URL, SUPABASE_SECRET_KEY.

import { extractText } from 'unpdf';
import { CODES, type CodeCatalogEntry, findCode } from '../supabase/functions/_shared/codes/catalog.ts';
import { SupabaseCodeStore } from '../supabase/functions/_shared/codes/supabase-store.ts';
import {
  type CodeSyncStore,
  type CodeUnitRow,
  type CodeVersionInput,
  syncCode,
} from '../supabase/functions/_shared/codes/sync.ts';
import { EliClient } from '../supabase/functions/_shared/eli/client.ts';
import { adminClient, errorMessage, parseArgs, sha256Hex } from './lib.ts';

/** Magazyn „na niby” do --dry-run: niczego nie zapisuje, raportuje rozmiar danych do RPC. */
class DryRunStore implements CodeSyncStore {
  private nextId = 1;
  async saveSourceFile() {
    return this.nextId++;
  }
  async findSourceText() {
    return null;
  }
  async saveSourceText() {
    return this.nextId++;
  }
  async findCodeVersion() {
    return null;
  }
  async saveCodeVersion(v: CodeVersionInput, units: CodeUnitRow[]) {
    const mb = (JSON.stringify({ v, units }).length / 1e6).toFixed(1);
    console.log(`  [dry-run] ${v.tj_eli}: ${units.length} jednostek, ładunek RPC ≈ ${mb} MB, valid_from ${v.valid_from}`);
    for (const w of v.stats.warnings.slice(0, 10)) console.log(`  ostrzeżenie: ${w}`);
    if (v.stats.warningsTotal > 10) console.log(`  … i ${v.stats.warningsTotal - 10} kolejnych ostrzeżeń`);
    return this.nextId++;
  }
}

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const dryRun = args.flags.has('dry-run');
  let codes: CodeCatalogEntry[] = [...CODES];
  if (args.positional.length > 0) {
    codes = args.positional.map((k) => {
      const c = findCode(k);
      if (!c) throw new Error(`Nieznany kodeks '${k}'. Dostępne: ${CODES.map((x) => x.slug).join(', ')}`);
      return c;
    });
  }

  const store: CodeSyncStore = dryRun ? new DryRunStore() : new SupabaseCodeStore(adminClient());
  const eli = new EliClient();
  let failed = 0;
  for (const code of codes) {
    const t0 = Date.now();
    try {
      const r = await syncCode(code, { store, eli, extractText, sha256: sha256Hex, log: (m) => console.log(m) });
      const extra = r.stats
        ? ` – ${r.stats.distinctArticles} art. (${r.stats.repealedArticles} uchylonych), ${r.stats.units} jednostek, ` +
          `${r.warnings} ostrzeżeń`
        : '';
      console.log(`${code.shortName}: ${r.status} (wersja ${r.codeVersionId}, ${r.tjEli})${extra} [${Date.now() - t0} ms]`);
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
