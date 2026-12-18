import { describe, expect, it } from 'vitest';
import { eventReadiness, indexSubscriptions, matchEvent, subscriptionQuery } from './match.ts';
import { pendingEvent, sampleTitle } from './test-helpers.ts';
import { DEFAULT_NOTIFY_CONFIG as CFG, type Subscriptions } from './types.ts';

const NOW = new Date('2026-12-18T09:00:00Z');
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

describe('eventReadiness', () => {
  it('nowy akt czeka na streszczenie z kolejki', () => {
    const e = pendingEvent({ kind: 'act_published', content_status: 'pending', created_at: hoursAgo(1) });
    expect(eventReadiness(e, NOW, CFG)).toBe('wait');
    expect(eventReadiness({ ...e, content_status: 'processing' }, NOW, CFG)).toBe('wait');
    // nieudana próba – kolejka jeszcze ponowi
    expect(eventReadiness({ ...e, content_status: 'failed' }, NOW, CFG)).toBe('wait');
  });

  it('po streszczeniu (albo pominięciu/odłożeniu) – gotowe', () => {
    for (const s of ['done', 'skipped', 'deferred']) {
      const e = pendingEvent({ kind: 'act_published', content_status: s, created_at: hoursAgo(0.1) });
      expect(eventReadiness(e, NOW, CFG)).toBe('ready');
    }
  });

  it('kolejka stoi dłużej niż 6 h – wysyłamy bez streszczenia', () => {
    const e = pendingEvent({ kind: 'act_published', content_status: 'pending', created_at: hoursAgo(6.5) });
    expect(eventReadiness(e, NOW, CFG)).toBe('ready');
  });

  it('projekt czeka na streszczenie i tematy tak samo', () => {
    const e = pendingEvent({ kind: 'process_new', content_status: 'pending', created_at: hoursAgo(1) });
    expect(eventReadiness(e, NOW, CFG)).toBe('wait');
    expect(eventReadiness({ ...e, content_status: 'done' }, NOW, CFG)).toBe('ready');
  });

  it('„jutro wchodzi w życie” – od razu; po terminie – porzucone', () => {
    const e = pendingEvent({ kind: 'act_entry', content_status: 'pending', expires_at: '2026-12-18T23:00:00Z' });
    expect(eventReadiness(e, NOW, CFG)).toBe('ready');
    expect(eventReadiness({ ...e, expires_at: '2026-12-18T08:00:00Z' }, NOW, CFG)).toBe('drop');
  });

  it('za stare (np. po awarii) albo bez źródła – porzucone', () => {
    expect(eventReadiness(pendingEvent({ kind: 'process_step', created_at: hoursAgo(80) }), NOW, CFG)).toBe('drop');
    expect(eventReadiness(pendingEvent({ kind: 'act_published', source_exists: false }), NOW, CFG)).toBe('drop');
  });
});

describe('subscriptionQuery', () => {
  it('zbiera tematy, ELI (także zmieniane i tekstów jednolitych) i pary (kadencja, numer)', () => {
    const q = subscriptionQuery([
      pendingEvent({ kind: 'act_published', act_eli: 'DU/2026/1466', topics: ['praca'], amended_elis: ['DU/1974/141'] }),
      pendingEvent({ kind: 'act_published', act_eli: 'DU/2026/1245', consolidated_elis: ['DU/1974/141'] }),
      pendingEvent({ kind: 'process_step', process_term: 10, process_number: '1041', topics: ['firma', 'praca'] }),
    ]);
    expect(q).toEqual({
      topics: ['firma', 'praca'],
      actElis: ['DU/1974/141', 'DU/2026/1245', 'DU/2026/1466'],
      processes: [{ term: 10, number: '1041' }],
    });
  });
});

