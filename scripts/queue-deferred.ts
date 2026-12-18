// npm run queue:deferred -- [--limit=20] [--dry-run]
//
// Kończy akty odłożone przez kolejkę (acts.text_status = 'deferred': PDF za duży na limit 2 s CPU Edge
// Function). Ta sama logika co process-queue (processAct), ale bez limitu rozmiaru PDF.
// Każdy akt = jedno streszczenie AI (płatne) – stąd --limit i dzienny limit DAILY_SUMMARY_LIMIT
// liczony razem z kolejką. --dry-run tylko wypisuje akty do przetworzenia.
// Env: SUPABASE_URL, SUPABASE_SECRET_KEY, ANTHROPIC_API_KEY, opcjonalnie SUMMARY_MODEL, DAILY_SUMMARY_LIMIT.

import Anthropic from '@anthropic-ai/sdk';
import { extractText } from 'unpdf';
import { EliClient } from '../supabase/functions/_shared/eli/client.ts';
import { readEnv, requireEnv } from '../supabase/functions/_shared/env.ts';
import { DEFAULT_DAILY_SUMMARY_LIMIT, processAct, type QueuedAct } from '../supabase/functions/_shared/queue/process.ts';
import { makeSummarizer } from '../supabase/functions/_shared/queue/summarizer.ts';
import { SupabaseQueueStore } from '../supabase/functions/_shared/queue/supabase-store.ts';
import { adminClient, errorMessage, intOption, parseArgs, sha256Hex } from './lib.ts';

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const limit = intOption(args, 'limit', 20);
  const db = adminClient();

  const { data, error } = await db
    .from('acts')
    .select('eli, title, type, entry_into_force, topics, topics_source, raw')
    .eq('text_status', 'deferred')
    .order('announcement_date', { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) throw new Error(`acts: ${error.message}`);
  const acts = (data ?? []) as QueuedAct[];
  console.log(`Odłożonych aktów do przetworzenia: ${acts.length} (limit ${limit})`);
  if (args.flags.has('dry-run')) {
    for (const a of acts) console.log(`  ${a.eli} ${a.title.slice(0, 100)}`);
    return 0;
  }
  if (acts.length === 0) return 0;

  const store = new SupabaseQueueStore(db);
  const dailyLimit = Number(readEnv('DAILY_SUMMARY_LIMIT')) || DEFAULT_DAILY_SUMMARY_LIMIT;
  const dayStart = new Date();
  dayStart.setUTCHours(0, 0, 0, 0);

  const deps = {
    store,
    eli: new EliClient(),
    extractText,
    summarize: makeSummarizer(new Anthropic({ apiKey: requireEnv('ANTHROPIC_API_KEY') }), await store.getTopicsForPrompt()),
    sha256: sha256Hex,
    maxPdfBytes: Number.POSITIVE_INFINITY,
  };

  let failed = 0;
  for (const act of acts) {
    if ((await store.countSummariesSince(dayStart)) >= dailyLimit) {
      console.log(`Dzienny limit streszczeń (${dailyLimit}) osiągnięty – przerwano.`);
      break;
    }
    const t0 = Date.now();
    const outcome = await processAct(act, deps);
    if (outcome.status === 'failed') failed++;
    console.log(`${act.eli}: ${outcome.status}${'error' in outcome && outcome.error ? ` – ${outcome.error}` : ''} [${Date.now() - t0} ms]`);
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
