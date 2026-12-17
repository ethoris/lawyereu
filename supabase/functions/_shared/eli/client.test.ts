import { afterEach, describe, expect, it, vi } from 'vitest';
import { EliClient, EliHttpError, EliResponseError, type FetchLike, parseEli } from './client.ts';
import { loadEliList, loadEliSample } from './test-helpers.ts';
import type { EliAct, EliActList } from './types.ts';

interface Call {
  url: URL;
  headers: Headers;
}

/** Sztuczny fetch: odpowiada kolejno wynikami `handler`, zapisuje wywołania. */
function fakeFetch(handler: (url: URL, n: number) => Response | Promise<Response>): { fetch: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: FetchLike = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    calls.push({ url, headers: new Headers(init?.headers) });
    return handler(url, calls.length - 1);
  };
  return { fetch, calls };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

const noSleep = { sleep: async (): Promise<void> => {} };

const changes = loadEliList('changes_acts.json');
const sampleItems: EliAct[] = changes.items.slice(0, 5);

function page(items: EliAct[], offset: number, totalCount: number): EliActList {
  return { count: items.length, offset, totalCount, items, searchQuery: changes.searchQuery };
}

describe('getChanges', () => {
  it('stronicuje limit/offset aż do totalCount', async () => {
    const { fetch, calls } = fakeFetch((url) => {
      const offset = Number(url.searchParams.get('offset'));
      const limit = Number(url.searchParams.get('limit'));
      return json(page(sampleItems.slice(offset, offset + limit), offset, sampleItems.length));
    });
    const client = new EliClient({ fetch, ...noSleep });
    const result = await client.getChanges(new Date('2026-12-01T00:00:00Z'), { pageSize: 2 });

    expect(result.map((a) => a.ELI)).toEqual(sampleItems.map((a) => a.ELI));
    expect(calls.map((c) => [c.url.searchParams.get('offset'), c.url.searchParams.get('limit')])).toEqual([
      ['0', '2'],
      ['2', '2'],
      ['4', '2'],
    ]);
    expect(calls[0]?.url.origin + (calls[0]?.url.pathname ?? '')).toBe('https://api.sejm.gov.pl/eli/changes/acts');
    expect(calls[0]?.headers.get('Accept')).toBe('application/json');
  });

  it("since w formacie yyyy-MM-ddTHH:mm:ss, czas Europe/Warsaw (bez 'Z' i ms)", async () => {
    const { fetch, calls } = fakeFetch(() => json(page([], 0, 0)));
    const client = new EliClient({ fetch, ...noSleep });
    await client.getChanges(new Date('2026-12-01T00:00:00.123Z'));
    await client.getChanges(new Date('2026-07-15T04:05:06Z'));

    expect(calls[0]?.url.searchParams.get('since')).toBe('2026-12-01T01:00:00');
    expect(calls[1]?.url.searchParams.get('since')).toBe('2026-07-15T06:05:06');
    // w surowym URL dwukropki są zakodowane, ale wartość po dekodowaniu jest dokładna
    expect(calls[0]?.url.search).toContain('since=2026-12-01T01%3A00%3A00');
  });

  it('domyślny rozmiar strony = 500 (maksimum API), większy jest przycinany', async () => {
    const { fetch, calls } = fakeFetch(() => json(page([], 0, 0)));
    const client = new EliClient({ fetch, ...noSleep });
    await client.getChanges(new Date('2026-12-01T00:00:00Z'));
    await client.getChanges(new Date('2026-12-01T00:00:00Z'), { pageSize: 5000 });
    expect(calls.map((c) => c.url.searchParams.get('limit'))).toEqual(['500', '500']);
  });

  it('kończy na pustej stronie, nawet gdy totalCount jest większy', async () => {
    const { fetch, calls } = fakeFetch((_url, n) => json(n === 0 ? page(sampleItems.slice(0, 2), 0, 635) : page([], 2, 635)));
    const client = new EliClient({ fetch, ...noSleep });
    const result = await client.getChanges(new Date('2026-12-01T00:00:00Z'), { pageSize: 2 });
    expect(result).toHaveLength(2);
    expect(calls).toHaveLength(2);
  });

  it('deduplikuje po ELI, zostawiając wersję z późniejszej strony', async () => {
    const a = sampleItems[0] as EliAct;
    const b = sampleItems[1] as EliAct;
    const aNewer: EliAct = { ...a, changeDate: '2026-12-17T12:00:00' };
    const pages = [page([a, b], 0, 3), page([aNewer], 2, 3)];
    const { fetch } = fakeFetch((_url, n) => json(pages[n]));
    const client = new EliClient({ fetch, ...noSleep });
    const result = await client.getChanges(new Date('2026-12-01T00:00:00Z'), { pageSize: 2 });
    expect(result.map((x) => [x.ELI, x.changeDate])).toEqual([
      [b.ELI, b.changeDate],
      [a.ELI, '2026-12-17T12:00:00'],
    ]);
  });

  it('prawdziwa próbka strony: 100 z 635', async () => {
    const { fetch } = fakeFetch(() => json(changes));
    const client = new EliClient({ fetch, ...noSleep });
    const p = await client.getChangesPage(new Date('2026-12-01T00:00:00Z'), 0, 100);
    expect(p.totalCount).toBe(635);
    expect(p.items).toHaveLength(100);
  });

  it('odrzuca odpowiedź bez items/totalCount', async () => {
    const { fetch } = fakeFetch(() => json({ foo: 1 }));
    const client = new EliClient({ fetch, ...noSleep });
    await expect(client.getChanges(new Date())).rejects.toBeInstanceOf(EliResponseError);
  });
});