describe('matchEvent', () => {
  const subs: Subscriptions = {
    topics: [
      { user_id: 'u-praca', topic_slug: 'praca' },
      { user_id: 'u-podatki', topic_slug: 'podatki' },
      { user_id: 'u-oba', topic_slug: 'podatki' },
      { user_id: 'u-oba', topic_slug: 'praca' },
      { user_id: 'u-kp', topic_slug: 'praca' },
      { user_id: 'u-firma', topic_slug: 'firma' },
    ],
    acts: [
      { user_id: 'u-kp', eli: 'DU/1974/141' }, // obserwuje Kodeks pracy
      { user_id: 'u-akt', eli: 'DU/2026/1466' },
    ],
    processes: [{ user_id: 'u-proj', term: 10, number: '1041' }],
  };
  const idx = indexSubscriptions(subs);

  it('nowy akt: temat + obserwowany akt zmieniany; każdy użytkownik raz, z najsilniejszym powodem', () => {
    const e = pendingEvent({
      kind: 'act_published',
      act_eli: 'DU/2026/1466',
      topics: ['praca', 'podatki'],
      amended_elis: ['DU/1974/141'],
    });
    expect(matchEvent(e, idx, CFG)).toEqual([
      { user_id: 'u-akt', reason: 'watched', topic_slug: null },
      { user_id: 'u-kp', reason: 'watched_amended', topic_slug: null },
      // pierwszy pasujący temat w kolejności tematów aktu
      { user_id: 'u-oba', reason: 'topic', topic_slug: 'praca' },
      { user_id: 'u-podatki', reason: 'topic', topic_slug: 'podatki' },
      { user_id: 'u-praca', reason: 'topic', topic_slug: 'praca' },
    ]);
  });

  it('obwieszczenie (tekst jednolity): tylko obserwujący akt bazowy, nie temat', () => {
    const e = pendingEvent({
      kind: 'act_published',
      act_eli: 'DU/2026/1245',
      title: sampleTitle('eli/kp_tj_DU_2026_1245.json'),
      act_type: 'Obwieszczenie',
      topics: ['praca'],
      consolidated_elis: ['DU/1974/141'],
    });
    expect(matchEvent(e, idx, CFG)).toEqual([{ user_id: 'u-kp', reason: 'watched_consolidated', topic_slug: null }]);
  });

  it('akt bez tematów i bez obserwujących – nikt', () => {
    expect(matchEvent(pendingEvent({ kind: 'act_published', topics: [] }), idx, CFG)).toEqual([]);
  });

  it('jutro wchodzi w życie: zmiany obserwowanego aktu i tematy', () => {
    const e = pendingEvent({ kind: 'act_entry', topics: ['podatki'], amended_elis: ['DU/1974/141'] });
    expect(matchEvent(e, idx, CFG).map((r) => [r.user_id, r.reason])).toEqual([
      ['u-kp', 'watched_amended'],
      ['u-oba', 'topic'],
      ['u-podatki', 'topic'],
    ]);
  });

  it('projekt: obserwujący projekt i temat', () => {
    const e = pendingEvent({
      kind: 'process_step',
      process_term: 10,
      process_number: '1041',
      title: sampleTitle('sejm/process_1041.json'),
      topics: ['firma'],
      payload: { step: 'second_reading', previous_step: 'first_reading' },
    });
    expect(matchEvent(e, idx, CFG)).toEqual([
      { user_id: 'u-firma', reason: 'topic', topic_slug: 'firma' },
      { user_id: 'u-proj', reason: 'watched', topic_slug: null },
    ]);
  });

  it('projekt z innej kadencji o tym samym numerze – nie pasuje do obserwowanego', () => {
    const e = pendingEvent({ kind: 'process_step', process_term: 9, process_number: '1041', payload: { step: 'senate' } });
    expect(matchEvent(e, idx, CFG)).toEqual([]);
  });

  it('publikacja ustawy: temat dostaje „nowy akt”, więc etap „published” idzie tylko do obserwujących', () => {
    const e = pendingEvent({
      kind: 'process_step',
      process_term: 10,
      process_number: '1041',
      topics: ['firma'],
      payload: { step: 'published', previous_step: 'president' },
    });
    expect(matchEvent(e, idx, CFG)).toEqual([{ user_id: 'u-proj', reason: 'watched', topic_slug: null }]);
  });
});
