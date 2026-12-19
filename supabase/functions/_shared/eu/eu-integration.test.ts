// Prawo UE w modułach wspólnych: orzecznictwo SAOS, teksty na żądanie, powiadomienia.
import { describe, expect, it } from 'vitest';
import { actMentionPatterns, euCitation, getCaseLaw, parseCaseLawQuery, saosSearchParams } from '../law/case-law.ts';
import { EU_FALLBACK_RETRY_MS, type LawTextRow, resolveLawText } from '../law/text-source.ts';
import { indexSubscriptions, matchEvent, subscriptionQuery } from '../notify/match.ts';
import { buildPushContent, eventUrl } from '../notify/messages.ts';
import { pendingEvent, TOPIC_NAMES } from '../notify/test-helpers.ts';
import { DEFAULT_NOTIFY_CONFIG, type DeliveryEvent, type PendingDelivery } from '../notify/types.ts';

const ELI = 'EU/32006R0561';
const NOW = new Date('2026-12-19T06:00:00Z');

describe('orzecznictwo polskich sądów do aktu UE', () => {
  it('numer aktu w treści orzeczenia, razem z frazą użytkownika', async () => {
    expect(parseCaseLawQuery({ eli: ELI })).toEqual({ eli: ELI, court: null, q: null, page: 0 });
    expect(euCitation('(WE) nr 561/2006')).toBe('561/2006');
    expect(euCitation('96/71/WE')).toBe('96/71/WE');
    const p = saosSearchParams({ eli: ELI, court: null, q: 'art. 7', page: 0 }, { citation: '561/2006' }, '2026-12-19');
    expect(p.all).toBe('"561/2006" "art. 7"');
    expect(p).not.toHaveProperty('lawJournalEntryCode');

    const asked: unknown[] = [];
    const res = await getCaseLaw({ eli: ELI, court: null, q: null, page: 0 }, { saos_code: null, subject: 'w sprawie x', display_address: '(WE) nr 561/2006' }, {
      saos: { search: async (params) => (asked.push(params), { items: [], info: { totalResults: 274 } }) as never },
      now: () => NOW,
    });
    expect(res.total).toBe(274);
    expect(asked[0]).toMatchObject({ all: '"561/2006"' });
  });

  it('wzmianka: 561/2006, nie 1561/2006', () => {
    const [re] = actMentionPatterns({ eli: ELI, citation: '561/2006' });
    expect(re!.test('rozporządzenia (WE) nr 561/2006 z dnia')).toBe(true);
    expect(re!.test('nr 1561/2006')).toBe(false);
    expect(re!.test('nr 561/20061')).toBe(false);
  });
});

describe('tekst aktu UE na żądanie', () => {
  const act = { eli: ELI, tj_eli: 'EU/02006R0561-20241231', tj_has_html: true, has_html: true, amending_count: 0 };
  const html = '<body><div id="TexteOnly"><p>Artykuł 1</p><p>Treść</p></div></body>';

  function deps(available: (celex: string) => boolean, clock: { now: Date }) {
    let saved: LawTextRow | null = null;
    const asked: string[] = [];
    return {
      asked,
      run: () =>
        resolveLawText(ELI, {
          store: { getAct: async () => act, getText: async () => saved, saveText: async (r) => void (saved = r) },
          eli: {} as never,
          extractText: (() => {}) as never,
          cellar: {
            getPolishHtml: async (celex) => {
              asked.push(celex);
              return available(celex) ? { celex, html } : null;
            },
          },
          now: () => clock.now,
        }),
    };
  }

  it('zapisany tekst nie jest pobierany ponownie', async () => {
    const d = deps(() => true, { now: NOW });
    expect(await d.run()).toMatchObject({ status: 'ready', text: { source_kind: 'tj', clean_text: 'Artykuł 1\nTreść' } });
    await d.run();
    expect(d.asked).toEqual(['02006R0561-20241231']);
  });

  it('brak polskiej wersji skonsolidowanej: tekst pierwotny przez tydzień, potem ponowna próba', async () => {
    const clock = { now: NOW };
    const d = deps((c) => c.startsWith('3'), clock);
    expect(await d.run()).toMatchObject({ status: 'ready', text: { source_kind: 'act', source_eli: ELI } });
    await d.run();
    expect(d.asked).toHaveLength(2);
    clock.now = new Date(NOW.getTime() + EU_FALLBACK_RETRY_MS + 1);
    await d.run();
    expect(d.asked).toHaveLength(4);
  });

  it('brak tekstu → link do PDF w EUR-Lex', async () => {
    const d = deps(() => false, { now: NOW });
    expect(await d.run()).toMatchObject({
      status: 'unavailable',
      pdf_url: 'https://eur-lex.europa.eu/legal-content/PL/TXT/PDF/?uri=CELEX:02006R0561-20241231',
    });
  });
});

