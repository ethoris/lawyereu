import { describe, expect, it } from 'vitest';

import { parseProcessKey, processKey, topicFeed, withMembership } from './myRadar';

const act = (eli: string, promulgation_date: string | null, topics: string[]) => ({ eli, promulgation_date, topics });
const bill = (number: string, change_date: string | null, topics: string[]) => ({ term: 10, number, change_date, topics });

describe('klucze projektów', () => {
  it('processKey / parseProcessKey', () => {
    expect(processKey(10, '8270-z')).toBe('10/8270-z');
    expect(parseProcessKey('10/8270-z')).toEqual({ term: 10, number: '8270-z' });
    expect(parseProcessKey('x')).toBeNull();
  });
});

describe('withMembership', () => {
  const same = (a: string, b: string) => a === b;
  it('dodaje na początek bez duplikatów i usuwa', () => {
    expect(withMembership(['a', 'b'], 'c', true, same)).toEqual(['c', 'a', 'b']);
    expect(withMembership(['a', 'b'], 'b', true, same)).toEqual(['b', 'a']);
    expect(withMembership(['a', 'b'], 'a', false, same)).toEqual(['b']);
    expect(withMembership([], 'a', false, same)).toEqual([]);
  });
});

describe('topicFeed – „Z Twoich tematów”', () => {
  const acts = [
    act('DU/2026/3', '2026-12-16', ['praca']),
    act('DU/2026/2', '2026-12-10', ['podatki']),
    act('DU/2026/1', '2026-12-01', ['zdrowie']),
  ];
  const bills = [bill('20', '2026-12-16T10:00:00+01:00', ['praca']), bill('10', '2026-12-12T09:00:00+01:00', ['podatki', 'praca'])];

  it('od najnowszych; akt przed projektem z tego samego dnia; tylko wybrane tematy', () => {
    const feed = topicFeed(acts, bills, { topics: ['praca', 'podatki'] });
    expect(feed.map((f) => f.key)).toEqual(['act:DU/2026/3', 'bill:10/20', 'bill:10/10', 'act:DU/2026/2']);
  });

  it('pomija obserwowane i duplikaty, ucina do limitu', () => {
    const feed = topicFeed([...acts, acts[0]!], bills, {
      topics: ['praca', 'podatki'],
      watchedElis: ['DU/2026/3'],
      watchedProcesses: ['10/10'],
      limit: 2,
    });
    expect(feed.map((f) => f.key)).toEqual(['bill:10/20', 'act:DU/2026/2']);
  });

  it('bez wybranych tematów – pusto', () => {
    expect(topicFeed(acts, bills, { topics: [] })).toEqual([]);
  });
});
