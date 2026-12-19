import { describe, expect, it } from 'vitest';

import {
  collectTargets,
  describeEvent,
  eventPath,
  parseEventKey,
  reasonLabel,
  statusLabel,
} from './notificationLog';

// Klucze w formacie triggerów z supabase/migrations/20261218110000_notifications.sql.
describe('parseEventKey', () => {
  it('akty: publikacja i wejście w życie', () => {
    expect(parseEventKey('act_published:DU/2026/1245')).toEqual({
      kind: 'act_published',
      target: { type: 'act', eli: 'DU/2026/1245' },
      date: null,
      step: null,
    });
    expect(parseEventKey('act_entry:DU/2026/1245:2026-12-19')).toEqual({
      kind: 'act_entry',
      target: { type: 'act', eli: 'DU/2026/1245' },
      date: '2026-12-19',
      step: null,
    });
  });

  it('projekty: nowy, krok, zamknięcie (także numer druku z literą)', () => {
    expect(parseEventKey('process_new:10/2557')).toMatchObject({
      kind: 'process_new',
      target: { type: 'process', term: 10, number: '2557' },
    });
    expect(parseEventKey('process_step:10/2557:senate')).toMatchObject({ kind: 'process_step', step: 'senate' });
    expect(parseEventKey('process_closed:9/8270-z')).toMatchObject({
      target: { type: 'process', term: 9, number: '8270-z' },
    });
  });

  it('prawo UE: nowy akt, wersja skonsolidowana, orzeczenie TSUE', () => {
    const target = { type: 'act', eli: 'EU/32006R0561' };
    expect(parseEventKey('eu_published:EU/32006R0561')).toEqual({ kind: 'eu_published', target, date: null, step: null });
    const tj = parseEventKey('eu_consolidated:EU/32006R0561:2026-12-31');
    expect(tj).toEqual({ kind: 'eu_consolidated', target, date: '2026-12-31', step: null });
    expect(describeEvent(tj)).toBe('Zmieniony tekst aktu UE – wersja z 31 grudnia 2026 r.');
    const ruling = parseEventKey('eu_case:EU/32006R0561:62023CJ0164');
    expect(describeEvent(ruling)).toBe('Nowe orzeczenie TSUE (C-164/23)');
    expect(eventPath(ruling!.target)).toBe('/prawo/EU/32006R0561');
    expect(collectTargets([tj, ruling]).elis).toEqual(['EU/32006R0561']);
  });

  it('nieznane lub uszkodzone klucze → null', () => {
    for (const key of [
      'eu_published:DU/2026/1',
      'eu_consolidated:EU/32006R0561',
      'eu_case:EU/32006R0561',
      'act_published:EU/32006R0561',
      '',
      'digest',
      'unknown:DU/2026/1',
      'act_published:XX/2026/1',
      'act_published:DU/2026/1:2026-01-01',
      'act_entry:DU/2026/1',
      'act_entry:DU/2026/1:jutro',
      'process_step:10/2557',
      'process_new:10/2557:senate',
      'process_new:abc',
    ]) {
      expect(parseEventKey(key)).toBeNull();
    }
    expect(parseEventKey(null)).toBeNull();
  });
});

describe('opisy wpisów historii', () => {
  it('ścieżki ekranów jak data.url w pushu', () => {
    expect(eventPath({ type: 'act', eli: 'DU/2026/1245' })).toBe('/act/DU/2026/1245');
    expect(eventPath({ type: 'process', term: 10, number: '2557' })).toBe('/process/10/2557');
  });

  it('opis zdarzenia', () => {
    expect(describeEvent(parseEventKey('act_entry:DU/2026/1245:2026-12-19'))).toBe('Wchodzi w życie 19 grudnia 2026');
    expect(describeEvent(parseEventKey('process_step:10/1:senate'))).toBe('Projekt ustawy na etapie: Senat');
    expect(describeEvent(parseEventKey('process_step:10/1:nowy_krok'))).toBe('Projekt ustawy na kolejnym etapie');
    expect(describeEvent(parseEventKey('act_published:DU/2026/1'))).toBe('Nowy akt w Dzienniku Ustaw');
    expect(describeEvent(null)).toBe('Powiadomienie');
  });

  it('powód i status', () => {
    expect(reasonLabel('topic', 'Podatki')).toBe('Temat: Podatki');
    expect(reasonLabel('topic')).toBe('Temat');
    expect(reasonLabel('watched_amended')).toBe('Zmienia obserwowany akt');
    expect(reasonLabel('inny')).toBe('inny');
    expect(statusLabel('sent')).toBe('Wysłano');
    expect(statusLabel('no_token')).toContain('Nie wysłano');
  });

  it('cele do pobrania tytułów – bez powtórzeń', () => {
    const keys = [
      'act_published:DU/2026/1',
      'act_entry:DU/2026/1:2026-12-19',
      'process_new:10/5',
      'process_step:10/5:senate',
      'zly-klucz',
    ].map(parseEventKey);
    expect(collectTargets(keys)).toEqual({ elis: ['DU/2026/1'], processes: [{ term: 10, number: '5' }] });
  });
});
