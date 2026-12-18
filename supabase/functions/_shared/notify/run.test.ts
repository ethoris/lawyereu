import { describe, expect, it } from 'vitest';
import { ExpoPushClient, type ExpoPushMessage, type ExpoPushTicket, type FetchFn } from './expo.ts';
import { canPushNow, checkReceipts, deliverPending, fanOutEvents, runNotify } from './run.ts';
import { FakeNotifyStore, pendingEvent, sampleTitle } from './test-helpers.ts';
import { DEFAULT_NOTIFY_CONFIG as CFG } from './types.ts';

// 10:00 w Polsce (zima, UTC+1)
const T0 = new Date('2026-12-18T09:00:00Z');
const MIN = 60_000;
const HOUR = 60 * MIN;
const at = (ms: number) => new Date(T0.getTime() + ms);

/** Zegar, który testy przesuwają; FakeStore stempluje nim wpisy. */
function clock(start = T0) {
  let now = start;
  return {
    now: () => now,
    set: (d: Date) => {
      now = d;
    },
  };
}

type Responder = (messages: ExpoPushMessage[], call: number) => { status?: number; json: unknown };

/** Prawdziwy ExpoPushClient na atrapie fetch – sprawdzamy całą ścieżkę z HTTP włącznie. */
function fakeExpo(respond?: Responder, receipts: Record<string, unknown> = {}) {
  const sends: ExpoPushMessage[][] = [];
  const receiptCalls: string[][] = [];
  let ticketSeq = 1;
  const okAll: Responder = (msgs) => ({ json: { data: msgs.map(() => ({ status: 'ok', id: `ticket-${ticketSeq++}` })) } });
  const fetchFn: FetchFn = async (url, init) => {
    const body = JSON.parse(String(init.body));
    if (url.endsWith('/getReceipts')) {
      receiptCalls.push(body.ids);
      return Response.json({ data: receipts });
    }
    sends.push(body);
    const r = (respond ?? okAll)(body, sends.length);
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200 });
  };
  return { client: new ExpoPushClient({ fetch: fetchFn }), sends, receiptCalls };
}

const token = (u: string, n = 1) => `ExponentPushToken[${u}-${n}]`;

function storeWithUsers(c: ReturnType<typeof clock>, users: string[], topic = 'praca') {
  const store = new FakeNotifyStore(c.now);
  for (const u of users) {
    store.subs.topics.push({ user_id: u, topic_slug: topic });
    store.tokens.push({ user_id: u, token: token(u) });
  }
  return store;
}

describe('fanOutEvents', () => {
  it('dopasowuje gotowe zdarzenia, czekające zostawia, porzucone oznacza', async () => {
    const c = clock();
    const store = storeWithUsers(c, ['u1']);
    store.subs.acts.push({ user_id: 'u2', eli: 'DU/1974/141' });
    store.addEvent(pendingEvent({ id: 1, kind: 'act_published', topics: ['praca'], amended_elis: ['DU/1974/141'] }));
    store.addEvent(pendingEvent({ id: 2, kind: 'act_published', topics: ['praca'], content_status: 'pending', created_at: at(-HOUR).toISOString() }));
    store.addEvent(pendingEvent({ id: 3, kind: 'act_published', topics: ['praca'], source_exists: false }));

    const r = await fanOutEvents(store, c.now(), CFG);

    expect(r).toEqual({ ready: 1, waiting: 1, dropped: 1, recipients: 2 });
    expect(store.log.map((l) => [l.user_id, l.event_id, l.reason])).toEqual([
      ['u1', 1, 'topic'],
      ['u2', 1, 'watched_amended'],
    ]);
    expect(store.events.filter((e) => e.processed).map((e) => e.id)).toEqual([1, 3]);
  });

  it('deduplikacja: ponowne rozesłanie (np. po awarii przed oznaczeniem) nie tworzy drugiego wpisu', async () => {
    const c = clock();
    const store = storeWithUsers(c, ['u1']);
    store.addEvent(pendingEvent({ id: 1, kind: 'act_published', topics: ['praca'] }));
    await fanOutEvents(store, c.now(), CFG);
    store.events[0]!.processed = false; // symulacja: log zapisany, znacznik nie
    await fanOutEvents(store, c.now(), CFG);
    expect(store.log).toHaveLength(1);
  });
});

