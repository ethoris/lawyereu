// Odczyt zmiennych środowiskowych działający w Deno (Edge Functions) i w Node (testy, skrypty).

export function readEnv(name: string): string | undefined {
  const g = globalThis as {
    Deno?: { env: { get(key: string): string | undefined } };
    process?: { env: Record<string, string | undefined> };
  };
  return g.Deno?.env.get(name) ?? g.process?.env[name];
}

export function requireEnv(name: string): string {
  const value = readEnv(name);
  if (!value) throw new Error(`Brak zmiennej środowiskowej ${name}`);
  return value;
}