describe('ponawianie', () => {
  it('429 i 503 → ponawia z backoffem, potem sukces', async () => {
    const sleeps: number[] = [];
    const act = loadEliSample('act_DU_2024_1562.json');
    const { fetch, calls } = fakeFetch((_url, n) =>
      n === 0 ? new Response('busy', { status: 429 }) : n === 1 ? new Response('err', { status: 503 }) : json(act),
    );
    const client = new EliClient({
      fetch,
      retryBaseDelayMs: 100,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
    });
    const result = await client.getAct('DU/2024/1562');
    expect(result.ELI).toBe('DU/2024/1562');
    expect(calls).toHaveLength(3);
    expect(sleeps).toHaveLength(2);
    expect(sleeps[0]).toBeGreaterThanOrEqual(100);
    expect(sleeps[0]).toBeLessThanOrEqual(125);
    expect(sleeps[1]).toBeGreaterThanOrEqual(200);
    expect(sleeps[1]).toBeLessThanOrEqual(250);
  });

  it('respektuje Retry-After (sekundy)', async () => {
    const sleeps: number[] = [];
    const { fetch } = fakeFetch((_url, n) =>
      n === 0 ? new Response('', { status: 429, headers: { 'Retry-After': '7' } }) : json(page([], 0, 0)),
    );
    const client = new EliClient({ fetch, sleep: async (ms) => void sleeps.push(ms) });
    await client.getChanges(new Date());
    expect(sleeps).toEqual([7000]);
  });

  it('maks. 3 ponowienia, potem EliHttpError ze statusem', async () => {
    const { fetch, calls } = fakeFetch(() => new Response('down', { status: 500, statusText: 'Internal Server Error' }));
    const client = new EliClient({ fetch, ...noSleep });
    const err = await client.getAct('DU/2024/1562').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EliHttpError);
    expect((err as EliHttpError).status).toBe(500);
    expect(calls).toHaveLength(4);
  });

  it('404 nie jest ponawiany', async () => {
    const { fetch, calls } = fakeFetch(() => new Response('', { status: 404 }));
    const client = new EliClient({ fetch, ...noSleep });
    await expect(client.getAct('DU/2026/99999')).rejects.toMatchObject({ name: 'EliHttpError', status: 404 });
    expect(calls).toHaveLength(1);
  });

  it('błąd sieci jest ponawiany', async () => {
    const act = loadEliSample('act_DU_2024_474.json');
    const { fetch, calls } = fakeFetch((_url, n) => {
      if (n === 0) throw new TypeError('fetch failed');
      return json(act);
    });
    const client = new EliClient({ fetch, ...noSleep });
    expect((await client.getAct('DU/2024/474')).ELI).toBe('DU/2024/474');
    expect(calls).toHaveLength(2);
  });
});

describe('getAct', () => {
  it('buduje URL ze składowych ELI', async () => {
    const act = loadEliSample('kp_tj_DU_2026_1245.json');
    const { fetch, calls } = fakeFetch(() => json(act));
    const client = new EliClient({ fetch, ...noSleep });
    const result = await client.getAct('DU/2026/1245');
    expect(calls[0]?.url.toString()).toBe('https://api.sejm.gov.pl/eli/acts/DU/2026/1245');
    expect(result.texts.map((t) => t.type)).toEqual(['O', 'I', 'T']);
  });

  it('odrzuca nieprawidłowy ELI bez wywołania sieci', async () => {
    const { fetch, calls } = fakeFetch(() => json({}));
    const client = new EliClient({ fetch, ...noSleep });
    await expect(client.getAct('DU/2026/../../x')).rejects.toBeInstanceOf(RangeError);
    await expect(client.getAct('WDU20260001245')).rejects.toBeInstanceOf(RangeError);
    expect(calls).toHaveLength(0);
  });

  it('odrzuca odpowiedź, która nie jest aktem', async () => {
    const { fetch } = fakeFetch(() => json({ ELI: 'DU/2026/1' }));
    const client = new EliClient({ fetch, ...noSleep });
    await expect(client.getAct('DU/2026/1')).rejects.toBeInstanceOf(EliResponseError);
  });
});

