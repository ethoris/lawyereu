import { describe, expect, it } from 'vitest';
import { loadProcess } from './fixtures.test-helpers.ts';
import { CLOSED_GENERIC, classifyOutcome, computeProgress, flattenStages, stageToStep } from './stages.ts';
import type { ProcessDetails } from './types.ts';

describe('flattenStages', () => {
  it('spłaszcza drzewo process_258 w głąb, zachowując kolejność API', () => {
    const flat = flattenStages(loadProcess('258').stages);
    expect(flat).toHaveLength(23);
    expect(flat.map((f) => f.ordinal)).toEqual(Array.from({ length: 23 }, (_, i) => i + 1));
    expect(flat.slice(0, 5).map((f) => [f.ordinal, f.parent_ordinal, f.depth, f.stage.stageType])).toEqual([
      [1, null, 0, 'Start'],
      [2, null, 0, 'ReadingReferral'],
      [3, 2, 1, 'Referral'],
      [4, 2, 1, 'Referral'],
      [5, null, 0, 'Reading'],
    ]);
    // III czytanie (13) z głosowaniem (14) jako dzieckiem
    expect(flat[12]?.stage.stageName).toBe('III czytanie na posiedzeniu Sejmu');
    expect(flat[13]).toMatchObject({ ordinal: 14, parent_ordinal: 13, depth: 1 });
    expect(flat[13]?.stage.stageType).toBe('Voting');
    expect(flat[22]).toMatchObject({ ordinal: 23, parent_ordinal: null });
    expect(flat[22]?.stage.stageType).toBe('End');
    expect(flat.filter((f) => f.parent_ordinal === null)).toHaveLength(loadProcess('258').stages.length);
  });

  it('obsługuje zagnieżdżenie wielopoziomowe i pustą listę', () => {
    expect(flattenStages([])).toEqual([]);
    const flat = flattenStages([
      { stageName: 'a', children: [{ stageName: 'b', children: [{ stageName: 'c' }] }, { stageName: 'd' }] },
      { stageName: 'e' },
    ]);
    expect(flat.map((f) => [f.stage.stageName, f.ordinal, f.parent_ordinal, f.depth])).toEqual([
      ['a', 1, null, 0],
      ['b', 2, 1, 1],
      ['c', 3, 2, 2],
      ['d', 4, 1, 1],
      ['e', 5, null, 0],
    ]);
  });
});

describe('stageToStep', () => {
  it.each([
    [{ stageType: 'Start', stageName: 'Projekt wpłynął do Sejmu' }, 'submitted'],
    [{ stageType: 'ReadingReferral', stageName: 'Skierowano do I czytania w komisjach' }, null],
    [{ stageType: 'ReadingReferral', stageName: 'Skierowano do I czytania na posiedzeniu Sejmu' }, null],
    [{ stageType: 'Reading', stageName: 'I czytanie w komisjach' }, 'first_reading'],
    [{ stageType: 'SejmReading', stageName: 'I czytanie na posiedzeniu Sejmu' }, 'first_reading'],
    [{ stageType: 'SejmReading', stageName: 'II czytanie na posiedzeniu Sejmu' }, 'second_reading'],
    [{ stageType: 'SejmReading', stageName: 'III czytanie na posiedzeniu Sejmu' }, 'third_reading'],
    [{ stageType: 'SejmReading', stageName: 'Coś innego' }, null],
    [{ stageType: 'Voting', stageName: 'Głosowanie' }, null],
    [{ stageType: 'CommitteeWork', stageName: 'Praca w komisjach po I czytaniu' }, null],
    [{ stageType: 'SenatePosition', stageName: 'Stanowisko Senatu' }, 'senate'],
    [{ stageType: 'SenatePositionConsideration', stageName: 'Rozpatrywanie na forum Sejmu stanowiska Senatu' }, 'senate'],
    [{ stageType: 'ToPresident', stageName: 'Ustawę przekazano Prezydentowi do podpisu' }, 'president'],
    [{ stageType: 'PresidentSignature', stageName: 'Prezydent podpisał ustawę' }, 'president'],
    [{ stageType: 'Veto', stageName: 'Wniosek Prezydenta (weto)' }, 'president'],
    [{ stageType: 'PresidentMotionConsideration', stageName: 'Rozpatrywanie na forum Sejmu wniosku Prezydenta' }, 'president'],
    [{ stageType: 'PresidentToTribunal', stageName: 'Prezydent skierował ustawę do Trybunału Konstytucyjnego' }, 'president'],
    [{ stageType: 'End', stageName: 'Uchwalono' }, null],
    [{ stageName: 'Rozpatrywanie na forum Sejmu' }, null],
  ] as const)('%o → %s', (stage, step) => {
    expect(stageToStep(stage)).toBe(step);
  });
});

