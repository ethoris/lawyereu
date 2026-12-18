import { describe, expect, it } from 'vitest';

import processes from '../data/mock/fixtures/processes.json';
import {
  closedLabel,
  processDescriptionText,
  processStatus,
  progressAccessibilityLabel,
  progressSegments,
  type ProcessStatusFields,
} from './legislative';

const proc = (number: string): ProcessStatusFields => {
  const p = processes.find((x) => x.number === number);
  if (!p) throw new Error(`Brak procesu ${number} w fixture`);
  return p as ProcessStatusFields;
};

const states = (p: ProcessStatusFields) => progressSegments(p).map((s) => s.state);

describe('progressSegments', () => {
  it('projekt w toku: kroki przed bieżącym zrobione, bieżący „current”, dalej „todo”', () => {
    expect(states({ current_step: 'second_reading', closed_kind: null, eli: null })).toEqual([
      'done', 'done', 'current', 'todo', 'todo', 'todo', 'todo',
    ]);
  });

  it('opublikowany (258 → DU/2026/1686): wszystkie kroki zrobione', () => {
    expect(states(proc('258'))).toEqual(Array(7).fill('done'));
  });

  it('odrzucony w I czytaniu (3184): krok zatrzymania i reszta pominięta', () => {
    expect(states(proc('3184'))).toEqual(['done', 'stopped', 'skipped', 'skipped', 'skipped', 'skipped', 'skipped']);
  });

  it('wycofany zaraz po wpłynięciu (1041)', () => {
    expect(states(proc('1041'))[0]).toBe('stopped');
  });

  it('nieznany krok traktujemy jak wpłynięcie', () => {
    expect(states({ current_step: 'cos_innego', closed_kind: null, eli: null })[0]).toBe('current');
  });

  it('etykiety kroków w kolejności paska', () => {
    expect(progressSegments(proc('611')).map((s) => s.label)).toEqual([
      'Wpłynięcie', 'I czytanie', 'II czytanie', 'III czytanie', 'Senat', 'Prezydent', 'Publikacja',
    ]);
  });
});

describe('closedLabel / processStatus (closed_kind z backendu)', () => {
  it('odrzucony / wycofany z miejscem zakończenia', () => {
    expect(closedLabel('rejected', 'first_reading')).toBe('Odrzucony w I czytaniu');
    expect(closedLabel('rejected', 'third_reading')).toBe('Odrzucony w III czytaniu');
    expect(closedLabel('withdrawn', 'submitted')).toBe('Wycofany przed I czytaniem');
    expect(closedLabel('veto_upheld', 'president')).toBe('Weto Prezydenta – ustawa nie została ponownie uchwalona');
    expect(closedLabel('other', 'second_reading')).toBe('Prace zakończone bez uchwalenia ustawy');
    expect(closedLabel(null, 'second_reading')).toBeNull();
  });

  it('statusy procesów z próbek', () => {
    expect(processStatus(proc('3184'))).toEqual({ tone: 'closed', label: 'Odrzucony w I czytaniu' });
    expect(processStatus(proc('1041'))).toEqual({ tone: 'closed', label: 'Wycofany przed I czytaniem' });
    expect(processStatus(proc('1424')).label).toBe('Weto Prezydenta – ustawa nie została ponownie uchwalona');
    expect(processStatus(proc('2007'))).toEqual({ tone: 'published', label: 'Opublikowana w Dzienniku Ustaw' });
    // 611: weto, Sejm jeszcze nie rozpatrzył – proces w toku na etapie Prezydenta
    expect(processStatus(proc('611'))).toEqual({ tone: 'progress', label: 'Etap: Prezydent' });
  });

  it('opis dla czytnika ekranu', () => {
    expect(progressAccessibilityLabel(proc('611'))).toBe('Postęp prac: krok 6 z 7, Prezydent');
    expect(progressAccessibilityLabel(proc('3184'))).toBe('Postęp prac: Odrzucony w I czytaniu');
  });
});

describe('processDescriptionText', () => {
  it('opis z API Sejmu – wielka litera, treść bez zmian', () => {
    const p258 = processes.find((p) => p.number === '258')!;
    expect(processDescriptionText(p258.description)).toBe(
      'Projekt dotyczy umożliwienia wypłaty rekompensat ze środków budżetu państwa, za szkody wyrządzone przez ptaki roślinożerne w uprawach na gruntach ornych oraz kormorana na gruntach pod stawami rybnymi',
    );
    expect(processDescriptionText('  projekt  dotyczy\n zmian ')).toBe('Projekt dotyczy zmian');
  });

  it('brak opisu', () => {
    expect(processDescriptionText(null)).toBeNull();
    expect(processDescriptionText(undefined)).toBeNull();
    expect(processDescriptionText('   ')).toBeNull();
    // informacja rządowa (druk 2557) nie ma opisu w API
    expect(processes.find((p) => p.number === '2557')!.description).toBeNull();
  });
});
