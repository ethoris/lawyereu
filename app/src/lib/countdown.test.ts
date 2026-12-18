import { describe, expect, it } from 'vitest';

import { daysWord, entryCountdown } from './countdown';

const TODAY = '2026-12-18';

describe('entryCountdown', () => {
  it('przyszłość: „za N dni”', () => {
    const c = entryCountdown('2027-01-01', TODAY);
    expect(c.state).toBe('future');
    expect(c.days).toBe(14);
    expect(c.label).toBe('za 14 dni');
    expect(c.sentence).toBe('Wchodzi w życie 1 stycznia 2027 (za 14 dni)');
  });

  it('jutro i dziś', () => {
    expect(entryCountdown('2026-12-19', TODAY).label).toBe('jutro');
    const today = entryCountdown('2026-12-18', TODAY);
    expect(today.state).toBe('today');
    expect(today.label).toBe('dziś');
    expect(today.days).toBe(0);
  });

  it('przeszłość: „obowiązuje od N dni”', () => {
    const c = entryCountdown('2026-12-15', TODAY);
    expect(c.state).toBe('past');
    expect(c.days).toBe(3);
    expect(c.label).toBe('obowiązuje od 3 dni');
    expect(c.sentence).toBe('Obowiązuje od 15 grudnia 2026 (od 3 dni)');
    expect(entryCountdown('2026-12-17', TODAY).label).toBe('obowiązuje od wczoraj');
  });

  it('liczy przez zmianę roku i lata przestępne', () => {
    expect(entryCountdown('2028-01-01', TODAY).label).toBe('za 379 dni');
    expect(entryCountdown('2028-03-01', '2028-02-28').label).toBe('za 2 dni');
  });

  it('brak daty (np. obwieszczenie) albo błędna data', () => {
    expect(entryCountdown(null, TODAY).state).toBe('unknown');
    expect(entryCountdown('2026-02-31', TODAY).state).toBe('unknown');
    expect(entryCountdown(undefined, TODAY).label).toBe('brak daty');
  });
});

describe('daysWord', () => {
  it('„dzień” tylko dla 1', () => {
    expect(daysWord(1)).toBe('dzień');
    for (const n of [0, 2, 5, 12, 22, 101]) expect(daysWord(n)).toBe('dni');
  });
});
