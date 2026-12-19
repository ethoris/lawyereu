// npm run law:texts -- [--types=Ustawa] [--kinds=base] [--topic=logistyka] [--deferred] [--limit=50] [--force] [--eli=DU/1997/602,…] [--dry-run]
//
// Teksty aktów z katalogu „Prawo” → public.law_texts (ADR 002), offline – bez limitu CPU Edge Function,
// także duże PDF-y. Źródło: najnowszy tekst jednolity albo akt; HTML (do 2024 r.) albo PDF
// (_shared/law/text-source.ts). Przetwarza akty bez tekstu i te, których źródło się zmieniło (nowy tekst
// jednolity), potem ponawia nieudane. --deferred: tylko akty odłożone przez Edge Function `law-text`.
// --force: wszystkie pasujące. Przerwa 0,3 s między aktami. Env: SUPABASE_URL, SUPABASE_SECRET_KEY.

import { extractText } from 'unpdf';
import { EliClient } from '../supabase/functions/_shared/eli/client.ts';
import { CellarClient } from '../supabase/functions/_shared/eu/client.ts';
import { SupabaseLawTextStore } from '../supabase/functions/_shared/law/supabase-store.ts';
import { loadLawText, selectTextCandidates } from '../supabase/functions/_shared/law/text-source.ts';
import { adminClient, errorMessage, intOption, parseArgs } from './lib.ts';

const PAUSE_MS = 300;

const listOption = (raw: string | undefined): string[] | null =>
  raw ? raw.split(',').map((s) => s.trim()).filter(Boolean) : null;

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const types = listOption(args.options.get('types'));
  const kinds = listOption(args.options.get('kinds'));
  const only = listOption(args.options.get('eli'));
  const topic = args.options.get('topic') ?? null;
  const deferredOnly = args.flags.has('deferred');
  const force = args.flags.has('force');
  const limit = intOption(args, 'limit', deferredOnly ? 0 : 50);

  const store = new SupabaseLawTextStore(adminClient());
  let acts = await store.listCandidateActs(deferredOnly ? null : types, deferredOnly ? null : kinds, deferredOnly ? null : topic);
  if (only) acts = acts.filter((a) => only.includes(a.eli));
  const texts = await store.listTextStates();
  const todo = selectTextCandidates(acts, texts, { deferredOnly, force: force || only !== null, limit });
  console.log(
    `Aktów w filtrze: ${acts.length}, tekstów w bazie: ${texts.length}, do przetworzenia: ${todo.length}` +
      (limit ? ` (limit ${limit})` : ''),
  );
  if (args.flags.has('dry-run')) {
    for (const a of todo) console.log(`  ${a.eli} → ${a.tj_eli ?? a.eli}`);
    return 0;
  }

  const eli = new EliClient();
  const cellar = new CellarClient();
  const counts = { done: 0, deferred: 0, failed: 0 };
  for (const [i, act] of todo.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, PAUSE_MS));
    const t0 = Date.now();
    const row = await loadLawText(act, { eli, extractText, cellar });
    try {
      await store.saveText(row);
    } catch (e) {
      counts.failed++;
      console.error(`${act.eli}: zapis nieudany – ${errorMessage(e)}`);
      continue;
    }
    counts[row.status]++;
    const what = row.status === 'done' ? `${row.clean_text?.length ?? 0} znaków, przypisów ${row.footnotes.length}` : row.error;
    console.log(
      `[${i + 1}/${todo.length}] ${act.eli} ← ${row.source_kind} ${row.source_eli} ${row.format ?? ''} ${row.file_name ?? ''}: ` +
        `${row.status} (${what}) [${Date.now() - t0} ms]`,
    );
  }
  console.log(`Gotowe: done ${counts.done}, deferred ${counts.deferred}, failed ${counts.failed}`);
  return counts.failed > 0 && counts.done === 0 ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(errorMessage(e));
    process.exit(1);
  },
);
