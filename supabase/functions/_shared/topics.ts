// Przypisanie tematów po tekście (tytuł, opis) – dla projektów ustaw, które nie mają słów kluczowych ISAP,
// i dla aktów, których słowa kluczowe nie trafiły w żaden temat.
//
// Wzorzec to początek słowa lub fraza z początków słów: 'podat' łapie „podatek”, „podatkowy”;
// 'inspekcj pracy' łapie „Inspekcji Pracy”. Dopasowanie od początku słowa, więc 'prac' nie złapie „opracowania”.
// Bez paczek – działa w Deno i w Node.

export interface TopicPatterns {
  slug: string;
  title_patterns: readonly string[];
}

const LETTER = '\\p{L}\\p{N}';

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Wzorzec → wyrażenie: każde słowo to początek słowa w tekście, słowa rozdzielone białymi znakami. */
export function patternToRegExp(pattern: string): RegExp {
  const words = pattern.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const body = words.map((w) => `${escapeRegExp(w)}[${LETTER}]*`).join('\\s+');
  return new RegExp(`(?<![${LETTER}])${body}`, 'u');
}

const cache = new Map<string, RegExp>();
function compiled(pattern: string): RegExp {
  let re = cache.get(pattern);
  if (!re) {
    re = patternToRegExp(pattern);
    cache.set(pattern, re);
  }
  return re;
}

/** Slugi tematów, których choć jeden wzorzec występuje w tekście (posortowane, bez powtórzeń). */
export function assignTopicsByText(text: string | null | undefined, topics: readonly TopicPatterns[]): string[] {
  const haystack = (text ?? '').toLowerCase();
  if (!haystack.trim()) return [];
  const found = new Set<string>();
  for (const topic of topics) {
    if (topic.title_patterns.some((p) => p.trim() && compiled(p).test(haystack))) found.add(topic.slug);
  }
  return [...found].sort();
}
