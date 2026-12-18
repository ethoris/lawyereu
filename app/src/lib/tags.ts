// Znaczniki na karcie aktu: tematy aplikacji i kilka słów kluczowych ISAP.

export interface CardTags {
  topics: string[];
  keywords: string[];
  /** Ile słów kluczowych nie zmieściło się na karcie. */
  moreKeywords: number;
}

const norm = (s: string): string => s.trim().toLocaleLowerCase('pl');

/**
 * Tematy (nazwy w kolejności z aktu; nieznane slugi pomijamy) i do `maxKeywords` słów kluczowych ISAP –
 * bez pustych, powtórzeń i słów równych nazwie tematu.
 */
export function cardTags(
  topicSlugs: readonly string[],
  keywords: readonly string[],
  topicNames: ReadonlyMap<string, string>,
  maxKeywords = 3,
): CardTags {
  const topics = topicSlugs.map((s) => topicNames.get(s)).filter((n): n is string => Boolean(n));
  const seen = new Set(topics.map(norm));
  const unique: string[] = [];
  for (const k of keywords) {
    const key = norm(k);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(k.trim());
  }
  return { topics, keywords: unique.slice(0, maxKeywords), moreKeywords: Math.max(0, unique.length - maxKeywords) };
}