describe('canPushNow', () => {
  it('limit dzienny i minimalny odstęp', () => {
    const now = T0;
    expect(canPushNow([], now, CFG)).toBe(true);
    expect(canPushNow([at(-2 * HOUR).toISOString()], now, CFG)).toBe(false);
    expect(canPushNow([at(-4 * HOUR).toISOString()], now, CFG)).toBe(true);
    const three = [at(-20 * HOUR), at(-12 * HOUR), at(-5 * HOUR)].map((d) => d.toISOString());
    expect(canPushNow(three, now, CFG)).toBe(false);
    // najstarszy wypadł z okna 24 h
    expect(canPushNow([at(-25 * HOUR), at(-12 * HOUR), at(-5 * HOUR)].map((d) => d.toISOString()), now, CFG)).toBe(true);
  });
});

describe('deliverPending', () => {
  it('grupowanie: kilka zdarzeń użytkownika → jeden push zbiorczy na każdy token', async () => {
    const c = clock();
    const store = storeWithUsers(c, ['u1']);
    store.tokens.push({ user_id: 'u1', token: token('u1', 2) }); // drugie urządzenie
    for (let i = 1; i <= 5; i++) store.addEvent(pendingEvent({ id: i, kind: 'act_published', topics: ['praca'] }));
    await fanOutEvents(store, c.now(), CFG);
    c.set(at(31 * MIN));
    const expo = fakeExpo();

    const stats = await deliverPending(store, expo.client, c.now(), CFG);

    expect(stats).toMatchObject({ pushes: 1, messages: 2, failed: 0, retry: 0 });
    expect(expo.sends).toHaveLength(1);
    expect(expo.sends[0]!.map((m) => m.to)).toEqual([token('u1'), token('u1', 2)]);
    expect(expo.sends[0]![0]).toMatchObject({
      title: '5 nowych informacji w Twoim radarze',
      body: '5 nowych aktów. Tematy: Praca.',
      data: { url: '/', kind: 'digest', count: 5 },
      sound: 'default',
      ttl: CFG.ttlSeconds,
    });
    expect(store.pushes).toHaveLength(1);
    expect(store.log.every((l) => l.status === 'sent' && l.push_id === store.pushes[0]!.id)).toBe(true);
    expect(store.tickets.map((t) => t.token)).toEqual([token('u1'), token('u1', 2)]);
  });

  it('pojedyncze zdarzenie → konkretny push z linkiem do aktu', async () => {
    const c = clock();
    const store = storeWithUsers(c, ['u1']);
    store.addEvent(
      pendingEvent({ id: 7, kind: 'act_published', act_eli: 'DU/2024/1562', title: sampleTitle('eli/act_DU_2024_1562.json'), topics: ['praca'] }),
      '2024-11-05',
    );
    await fanOutEvents(store, c.now(), CFG);
    c.set(at(45 * MIN));
    const expo = fakeExpo();
    await deliverPending(store, expo.client, c.now(), CFG);
    expect(expo.sends[0]![0]).toMatchObject({
      title: 'Nowy akt w Dzienniku Ustaw · Praca',
      data: { url: '/act/DU/2024/1562', kind: 'act_published' },
    });
    expect(expo.sends[0]![0]!.body).toMatch(/Obowiązuje od 5 listopada 2024 r\.$/u);
  });

  it('okno zbierania: świeże wpisy czekają, a później dołączają do jednego pusha', async () => {
    const c = clock();
    const store = storeWithUsers(c, ['u1']);
    store.addEvent(pendingEvent({ id: 1, kind: 'act_published', topics: ['praca'] }));
    await fanOutEvents(store, c.now(), CFG);
    const expo = fakeExpo();

    c.set(at(15 * MIN));
    expect(await deliverPending(store, expo.client, c.now(), CFG)).toMatchObject({ waiting_batch: 1, pushes: 0 });
    store.addEvent(pendingEvent({ id: 2, kind: 'process_new', topics: ['praca'] }));
    await fanOutEvents(store, c.now(), CFG);

    c.set(at(30 * MIN));
    expect(await deliverPending(store, expo.client, c.now(), CFG)).toMatchObject({ pushes: 1 });
    expect(expo.sends).toHaveLength(1);
    expect(expo.sends[0]![0]!.body).toBe('1 nowy akt, 1 nowy projekt ustawy. Tematy: Praca.');
  });

  it('limit: po pushu następne zdarzenia czekają minimalny odstęp, a potem idą razem', async () => {
    const c = clock();
    const store = storeWithUsers(c, ['u1']);
    const expo = fakeExpo();
    store.addEvent(pendingEvent({ id: 1, kind: 'act_published', topics: ['praca'] }));
    await fanOutEvents(store, c.now(), CFG);
    c.set(at(30 * MIN));
    await deliverPending(store, expo.client, c.now(), CFG);

    store.addEvent(pendingEvent({ id: 2, kind: 'act_published', topics: ['praca'] }));
    store.addEvent(pendingEvent({ id: 3, kind: 'act_published', topics: ['praca'] }));
    await fanOutEvents(store, c.now(), CFG);
    c.set(at(2 * HOUR));
    expect(await deliverPending(store, expo.client, c.now(), CFG)).toMatchObject({ rate_limited: 1, pushes: 0 });

    c.set(at(3 * HOUR + 30 * MIN));
    expect(await deliverPending(store, expo.client, c.now(), CFG)).toMatchObject({ pushes: 1 });
    expect(expo.sends.map((s) => s[0]!.title)).toEqual(['Nowy akt w Dzienniku Ustaw · Praca', '2 nowe informacje w Twoim radarze']);
  });

  it('paczkowanie: 250 wiadomości → żądania po 100, 100 i 50', async () => {
    const c = clock();
    const users = Array.from({ length: 250 }, (_, i) => `u${String(i).padStart(3, '0')}`);
    const store = storeWithUsers(c, users);
    store.addEvent(pendingEvent({ id: 1, kind: 'act_published', topics: ['praca'] }));
    await fanOutEvents(store, c.now(), CFG);
    c.set(at(30 * MIN));
    const expo = fakeExpo();

    const stats = await deliverPending(store, expo.client, c.now(), CFG);

    expect(expo.sends.map((s) => s.length)).toEqual([100, 100, 50]);
    expect(stats).toMatchObject({ pushes: 250, messages: 250 });
    expect(new Set(expo.sends.flat().map((m) => m.to)).size).toBe(250);
    expect(store.tickets).toHaveLength(250);
  });

  it('błąd całej paczki (429) → wpisy wracają do kolejki, push wycofany; reszta paczek wysłana', async () => {
    const c = clock();
    const users = Array.from({ length: 150 }, (_, i) => `u${String(i).padStart(3, '0')}`);
    const store = storeWithUsers(c, users);
    store.addEvent(pendingEvent({ id: 1, kind: 'act_published', topics: ['praca'] }));
    await fanOutEvents(store, c.now(), CFG);
    c.set(at(30 * MIN));
    let ticketSeq = 1;
    const expo = fakeExpo((msgs, call) =>
      call === 1
        ? { status: 429, json: { errors: [{ code: 'TOO_MANY_REQUESTS', message: 'slow down' }] } }
        : { json: { data: msgs.map((): ExpoPushTicket => ({ status: 'ok', id: `t${ticketSeq++}` })) } },
    );

    const stats = await deliverPending(store, expo.client, c.now(), CFG);

    expect(stats).toMatchObject({ pushes: 50, retry: 100, failed: 0 });
    expect(store.log.filter((l) => l.status === 'pending')).toHaveLength(100);
    expect(store.log.filter((l) => l.status === 'sent')).toHaveLength(50);
    expect(store.pushes).toHaveLength(50);

    // następny przebieg wysyła zaległe (brak zapisanego pusha = brak limitu)
    c.set(at(45 * MIN));
    const expo2 = fakeExpo();
    expect(await deliverPending(store, expo2.client, c.now(), CFG)).toMatchObject({ pushes: 100 });
    expect(store.log.every((l) => l.status === 'sent')).toBe(true);
  });

  it('DeviceNotRegistered w tickecie → token usunięty; jedyny token = wpis „failed” (bez ponawiania)', async () => {
    const c = clock();
    const store = storeWithUsers(c, ['u1', 'u2']);
    store.addEvent(pendingEvent({ id: 1, kind: 'act_published', topics: ['praca'] }));
    await fanOutEvents(store, c.now(), CFG);
    c.set(at(30 * MIN));
    const expo = fakeExpo((msgs) => ({
      json: {
        data: msgs.map((m): ExpoPushTicket =>
          m.to === token('u1')
            ? { status: 'error', message: 'not registered', details: { error: 'DeviceNotRegistered', expoPushToken: m.to } }
            : { status: 'ok', id: 'ok-1' },
        ),
      },
    }));

    const stats = await deliverPending(store, expo.client, c.now(), CFG);

    expect(stats).toMatchObject({ pushes: 1, failed: 1, tokens_removed: 1 });
    expect(store.tokens.map((t) => t.token)).toEqual([token('u2')]);
    expect(store.log.find((l) => l.user_id === 'u1')!.status).toBe('failed');
    expect(store.log.find((l) => l.user_id === 'u2')!.status).toBe('sent');
    expect(store.pushes.map((p) => p.user_id)).toEqual(['u2']);
  });

  it('użytkownik bez tokenu → „no_token”; wygasłe zdarzenie → „expired”', async () => {
    const c = clock();
    const store = storeWithUsers(c, ['u1']);
    store.subs.topics.push({ user_id: 'bez-tokenu', topic_slug: 'praca' });
    store.addEvent(pendingEvent({ id: 1, kind: 'act_published', topics: ['praca'] }));
    store.addEvent(pendingEvent({ id: 2, kind: 'act_entry', topics: ['praca'], expires_at: at(20 * MIN).toISOString() }));
    await fanOutEvents(store, c.now(), CFG);
    c.set(at(30 * MIN));
    const expo = fakeExpo();

    const stats = await deliverPending(store, expo.client, c.now(), CFG);

    expect(stats).toMatchObject({ expired: 2, no_token: 1, pushes: 1 });
    expect(store.log.filter((l) => l.event_id === 2).every((l) => l.status === 'expired')).toBe(true);
    expect(store.log.find((l) => l.user_id === 'bez-tokenu' && l.event_id === 1)!.status).toBe('no_token');
    expect(expo.sends[0]![0]!.title).toBe('Nowy akt w Dzienniku Ustaw · Praca');
  });
});