describe('search', () => {
  it('przekazuje parametry (keyword po przecinku, inForce=1)', async () => {
    const sample = loadEliList('search_keyword.json');
    const { fetch, calls } = fakeFetch(() => json(sample));
    const client = new EliClient({ fetch, ...noSleep });
    const result = await client.search({
      publisher: 'DU',
      year: 2026,
      keyword: ['podatki', 'akcyza'],
      inForce: true,
      type: 'Ustawa',
      limit: 5,
      offset: 10,
    });
    const p = calls[0]?.url.searchParams;
    expect(calls[0]?.url.pathname).toBe('/eli/acts/search');
    expect(p?.get('publisher')).toBe('DU');
    expect(p?.get('year')).toBe('2026');
    expect(p?.get('keyword')).toBe('podatki,akcyza');
    expect(p?.get('inForce')).toBe('1');
    expect(p?.get('type')).toBe('Ustawa');
    expect(p?.get('limit')).toBe('5');
    expect(p?.get('offset')).toBe('10');
    expect(result.totalCount).toBe(73);
    expect(result.items[0]?.ELI).toBe('DU/2026/1684');
  });

  it('pomija puste/fałszywe parametry', async () => {
    const { fetch, calls } = fakeFetch(() => json(loadEliList('search_title.json')));
    const client = new EliClient({ fetch, ...noSleep });
    await client.search({ title: 'kodeks', keyword: [], inForce: false });
    expect([...(calls[0]?.url.searchParams.keys() ?? [])]).toEqual(['title']);
  });
});

describe('downloadText', () => {
  it('PDF typu U z Accept: application/pdf → Uint8Array', async () => {
    const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // %PDF
    const { fetch, calls } = fakeFetch(() => new Response(bytes, { status: 200, headers: { 'Content-Type': 'application/pdf' } }));
    const client = new EliClient({ fetch, ...noSleep });
    const result = await client.downloadText('DU/2026/1342', 'U', 'D20261342Lj.pdf');
    expect(calls[0]?.url.toString()).toBe('https://api.sejm.gov.pl/eli/acts/DU/2026/1342/text/U/D20261342Lj.pdf');
    expect(calls[0]?.headers.get('Accept')).toBe('application/pdf');
    expect(result).toBeInstanceOf(Uint8Array);
    expect([...result]).toEqual([...bytes]);
  });

  it('HTML (typ H) z Accept: text/html', async () => {
    const { fetch, calls } = fakeFetch(() => new Response('<html></html>', { status: 200 }));
    const client = new EliClient({ fetch, ...noSleep });
    const result = await client.downloadText('DU/2024/1562', 'H', 'text.html');
    expect(calls[0]?.headers.get('Accept')).toBe('text/html');
    expect(new TextDecoder().decode(result)).toBe('<html></html>');
  });

  it('odrzuca nazwę pliku ze ścieżką', async () => {
    const { fetch, calls } = fakeFetch(() => new Response(''));
    const client = new EliClient({ fetch, ...noSleep });
    await expect(client.downloadText('DU/2026/1342', 'U', '../x.pdf')).rejects.toBeInstanceOf(RangeError);
    expect(calls).toHaveLength(0);
  });
});

describe('domyślny fetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('używa globalThis.fetch, gdy nie wstrzyknięto', async () => {
    const act = loadEliSample('act_DU_2022_1225.json');
    const spy = vi.fn(async () => json(act));
    vi.stubGlobal('fetch', spy);
    const client = new EliClient(noSleep);
    expect((await client.getAct('DU/2022/1225')).ELI).toBe('DU/2022/1225');
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('parseEli', () => {
  it('rozbija ELI', () => {
    expect(parseEli('DU/1974/141')).toEqual({ publisher: 'DU', year: 1974, position: 141 });
    expect(parseEli('MP/2026/1188')).toEqual({ publisher: 'MP', year: 2026, position: 1188 });
  });
});
