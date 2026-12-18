import { describe, expect, it } from 'vitest';
import { loadProcess, loadProcessList } from './fixtures.test-helpers.ts';
import { processToRow, stagesToRows, UNKNOWN_STAGE_TYPE } from './map.ts';

const fetchedAt = new Date('2026-12-17T20:00:00Z');

describe('processToRow', () => {
  it('szczegóły 258 → wiersz processes', () => {
    const p = loadProcess('258');
    const row = processToRow(p, { fetchedAt });
    expect(p.description).toMatch(/^projekt dotyczy/);
    expect(row).toEqual({
      term: 10,
      number: '258',
      title: 'Poselski projekt ustawy o rekompensatach za szkody wyrządzone przez ptaki',
      title_final: 'o zmianie ustawy o ochronie przyrody oraz niektórych innych ustaw',
      document_type: 'projekt ustawy',
      document_type_enum: 'BILL',
      passed: true,
      current_step: 'published',
      closed_outcome: null,
      closed_kind: null,
      eli: 'DU/2026/1686',
      urgency_status: 'NORMAL',
      description: p.description,
      process_start_date: '2024-01-22',
      closure_date: '2026-11-19',
      change_date: '2026-12-16T08:24:41.000Z',
      source_url: 'https://api.sejm.gov.pl/sejm/term10/processes/258',
      raw: p,
      fetched_at: '2026-12-17T20:00:00.000Z',
    });
  });

  it('2557 (informacja rządowa): brak documentTypeEnum/closureDate → null', () => {
    const row = processToRow(loadProcess('2557'), { fetchedAt });
    expect(row).toMatchObject({
      document_type: 'informacja rządowa',
      document_type_enum: null,
      closure_date: null,
      title_final: null,
      eli: null,
      current_step: 'submitted',
      closed_outcome: null,
    });
  });

  it('3184: zakończony bez publikacji', () => {
    expect(processToRow(loadProcess('3184'), { fetchedAt })).toMatchObject({
      passed: false,
      current_step: 'first_reading',
      closed_outcome: 'Odrzucono',
      closed_kind: 'rejected',
      closure_date: '2026-12-03',
    });
  });

  it('element listy: bez etapów nie nadpisuje current_step/closed_outcome (chyba że opublikowany)', () => {
    const list = loadProcessList();
    const withoutEli = list.find((p) => p.number === '223');
    const withEli = list.find((p) => p.number === '258');
    if (!withoutEli || !withEli) throw new Error('brak rekordów w próbce');

    const a = processToRow(withoutEli, { fetchedAt });
    expect('current_step' in a).toBe(false);
    expect('closed_outcome' in a).toBe(false);
    expect('closed_kind' in a).toBe(false);
    expect(a.raw).toBe(withoutEli);
    expect(a.source_url).toBe('https://api.sejm.gov.pl/sejm/term10/processes/223');

    const b = processToRow(withEli, { fetchedAt });
    expect(b.current_step).toBe('published');
    expect('closed_outcome' in b).toBe(false);
  });

  it('każdy element próbki listy daje poprawny wiersz', () => {
    for (const p of loadProcessList()) {
      const row = processToRow(p, { fetchedAt });
      expect(row.change_date).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.000Z$/);
      expect(row.term).toBe(10);
    }
  });
});

describe('stagesToRows', () => {
  it('258 → 23 wiersze process_stages', () => {
    const rows = stagesToRows(loadProcess('258'));
    expect(rows).toHaveLength(23);
    expect(rows[0]).toEqual({
      term: 10,
      number: '258',
      ordinal: 1,
      parent_ordinal: null,
      stage_name: 'Projekt wpłynął do Sejmu',
      stage_type: 'Start',
      stage_date: '2024-01-22',
      sitting_num: null,
      decision: null,
      step: 'submitted',
      raw: { date: '2024-01-22', stageName: 'Projekt wpłynął do Sejmu', printNumber: '258', stageType: 'Start' },
    });

    const third = rows.find((r) => r.stage_name === 'III czytanie na posiedzeniu Sejmu');
    expect(third).toMatchObject({ ordinal: 13, sitting_num: 66, decision: 'uchwalono', step: 'third_reading' });
    expect('children' in (third?.raw ?? {})).toBe(false);

    const voting = rows.find((r) => r.stage_type === 'Voting');
    expect(voting).toMatchObject({ ordinal: 14, parent_ordinal: 13, sitting_num: 66, step: null });

    const senate = rows.find((r) => r.stage_type === 'SenatePosition');
    expect(senate).toMatchObject({ decision: 'wniósł poprawkę', step: 'senate' });

    const end = rows[rows.length - 1];
    expect(end).toMatchObject({ stage_type: 'End', stage_name: 'Uchwalono', stage_date: null, step: null });

    expect(rows.filter((r) => r.step === 'president').map((r) => r.stage_type)).toEqual(['ToPresident', 'PresidentSignature']);
  });

  it('etap bez stageType → Unknown', () => {
    const p = loadProcess('2557');
    const rows = stagesToRows({ ...p, stages: [...p.stages, { stageName: 'Rozpatrywanie na forum Sejmu' }] });
    expect(rows[rows.length - 1]).toMatchObject({ stage_type: UNKNOWN_STAGE_TYPE, stage_date: null, step: null });
  });
});