describe('checkReceipts', () => {
  it('po 15 min: ok/error zapisane, DeviceNotRegistered usuwa token, brak po 24 h = missing', async () => {
    const c = clock();
    const store = new FakeNotifyStore(c.now);
    store.tokens.push({ user_id: 'u1', token: token('u1') }, { user_id: 'u2', token: token('u2') });
    const ticket = (id: string, tok: string, created: Date) => ({
      ticket_id: id, push_id: 1, token: tok, created_at: created.toISOString(), checked_at: null, status: null, error: null,
    });
    store.tickets.push(
      ticket('r-ok', token('u2'), at(-20 * MIN)),
      ticket('r-dead', token('u1'), at(-20 * MIN)),
      ticket('r-later', token('u2'), at(-20 * MIN)), // Expo jeszcze nie ma potwierdzenia
      ticket('r-old', token('u2'), at(-25 * HOUR)), // Expo już skasowało
      ticket('r-fresh', token('u2'), at(-5 * MIN)), // za wcześnie, nie pytamy
    );
    const expo = fakeExpo(undefined, {
      'r-ok': { status: 'ok' },
      'r-dead': { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } },
    });

    const stats = await checkReceipts(store, expo.client, c.now(), CFG);

    expect(expo.receiptCalls).toEqual([['r-ok', 'r-dead', 'r-later', 'r-old']]);
    expect(stats).toEqual({ checked: 3, receipt_errors: 1, missing: 1, tokens_removed: 1 });
    expect(store.tokens.map((t) => t.user_id)).toEqual(['u2']);
    const byId = Object.fromEntries(store.tickets.map((t) => [t.ticket_id, t]));
    expect(byId['r-ok']!.status).toBe('ok');
    expect(byId['r-dead']).toMatchObject({ status: 'error', error: 'DeviceNotRegistered' });
    expect(byId['r-old']!.status).toBe('missing');
    expect(byId['r-later']!.checked_at).toBeNull();
    expect(byId['r-fresh']!.checked_at).toBeNull();
    expect(store.prunedBefore).toEqual(at(-CFG.ticketRetentionMs));
  });
});

