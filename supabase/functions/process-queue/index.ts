// Kolejka (pg_cron co 2 min): jeden akt na wywołanie – PDF z API ELI → Storage → tekst (source_texts).
// Limit 2 s CPU w Edge Functions: za duże PDF-y → 'deferred' (skrypt offline `npm run queue:deferred`).

import { withSupabase } from '@supabase/server';
import { extractText } from 'unpdf';
import { EliClient } from '../_shared/eli/client.ts';
import { processQueueOnce } from '../_shared/queue/process.ts';
import { SupabaseQueueStore } from '../_shared/queue/supabase-store.ts';

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export default {
  fetch: withSupabase({ auth: 'secret' }, async (_req, ctx) => {
    const outcomes = await processQueueOnce({
      store: new SupabaseQueueStore(ctx.supabaseAdmin),
      eli: new EliClient(),
      extractText,
      sha256: sha256Hex,
    });
    for (const o of outcomes) console.log(JSON.stringify(o));
    return Response.json({ outcomes });
  }),
};