describe('computeProgress', () => {
  it('258: opublikowany (passed + ELI)', () => {
    expect(computeProgress(loadProcess('258'))).toEqual({
      current_step: 'published',
      closed_outcome: null,
      closed_kind: null,
    });
  });

  it('2007: opublikowany (I czytanie na posiedzeniu Sejmu, nie w komisjach)', () => {
    const p = loadProcess('2007');
    expect(computeProgress(p).current_step).toBe('published');
    expect(computeProgress({ ...p, ELI: undefined }).current_step).toBe('president');
  });

  it('611: passed bez ELI, weto czeka na Sejm → prezydent, nie zakończony', () => {
    expect(computeProgress(loadProcess('611'))).toEqual({
      current_step: 'president',
      closed_outcome: null,
      closed_kind: null,
    });
  });

  it('2557: w toku, tylko skierowanie do I czytania → wpłynięcie', () => {
    expect(computeProgress(loadProcess('2557'))).toEqual({
      current_step: 'submitted',
      closed_outcome: null,
      closed_kind: null,
    });
  });

  it('3184: odrzucony w I czytaniu', () => {
    expect(computeProgress(loadProcess('3184'))).toEqual({
      current_step: 'first_reading',
      closed_outcome: 'Odrzucono',
      closed_kind: 'rejected',
    });
  });

  it('1041: wycofany przed I czytaniem', () => {
    expect(computeProgress(loadProcess('1041'))).toEqual({
      current_step: 'submitted',
      closed_outcome: 'Wycofano',
      closed_kind: 'withdrawn',
    });
  });

  it('1424: weto nieodrzucone przez Sejm', () => {
    expect(computeProgress(loadProcess('1424'))).toEqual({
      current_step: 'president',
      closed_outcome: 'nie uchwalona ponownie po wecie Prezydenta',
      closed_kind: 'veto_upheld',
    });
  });

  it('proces nie-ustawowy zamknięty bez etapu End i bez stageType (kształt jak proces 105)', () => {
    const p: ProcessDetails = {
      term: 10,
      number: '105',
      title: 'Poselski wniosek o odwołanie wicemarszałka Sejmu',
      documentType: 'wniosek',
      passed: false,
      closureDate: '2024-01-17',
      changeDate: '2024-01-18T10:15:24',
      links: [],
      stages: [
        { date: '2023-12-12', stageName: 'Projekt wpłynął do Sejmu', printNumber: '105', stageType: 'Start' },
        { date: '2023-12-12', stageName: 'Skierowano do I czytania na posiedzeniu Sejmu', stageType: 'ReadingReferral' },
        { stageName: 'Rozpatrywanie na forum Sejmu' },
      ],
    };
    expect(computeProgress(p)).toEqual({ current_step: 'submitted', closed_outcome: CLOSED_GENERIC, closed_kind: 'other' });
    expect(computeProgress({ ...p, closureDate: undefined }).closed_outcome).toBeNull();
  });

  it('End „Uchwalono” przy passed=false nie oznacza zakończenia bez publikacji', () => {
    const p = loadProcess('2007');
    expect(computeProgress({ ...p, passed: false, ELI: undefined }).closed_outcome).toBeNull();
  });
});

describe('classifyOutcome', () => {
  it.each([
    ['Odrzucono', 'rejected'],
    ['Wycofano', 'withdrawn'],
    ['nie uchwalona ponownie po wecie Prezydenta', 'veto_upheld'],
    ['Zakończono rozpatrywanie', 'other'],
  ] as const)('%s → %s', (text, kind) => {
    expect(classifyOutcome(text)).toBe(kind);
  });
});
