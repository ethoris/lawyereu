// npm run sync:backfill -- [--job=acts|processes] [--days=60]
//
// Pierwsze wypełnienie „Weszło” i „W drodze” (nowa baza): to samo co funkcja daily-sync, ale z dowolnie dalekim
// początkiem – daily-sync przy pierwszym uruchomieniu sięga tylko 3 dni wstecz, a limit czasu Edge Function nie
// pozwala na więcej. Zapis jest idempotentny. Domyślnie: akty 60 dni, projekty 1500 dni (cała kadencja).
// Env: SUPABASE_URL, SUPABASE_SECRET_KEY.

import { EliClient } from '../supabase/functions/_shared/eli/client.ts';
import { SejmClient } from '../supabase/functions/_shared/sejm/client.ts';
import { type RunResult, type SyncDeps, syncActs, syncProcesses } from '../supabase/functions/_shared/sync/metadata.ts';
import { SupabaseSyncStore } from '../supabase/functions/_shared/sync/supabase-store.ts';
import { adminClient, errorMessage, intOption, parseArgs } from './lib.ts';

const DEFAULT_DAYS = { acts: 60, processes: 1500 } as const;
type Job = keyof typeof DEFAULT_DAYS;

async function main(): Promise<number> {
  const args = parseArgs(process.argv.slice(2));
  const only = args.options.get('job');
  if (only !== undefined && !(only in DEFAULT_DAYS)) throw new Error('--job: acts albo processes');
  const jobs = only ? [only as Job] : (Object.keys(DEFAULT_DAYS) as Job[]);
  const results = await Promise.all(
    jobs.map(async (job): Promise<RunResult> => {
      const since = new Date(Date.now() - intOption(args, 'days', DEFAULT_DAYS[job]) * 86_400_000);
      const store = new SupabaseSyncStore(adminClient());
      store.getLastSuccess = () => Promise.resolve(since);
      const deps: SyncDeps = { store, log: console.log };
      return job === 'acts' ? syncActs(new EliClient(), deps) : syncProcesses(new SejmClient(), deps);
    }),
  );
  for (const e of results.flatMap((r) => r.errors).slice(0, 20)) console.error(`${e.item}: ${e.message}`);
  return results.every((r) => r.status === 'ok') ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(errorMessage(e));
    process.exit(1);
  },
);