describe('runNotify', () => {
  it('cały przebieg: zdarzenie → push → kolejne uruchomienie nie wysyła drugi raz', async () => {
    const c = clock();
    const store = storeWithUsers(c, ['u1']);
    store.addEvent(pendingEvent({ id: 1, kind: 'process_step', topics: ['praca'], payload: { step: 'senate', previous_step: 'third_reading' } }));
    const expo = fakeExpo();
    const run = () => runNotify({ store, expo: expo.client, now: c.now });

    const r1 = await run(); // rozesłane, ale czeka w oknie zbierania
    expect(r1.status).toBe('ok');
    expect(r1.stats['events.recipients']).toBe(1);
    expect(expo.sends).toHaveLength(0);

    c.set(at(30 * MIN));
    await run();
    c.set(at(5 * HOUR));
    await run();
    expect(expo.sends).toHaveLength(1);
    expect(expo.sends[0]![0]).toMatchObject({ title: 'Ustawa trafiła do Senatu', data: { url: '/process/10/1' } });
  });

  it('cisza nocna: rozsyła zdarzenia, ale nie wysyła; rano wysyła', async () => {
    const c = clock(new Date('2026-12-18T21:30:00Z')); // 22:30 w Polsce
    const store = storeWithUsers(c, ['u1']);
    store.addEvent(pendingEvent({ id: 1, kind: 'act_published', topics: ['praca'], created_at: c.now().toISOString() }));
    const expo = fakeExpo();

    const night = await runNotify({ store, expo: expo.client, now: c.now });
    expect(night.stats['deliver.quiet_hours']).toBe(1);
    expect(store.log).toHaveLength(1);
    expect(expo.sends).toHaveLength(0);

    c.set(new Date('2026-12-19T06:15:00Z')); // 7:15
    await runNotify({ store, expo: expo.client, now: c.now });
    expect(expo.sends).toHaveLength(1);
  });

  it('„jutro wchodzi w życie”: zdarzenia tworzone po 15:00 na następny dzień (czas polski)', async () => {
    const c = clock(new Date('2026-12-18T10:00:00Z')); // 11:00
    const store = storeWithUsers(c, ['u1']);
    store.subs.acts.push({ user_id: 'u2', eli: 'DU/2026/900' });
    store.tokens.push({ user_id: 'u2', token: token('u2') });
    store.entryEventsByDate.set('2026-12-19', [
      pendingEvent({
        id: 900,
        kind: 'act_entry',
        act_eli: 'DU/2026/900',
        event_key: 'act_entry:DU/2026/900:2026-12-19',
        payload: { date: '2026-12-19', staged: false },
        expires_at: '2026-12-18T23:00:00Z',
      }),
    ]);
    const expo = fakeExpo();

    await runNotify({ store, expo: expo.client, now: c.now });
    expect(store.entryRequests).toEqual([]);

    c.set(new Date('2026-12-18T14:15:00Z')); // 15:15
    const r = await runNotify({ store, expo: expo.client, now: c.now });
    expect(store.entryRequests).toEqual(['2026-12-19']);
    expect(r.stats['entry.enqueued']).toBe(1);
    expect(store.log.map((l) => [l.user_id, l.reason])).toEqual([['u2', 'watched']]);

    c.set(new Date('2026-12-18T14:45:00Z'));
    await runNotify({ store, expo: expo.client, now: c.now });
    expect(store.entryRequests).toEqual(['2026-12-19', '2026-12-19']); // idempotentne – bez nowych zdarzeń
    expect(expo.sends).toHaveLength(1);
    expect(expo.sends[0]![0]).toMatchObject({ to: token('u2'), title: 'Jutro wchodzi w życie', data: { url: '/act/DU/2026/900' } });
  });

  it('błąd jednej fazy nie zatrzymuje pozostałych – status partial', async () => {
    const c = clock();
    const store = storeWithUsers(c, ['u1']);
    store.getPendingEvents = async () => {
      throw new Error('baza niedostępna');
    };
    const expo = fakeExpo();
    const r = await runNotify({ store, expo: expo.client, now: c.now });
    expect(r.status).toBe('partial');
    expect(r.errors).toEqual(['events: baza niedostępna']);
    expect(r.stats['receipts.checked']).toBe(0);
  });
});
