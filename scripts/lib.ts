// Wspólne elementy skryptów offline (Node 24: node --experimental-transform-types scripts/….ts).
// Sekrety tylko ze zmiennych środowiskowych – nigdy z argumentów ani plików w repo.

import { createHash } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requireEnv } from '../supabase/functions/_shared/env.ts';

/** Klient z kluczem secret (omija RLS) – tylko do skryptów uruchamianych lokalnie przez operatora. */
export function adminClient(): SupabaseClient {
  return createClient(requireEnv('SUPABASE_URL'), requireEnv('SUPABASE_SECRET_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  return createHash('sha256').update(bytes).digest('hex');
}

export interface Args {
  flags: Set<string>;
  options: Map<string, string>;
  positional: string[];
}

/** `--flag`, `--key=value`, reszta pozycyjnie. */
export function parseArgs(argv: readonly string[]): Args {
  const flags = new Set<string>();
  const options = new Map<string, string>();
  const positional: string[] = [];
  for (const a of argv) {
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) options.set(a.slice(2, eq), a.slice(eq + 1));
      else flags.add(a.slice(2));
    } else positional.push(a);
  }
  return { flags, options, positional };
}

export function intOption(args: Args, name: string, fallback: number): number {
  const raw = args.options.get(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0) throw new Error(`--${name} musi być liczbą całkowitą ≥ 0`);
  return n;
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
