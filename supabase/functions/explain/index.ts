// Objaśnienie przepisu kodeksu: POST { code_eli: 'DU/1974/141', path: 'art=22/par=1' }.
// Z cache (explanations, kind 'ai', ta sama treść przepisu i wersja promptu) albo nowa generacja (Claude Sonnet)
// z limitem nowych generacji na użytkownika i na cały serwis na dobę. Odpowiedź zawsze z etykietą AI i linkiem ISAP.
// Wywołujący: aplikacja z JWT użytkownika (anonimowego) – auth: 'user'.
// Sekrety: ANTHROPIC_API_KEY (wymagany), EXPLAIN_MODEL (domyślnie claude-sonnet-5-5),
// EXPLAIN_USER_DAILY_LIMIT (domyślnie 20), EXPLAIN_GLOBAL_DAILY_LIMIT (domyślnie 500).

import Anthropic from '@anthropic-ai/sdk';
import { withSupabase } from '@supabase/server';
import { readEnv, requireEnv } from '../_shared/env.ts';
import { EXPLAIN_PROMPT_VERSION, explainModel, generateExplanation } from '../_shared/explain/explain.ts';
import { ExplainError, explainProvision, parseExplainRequest } from '../_shared/explain/service.ts';
import { SupabaseExplainStore } from '../_shared/explain/supabase-store.ts';

const positiveInt = (name: string): number | undefined => {
  const n = Number(readEnv(name));
  return Number.isInteger(n) && n > 0 ? n : undefined;
};

const errorResponse = (status: number, code: string, message: string) =>
  Response.json({ error: code, message }, { status });

export default {
  fetch: withSupabase({ auth: 'user' }, async (req, ctx) => {
    if (req.method !== 'POST') return errorResponse(405, 'method_not_allowed', 'Użyj POST');
    const userId = ctx.userClaims?.id;
    if (!userId) return errorResponse(401, 'unauthorized', 'Brak użytkownika');

    try {
      const request = parseExplainRequest(await req.json().catch(() => null));
      const model = explainModel();
      let client: Anthropic | null = null;
      const result = await explainProvision(userId, request, {
        store: new SupabaseExplainStore(ctx.supabaseAdmin),
        // klient tworzony dopiero przy generacji – trafienia w cache nie potrzebują klucza API
        generate: (input) => {
          client ??= new Anthropic({ apiKey: requireEnv('ANTHROPIC_API_KEY') });
          return generateExplanation(client, input, { model });
        },
        promptVersion: EXPLAIN_PROMPT_VERSION,
        userDailyLimit: positiveInt('EXPLAIN_USER_DAILY_LIMIT'),
        globalDailyLimit: positiveInt('EXPLAIN_GLOBAL_DAILY_LIMIT'),
        log: (m) => console.log(m),
      });
      return Response.json(result);
    } catch (e) {
      if (e instanceof ExplainError) return errorResponse(e.status, e.code, e.message);
      console.error('explain:', e instanceof Error ? e.message : String(e));
      return errorResponse(500, 'internal', 'Nie udało się przygotować objaśnienia – spróbuj później');
    }
  }),
};
