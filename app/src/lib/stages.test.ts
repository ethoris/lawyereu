import { describe, expect, it } from 'vitest';

import stages from '../data/mock/fixtures/process_stages.json';
import { buildTimeline, lastStageDate } from './stages';

const of = (number: string) => stages.filter((s) => s.number === number);

describe('buildTimeline', () => {
  it('zachowuje kolejność i liczy głębokość z parent_ordinal (proces 3184)', () => {
    const timeline = buildTimeline(of('3184'));
    expect(timeline.map((t) => t.stage.ordinal)).toEqual([...timeline.map((t) => t.stage.ordinal)].sort((a, b) => a - b));
    expect(timeline[0]!.depth).toBe(0);
    expect(timeline[0]!.stepLabel).toBe('Wpłynięcie');
    for (const item of timeline) {
      if (item.stage.parent_ordinal === null) expect(item.depth).toBe(0);
      else expect(item.depth).toBeGreaterThan(0);
    }
  });

  it('nie zapętla się przy błędnych danych', () => {
    const broken = [
      { ordinal: 1, parent_ordinal: 2, stage_name: 'A', stage_date: null, decision: null, step: null },
      { ordinal: 2, parent_ordinal: 1, stage_name: 'B', stage_date: null, decision: null, step: null },
    ];
    expect(buildTimeline(broken).map((t) => t.depth)).toEqual([1, 1]);
  });
});

describe('lastStageDate', () => {
  it('najpóźniejsza data etapu', () => {
    const last = lastStageDate(of('258'));
    expect(last).not.toBeNull();
    for (const s of of('258')) if (s.stage_date) expect(s.stage_date <= last!).toBe(true);
    expect(lastStageDate([])).toBeNull();
  });
});
