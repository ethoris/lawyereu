import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { nextEntryDate, parseStagedEntryDates } from './entry-dates.ts';
import type { EliAct } from './types.ts';

const sample = (name: string): EliAct =>
  JSON.parse(readFileSync(`data/samples/eli/${name}`, 'utf-8')) as EliAct;

describe('parseStagedEntryDates', () => {
  it('rozpoznaje numerowane etapy z prawdziwego aktu DU/2024/1562', () => {
    const dates = parseStagedEntryDates(sample('act_DU_2024_1562.json').comments);
    expect(dates.length).toBeGreaterThanOrEqual(2);
    expect(dates).toContainEqual({ date: '2027-01-01', provisions: 'art. 1 pkt 3 lit. c oraz pkt 5' });
    expect(dates).toContainEqual({
      date: '2025-01-22',
      provisions: 'art. 2, art. 7 ust. 2, art. 8 ust. 2 i art. 9 ust. 2',
    });
    // posortowane rosnąco
    expect([...dates].map((d) => d.date)).toEqual(dates.map((d) => d.date).sort());
  });

  it('rozpoznaje pojedyncze zdanie bez numeracji (KPK, DU/1997/555)', () => {
    expect(parseStagedEntryDates(sample('act_orig_DU_1997_555.json').comments)).toEqual([
      { date: '2003-01-01', provisions: 'Art. 647, 650 par. 3 i art. 674 par. 3' },
    ]);
  });

  it('pomija zdania bez konkretnej daty i puste wejście', () => {
    expect(parseStagedEntryDates('art. 5 wchodzi w życie po upływie 3 miesięcy od dnia ogłoszenia.')).toEqual([]);
    expect(parseStagedEntryDates(undefined)).toEqual([]);
    expect(parseStagedEntryDates('')).toEqual([]);
  });

  it('obsługuje formę „wchodzą” i średnik w jednej linii', () => {
    expect(
      parseStagedEntryDates('1) art. 1 wchodzi w życie z dniem 1 marca 2027 r.; 2) art. 2 i 3 wchodzą w życie z dniem 15 września 2027 r.'),
    ).toEqual([
      { date: '2027-03-01', provisions: 'art. 1' },
      { date: '2027-09-15', provisions: 'art. 2 i 3' },
    ]);
  });
});

describe('nextEntryDate', () => {
  const staged = [
    { date: '2025-01-22', provisions: 'art. 2' },
    { date: '2027-01-01', provisions: 'art. 1 pkt 3' },
  ];

  it('wybiera najbliższą przyszłą datę z głównej i etapów', () => {
    expect(nextEntryDate('2024-11-05', staged, '2026-12-17')).toBe('2027-01-01');
    expect(nextEntryDate('2024-11-05', staged, '2024-10-01')).toBe('2024-11-05');
  });

  it('dzisiejsza data się liczy, przeszłe nie', () => {
    expect(nextEntryDate('2026-12-17', [], '2026-12-17')).toBe('2026-12-17');
    expect(nextEntryDate('2024-11-05', [], '2026-12-17')).toBeNull();
    expect(nextEntryDate(null, [], '2026-12-17')).toBeNull();
  });
});
