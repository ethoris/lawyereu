import { describe, expect, it } from 'vitest';
import { loadSeedTopics } from './eli/test-helpers.ts';
import { assignTopicsByText, patternToRegExp } from './topics.ts';

const topics = loadSeedTopics().map((t) => ({ slug: t.slug, title_patterns: t.title_patterns ?? [] }));

describe('patternToRegExp', () => {
  it('dopasowuje od początku słowa, z dowolną końcówką', () => {
    expect(patternToRegExp('podat').test('o podatku dochodowym')).toBe(true);
    expect(patternToRegExp('prac').test('opracowanie planu')).toBe(false);
    expect(patternToRegExp('inspekcj pracy').test('o państwowej inspekcji pracy')).toBe(true);
  });
});

describe('assignTopicsByText – wzorce z seed.sql', () => {
  it('ma wzorce dla każdego tematu', () => {
    expect(topics).toHaveLength(11);
    for (const t of topics) expect(t.title_patterns.length).toBeGreaterThan(0);
  });

  it.each([
    ['Rządowy projekt ustawy o zmianie ustawy – Kodeks pracy', ['praca']],
    ['Poselski projekt ustawy o zmianie ustawy o podatku dochodowym od osób fizycznych', ['podatki']],
    ['Projekt ustawy o zmianie ustawy – Prawo o ruchu drogowym', ['kierowcy']],
    ['Rządowy projekt ustawy o emeryturach i rentach z Funduszu Ubezpieczeń Społecznych', ['emerytury']],
    ['projekt ustawy o zmianie ustawy – Prawo oświatowe oraz ustawy – Karta Nauczyciela', ['edukacja']],
    ['Rządowy projekt ustawy o zmianie ustawy – Kodeks karny', ['karne']],
    ['Projekt ustawy o ochronie praw lokatorów i mieszkaniowym zasobie gminy', ['mieszkanie']],
    ['Rządowy projekt ustawy o refundacji leków', ['zdrowie']],
  ])('%s', (title, expected) => {
    expect(assignTopicsByText(title, topics)).toEqual(expected);
  });

  it('nie łapie słów, które tylko zawierają wzorzec', () => {
    expect(assignTopicsByText('o opracowaniu strategii i szkoleniach dla mieszkańców', topics)).toEqual([]);
  });

  it('pusty tekst – brak tematów', () => {
    expect(assignTopicsByText(null, topics)).toEqual([]);
    expect(assignTopicsByText('   ', topics)).toEqual([]);
  });
});
