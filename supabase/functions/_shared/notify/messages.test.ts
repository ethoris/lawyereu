import { describe, expect, it } from 'vitest';
import { buildPushContent, eventUrl, plural, truncate } from './messages.ts';
import { sampleTitle, TOPIC_NAMES } from './test-helpers.ts';
import type { DeliveryEvent, MatchReason, PendingDelivery } from './types.ts';

const TODAY = '2026-12-18';
const ACT_TITLE = sampleTitle('eli/act_DU_2024_1562.json');
const BILL_TITLE = sampleTitle('sejm/process_1041.json');

let id = 1;
function delivery(event: Partial<DeliveryEvent> & Pick<DeliveryEvent, 'kind'>, reason: MatchReason = 'topic', topic: string | null = 'praca'): PendingDelivery {
  const n = id++;
  const isAct = event.kind === 'act_published' || event.kind === 'act_entry';
  return {
    log_id: n,
    user_id: 'u1',
    reason,
    topic_slug: reason === 'topic' ? topic : null,
    created_at: '2026-12-18T07:00:00Z',
    event: {
      event_key: `${event.kind}:${n}`,
      act_eli: isAct ? 'DU/2026/1245' : null,
      process_term: isAct ? null : 10,
      process_number: isAct ? null : '1041',
      payload: {},
      expires_at: null,
      title: isAct ? ACT_TITLE : BILL_TITLE,
      entry_into_force: null,
      ...event,
    },
  };
}

describe('plural', () => {
  it('polska odmiana: 1, 2–4, 5+, 12–14, 22', () => {
    const f = (n: number) => `${n} ${plural(n, 'akt', 'akty', 'aktów')}`;
    expect([1, 2, 4, 5, 11, 12, 14, 21, 22, 25, 102].map(f)).toEqual([
      '1 akt', '2 akty', '4 akty', '5 aktów', '11 aktów', '12 aktów', '14 aktów', '21 aktów', '22 akty', '25 aktów', '102 akty',
    ]);
  });
});

describe('truncate', () => {
  it('krótki tekst bez zmian, długi – na granicy słowa z wielokropkiem', () => {
    expect(truncate('Ustawa o podatku', 50)).toBe('Ustawa o podatku');
    const t = truncate(ACT_TITLE, 80);
    expect(t.length).toBeLessThanOrEqual(80);
    expect(t.endsWith('…')).toBe(true);
    expect(ACT_TITLE.startsWith(t.slice(0, -1))).toBe(true);
  });
});

describe('eventUrl', () => {
  it('ścieżki Expo Router: /act/DU/rok/poz i /process/kadencja/numer', () => {
    expect(eventUrl({ act_eli: 'DU/2026/1245', process_term: null, process_number: null })).toBe('/act/DU/2026/1245');
    expect(eventUrl({ act_eli: null, process_term: 10, process_number: '2557' })).toBe('/process/10/2557');
  });
});

