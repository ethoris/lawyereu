// Kolejka (pg_cron co 2 min): jeden akt (PDF → tekst → streszczenie AI) i jeden projekt ustawy
// (streszczenie z tytułu) na wywołanie – limit 2 s CPU w Edge Functions. Za duże PDF-y → 'deferred'.
// Sekrety: ANTHROPIC_API_KEY (wymagany), SUMMARY_MODEL (opcjonalny, domyślnie Haiku),
// DAILY_SUMMARY_LIMIT (opcjonalny, domyślnie 300 streszczeń na dobę – bezpiecznik kosztów).

import Anthropic from '@anthropic-ai/sdk';
import { withSupabase } from '@supabase/server';
import { extractText } from 'unpdf';
import { EliClient } from '../_shared/eli/client.ts';
import { readEnv, requireEnv } from '../_shared/env.ts';
import { processQueueOnce } from '../_shared/queue/process.ts';
import { makeSummarizer } from '../_shared/queue/summarizer.ts';
import { SupabaseQueueStore } from '../_shared/queue/supabase-store.ts';

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export default {
  fetch: withSupabase({ auth: 'secret' }, async (_req, ctx) => {
    const store = new SupabaseQueueStore(ctx.supabaseAdmin);
    const client = new Anthropic({ apiKey: requireEnv('ANTHROPIC_API_KEY') });
    const outcomes = await processQueueOnce({
      store,
      eli: new EliClient(),
      extractText,
      summarize: makeSummarizer(client, await store.getTopicsForPrompt()),
      sha256: sha256Hex,
      dailySummaryLimit: Number(readEnv('DAILY_SUMMARY_LIMIT')) || undefined,
    });
    if (outcomes === 'daily-limit') {
      console.log('Dzienny limit streszczeń AI osiągnięty – kolejka czeka do jutra');
      return Response.json({ outcomes: [], dailyLimitReached: true });
    }
    for (const o of outcomes) console.log(JSON.stringify(o));
    return Response.json({ outcomes });
  }),
};
