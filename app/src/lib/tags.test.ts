import { describe, expect, it } from 'vitest';

import acts from '../data/mock/fixtures/acts.json';
import topics from '../data/mock/fixtures/topics.json';
import { cardTags } from './tags';

const names = new Map(topics.map((t) => [t.slug, t.name]));

describe('cardTags', () => {
  it('tematy po nazwie, słowa kluczowe bez powtórzeń i z limitem', () => {
    const tags = cardTags(['podatki', 'nieznany'], ['VAT', 'vat ', '', 'Podatki', 'akcyza', 'cło', 'ordynacja'], names);
    expect(tags.topics).toEqual([names.get('podatki')]);
    expect(tags.keywords).toEqual(['VAT', 'akcyza', 'cło']);
    expect(tags.moreKeywords).toBe(1);
  });

  it('bez tematów (jeszcze nie wczytane) – same słowa kluczowe', () => {
    expect(cardTags(['podatki'], ['a', 'b'], new Map())).toEqual({ topics: [], keywords: ['a', 'b'], moreKeywords: 0 });
  });

  it('prawdziwy akt z danych przykładowych', () => {
    const act = acts.find((a) => a.keywords.length > 3)!;
    const tags = cardTags(act.topics, act.keywords, names);
    expect(tags.keywords).toHaveLength(3);
    expect(tags.keywords.length + tags.moreKeywords).toBeLessThanOrEqual(act.keywords.length);
  });
});