describe('buildPushContent – pojedyncze zdarzenie', () => {
  it('nowy akt w temacie: tytuł z tematem, treść z datą wejścia w życie, link do aktu', () => {
    const c = buildPushContent([delivery({ kind: 'act_published', entry_into_force: '2027-01-01' })], TOPIC_NAMES, TODAY);
    expect(c.title).toBe('Nowy akt w Dzienniku Ustaw · Praca');
    expect(c.body).toMatch(/^Ustawa z dnia 1 października 2024 r\. o zmianie niektórych ustaw/u);
    expect(c.body).toMatch(/\nWchodzi w życie 1 stycznia 2027 r\.$/u);
    expect(c.data).toEqual({ url: '/act/DU/2026/1245', kind: 'act_published', event_key: expect.any(String) });
  });

  it('nowy akt już obowiązujący / wchodzący dziś', () => {
    expect(buildPushContent([delivery({ kind: 'act_published', entry_into_force: '2026-12-10' })], TOPIC_NAMES, TODAY).body).toMatch(
      /Obowiązuje od 10 grudnia 2026 r\.$/u,
    );
    expect(buildPushContent([delivery({ kind: 'act_published', entry_into_force: TODAY })], TOPIC_NAMES, TODAY).body).toMatch(
      /Wchodzi w życie dzisiaj\.$/u,
    );
  });

  it('zmiana obserwowanego aktu i nowy tekst jednolity', () => {
    expect(buildPushContent([delivery({ kind: 'act_published' }, 'watched_amended')], TOPIC_NAMES, TODAY).title).toBe(
      'Zmiana w obserwowanym akcie',
    );
    expect(buildPushContent([delivery({ kind: 'act_published' }, 'watched_consolidated')], TOPIC_NAMES, TODAY).title).toBe(
      'Nowy tekst jednolity obserwowanego aktu',
    );
  });

  it('jutro wchodzi w życie – całość albo część przepisów', () => {
    expect(buildPushContent([delivery({ kind: 'act_entry', payload: { date: '2026-12-19', staged: false } })], TOPIC_NAMES, TODAY).title).toBe(
      'Jutro wchodzi w życie',
    );
    const staged = buildPushContent(
      [delivery({ kind: 'act_entry', payload: { date: '2026-12-19', staged: true, provisions: 'art. 1 pkt 3 lit. c oraz pkt 5' } })],
      TOPIC_NAMES,
      TODAY,
    );
    expect(staged.title).toBe('Jutro wchodzi w życie część przepisów');
    expect(staged.body).toMatch(/\nDotyczy: art\. 1 pkt 3 lit\. c oraz pkt 5$/u);
  });

  it('projekt: nowy, kolejny etap, zamknięty; link do projektu', () => {
    const fresh = buildPushContent([delivery({ kind: 'process_new' }, 'topic', 'firma')], TOPIC_NAMES, TODAY);
    expect(fresh.title).toBe('Nowy projekt ustawy · Firma i działalność gospodarcza');
    expect(fresh.body).toBe(BILL_TITLE);
    expect(fresh.data.url).toBe('/process/10/1041');

    expect(buildPushContent([delivery({ kind: 'process_step', payload: { step: 'senate' } }, 'watched')], TOPIC_NAMES, TODAY).title).toBe(
      'Ustawa trafiła do Senatu',
    );
    expect(
      buildPushContent([delivery({ kind: 'process_closed', payload: { closed_kind: 'withdrawn' } }, 'watched')], TOPIC_NAMES, TODAY).title,
    ).toBe('Projekt ustawy wycofany');
  });

  it('treść mieści się w limicie Expo (4 KB) nawet przy bardzo długim tytule', () => {
    const c = buildPushContent([delivery({ kind: 'act_published', title: ACT_TITLE.repeat(20) })], TOPIC_NAMES, TODAY);
    expect(c.body.length).toBeLessThanOrEqual(151);
    expect(new TextEncoder().encode(JSON.stringify(c)).length).toBeLessThan(4096);
  });
});

describe('buildPushContent – zbiorczy', () => {
  it('kilka zdarzeń → jeden push z liczbami, tematami i linkiem do „Mój radar”', () => {
    const items = [
      ...Array.from({ length: 5 }, () => delivery({ kind: 'act_published' }, 'topic', 'praca')),
      delivery({ kind: 'act_entry' }, 'topic', 'podatki'),
      delivery({ kind: 'process_step', payload: { step: 'senate' } }, 'topic', 'praca'),
      delivery({ kind: 'process_step', payload: { step: 'president' } }, 'topic', 'praca'),
    ];
    const c = buildPushContent(items, TOPIC_NAMES, TODAY);
    expect(c.title).toBe('8 nowych informacji w Twoim radarze');
    expect(c.body).toBe('5 nowych aktów, 1 akt wchodzi jutro w życie, 2 projekty ustaw na kolejnym etapie. Tematy: Praca, Podatki.');
    expect(c.data).toEqual({ url: '/', kind: 'digest', count: 8 });
  });

  it('obserwowane + zamknięte projekty; bez listy tematów, gdy jest ich więcej niż 3', () => {
    const items = [
      delivery({ kind: 'act_published' }, 'watched_amended'),
      delivery({ kind: 'process_closed', payload: { closed_kind: 'rejected' } }, 'watched'),
      delivery({ kind: 'process_new' }, 'topic', 'praca'),
      delivery({ kind: 'process_new' }, 'topic', 'podatki'),
      delivery({ kind: 'process_new' }, 'topic', 'zdrowie'),
      delivery({ kind: 'process_new' }, 'topic', 'kierowcy'),
    ];
    const c = buildPushContent(items, TOPIC_NAMES, TODAY);
    expect(c.title).toBe('6 nowych informacji w Twoim radarze');
    expect(c.body).toBe(
      '1 nowy akt, 4 nowe projekty ustaw, zakończone prace nad 1 projektem. W tym obserwowane przez Ciebie akty lub projekty.',
    );
  });

  it('2 zdarzenia → „2 nowe informacje”', () => {
    const c = buildPushContent([delivery({ kind: 'act_published' }), delivery({ kind: 'act_published' })], TOPIC_NAMES, TODAY);
    expect(c.title).toBe('2 nowe informacje w Twoim radarze');
    expect(c.body).toBe('2 nowe akty. Tematy: Praca.');
  });
});
