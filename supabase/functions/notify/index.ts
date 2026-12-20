// Powiadomienia push (pg_cron co 15 min): zdarzenia → dopasowanie do tematów i obserwowanych →
// jeden push na użytkownika (zbiorczy przy kilku zdarzeniach, limit dzienny, cisza nocna) → potwierdzenia Expo.
// Wywołanie wymaga klucza secret w nagłówku apikey (verify_jwt = false w config.jsonc).
// Sekrety: EXPO_ACCESS_TOKEN (opcjonalny – gdy w projekcie Expo włączono „enhanced push security”).

import { withSupabase } from '@supabase/server';
import { readEnv } from '../_shared/env.ts';
import { ExpoPushClient } from '../_shared/notify/expo.ts';
import { runNotify } from '../_shared/notify/run.ts';
import { SupabaseNotifyStore } from '../_shared/notify/supabase-store.ts';
import { reportFailure } from '../_shared/report.ts';

export default {
  fetch: withSupabase({ auth: 'secret' }, async (_req, ctx) => {
    const result = await runNotify({
      store: new SupabaseNotifyStore(ctx.supabaseAdmin),
      expo: new ExpoPushClient({ accessToken: readEnv('EXPO_ACCESS_TOKEN') }),
      log: console.log,
    });
    if (result.status !== 'ok') await reportFailure('notify', result.errors);
    return Response.json(result, { status: result.status === 'ok' ? 200 : 500 });
  }),
};
