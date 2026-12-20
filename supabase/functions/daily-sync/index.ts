// Zadanie dzienne (pg_cron, 05:00 UTC): metadane nowych/zmienionych aktów DU i procesów legislacyjnych.
// Treść PDF (→ tekst) robi osobna funkcja kolejkowa – tutaj tylko lekkie JSON-y z API.
// Wywołanie wymaga klucza secret w nagłówku apikey (verify_jwt = false w config.jsonc).

import { withSupabase } from '@supabase/server';
import { EliClient } from '../_shared/eli/client.ts';
import { reportFailure } from '../_shared/report.ts';
import { SejmClient } from '../_shared/sejm/client.ts';
import { syncActs, syncProcesses } from '../_shared/sync/metadata.ts';
import { SupabaseSyncStore } from '../_shared/sync/supabase-store.ts';

export default {
  fetch: withSupabase({ auth: 'secret' }, async (_req, ctx) => {
    const deps = { store: new SupabaseSyncStore(ctx.supabaseAdmin), log: console.log };
    // Niezależne źródła – równolegle; każde loguje się do sync_runs osobno.
    const [acts, processes] = await Promise.all([
      syncActs(new EliClient(), deps),
      syncProcesses(new SejmClient(), deps),
    ]);
    for (const [job, r] of Object.entries({ 'daily-sync:acts': acts, 'daily-sync:processes': processes })) {
      if (r.status !== 'ok') await reportFailure(job, r.errors.map((e) => `${e.item}: ${e.message}`));
    }
    const ok = acts.status !== 'failed' && processes.status !== 'failed';
    return Response.json({ acts, processes }, { status: ok ? 200 : 500 });
  }),
};
