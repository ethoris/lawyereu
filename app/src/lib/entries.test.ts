import { describe, expect, it } from 'vitest';

import acts from '../data/mock/fixtures/acts.json';
import { entriesWithin, entryEvents, nextEntryEvent, type ActEntryFields } from './entries';

const fixture = (eli: string): ActEntryFields => {
  const act = acts.find((a) => a.eli === eli);
  if (!act) throw new Error(`Brak ${eli} w fixture`);
  return act as ActEntryFields;
};

describe('entryEvents (na danych z data/samples przez mappery backendu)', () => {
  it('DU/2026/1713: data główna + dwa etapy z comments', () => {
    const events = entryEvents(fixture('DU/2026/1713'));
    expect(events.map((e) => e.date)).toEqual(['2026-12-31', '2027-09-17', '2027-12-17']);
    expect(events[0]!.provisions).toBeNull();
    expect(events[1]!.provisions).toBe('art. 1 pkt 25 oraz art. 3');
  });

  it('DU/2024/1562: data główna i trzy etapy, rosnąco', () => {
    const events = entryEvents(fixture('DU/2024/1562'));
    expect(events.map((e) => e.date)).toEqual(['2024-11-05', '2025-01-22', '2026-12-14', '2027-01-01']);
  });

  it('obwieszczenie bez dat', () => {
    expect(entryEvents(fixture('DU/2026/1575'))).toEqual([]);
  });
});

describe('nextEntryEvent / entriesWithin', () => {
  it('akt już obowiązujący, ale z etapem w przyszłości', () => {
    const next = nextEntryEvent(fixture('DU/2024/1562'), '2026-12-18');
    expect(next).toEqual({ date: '2027-01-01', provisions: 'art. 1 pkt 3 lit. c oraz pkt 5' });
  });

  it('wszystko już obowiązuje → null', () => {
    expect(nextEntryEvent(fixture('DU/2026/1580'), '2026-12-18')).toBeNull();
  });

  it('okno 30 dni obejmuje obie granice', () => {
    const act: ActEntryFields = {
      entry_into_force: '2026-12-18',
      staged_entry_dates: [
        { date: '2027-01-17', provisions: 'art. 2' },
        { date: '2027-01-18', provisions: 'art. 3' },
      ],
    };
    expect(entriesWithin(act, '2026-12-18', 30).map((e) => e.date)).toEqual(['2026-12-18', '2027-01-17']);
  });

  it('pomija błędne wpisy w staged_entry_dates', () => {
    const act = {
      entry_into_force: null,
      staged_entry_dates: [{ date: 'xx', provisions: 'a' }, { date: '2027-02-30', provisions: 'b' }],
    } as ActEntryFields;
    expect(entryEvents(act)).toEqual([]);
  });
});