describe('powiadomienia o prawie UE', () => {
  const event = (over: Partial<DeliveryEvent> & Pick<DeliveryEvent, 'kind'>): PendingDelivery => ({
    log_id: 1,
    user_id: 'u1',
    reason: over.kind === 'eu_published' ? 'topic' : 'watched',
    topic_slug: over.kind === 'eu_published' ? 'kierowcy' : null,
    created_at: '2026-12-19T05:00:00Z',
    event: {
      event_key: `${over.kind}:x`, act_eli: ELI, process_term: null, process_number: null, payload: {}, expires_at: null,
      title: 'Rozporządzenie (WE) nr 561/2006', entry_into_force: null, ...over,
    },
  });

  it('obserwujący dostaje nową wersję i orzeczenie, temat – nowy akt', () => {
    const idx = indexSubscriptions({ topics: [{ user_id: 't', topic_slug: 'kierowcy' }], acts: [{ user_id: 'w', eli: ELI }], processes: [] });
    const consolidated = pendingEvent({ kind: 'eu_consolidated', act_eli: ELI });
    expect(subscriptionQuery([consolidated]).actElis).toEqual([ELI]);
    expect(matchEvent(consolidated, idx, DEFAULT_NOTIFY_CONFIG)).toEqual([{ user_id: 'w', reason: 'watched', topic_slug: null }]);
    const published = pendingEvent({ kind: 'eu_published', act_eli: 'EU/32026R0001', topics: ['kierowcy'] });
    expect(matchEvent(published, idx, DEFAULT_NOTIFY_CONFIG)).toEqual([{ user_id: 't', reason: 'topic', topic_slug: 'kierowcy' }]);
  });

  it('treść i link do ekranu /prawo', () => {
    expect(eventUrl({ act_eli: ELI, process_term: null, process_number: null })).toBe('/prawo/EU/32006R0561');
    const today = '2026-12-19';
    expect(buildPushContent([event({ kind: 'eu_published' })], TOPIC_NAMES, today).title).toBe('Nowy akt prawa UE · Kierowcy i drogi');
    expect(buildPushContent([event({ kind: 'eu_consolidated', payload: { date: '2026-12-01' } })], TOPIC_NAMES, today).body).toContain('Wersja skonsolidowana z 1 grudnia 2026');
    const c = buildPushContent([event({ kind: 'eu_case', payload: { case_number: 'C-164/23', heading: 'Wyrok Trybunału' } })], TOPIC_NAMES, today);
    expect(c).toMatchObject({ title: 'Nowe orzeczenie TSUE (C-164/23)', body: 'Wyrok Trybunału\nDotyczy: Rozporządzenie (WE) nr 561/2006' });
    const digest = buildPushContent([event({ kind: 'eu_case' }), event({ kind: 'eu_consolidated' }), event({ kind: 'eu_published' })], TOPIC_NAMES, today);
    expect(digest.body).toContain('1 nowy akt prawa UE, 1 zmieniony tekst aktu UE, 1 nowe orzeczenie TSUE');
  });
});
