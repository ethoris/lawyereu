import { describe, expect, it } from 'vitest';
import { processApiUrl, SejmClient, SejmHttpError, type FetchLike } from './client.ts';
import { loadProcessList, readSample } from './fixtures.test-helpers.ts';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

function recordingFetch(handler: (url: URL, call: number) => Response | Promise<Response>): {
  fetch: FetchLike;
  urls: URL[];
} {
  const urls: URL[] = [];
  const fetch: FetchLike = async (input) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    urls.push(url);
    return handler(url, urls.length);
  };
  return { fetch, urls };
}

const noSleep = { sleep: async (): Promise<void> => {} };

describe('SejmClient.getCurrentTerm', () => {
  it('wybiera kadencję z current=true z terms.json', async () => {
    const { fetch, urls } = recordingFetch(() => new Response(readSample('terms.json'), { status: 200 }));
    const term = await new SejmClient({ fetch }).getCurrentTerm();
    expect(term.num).toBe(10);
    expect(term.to).toBeUndefined();
    expect(urls[0]?.href).toBe('https://api.sejm.gov.pl/sejm/term');
  });

  it('rzuca, gdy żadna kadencja nie jest bieżąca', async () => {
    const { fetch } = recordingFetch(() => json([{ num: 9, current: false, from: '2019-11-12' }]));
    await expect(new SejmClient({ fetch }).getCurrentTerm()).rejects.toThrow(/current=true/);
  });
});

describe('SejmClient.getProcessesModifiedSince – paginacja', () => {
  const all = loadProcessList(); // 20 rekordów

  const pagedFetch = () =>
    recordingFetch((url) => {
      const limit = Number(url.searchParams.get('limit'));
      const offset = Number(url.searchParams.get('offset'));
      return json(all.slice(offset, offset + limit));
    });

  it('pobiera strony limit/offset aż do krótszej strony', async () => {
    const { fetch, urls } = pagedFetch();
    const since = new Date('2026-12-01T00:00:00Z');
    const result = await new SejmClient({ fetch }).getProcessesModifiedSince(10, since, { pageSize: 7 });

    expect(result.map((p) => p.number)).toEqual(all.map((p) => p.number));
    expect(urls.map((u) => [u.pathname, u.searchParams.get('limit'), u.searchParams.get('offset')])).toEqual([
      ['/sejm/term10/processes', '7', '0'],
      ['/sejm/term10/processes', '7', '7'],
      ['/sejm/term10/processes', '7', '14'],
    ]);
    // 00:00 UTC w grudniu = 01:00 w Warszawie (CET)
    for (const u of urls) expect(u.searchParams.get('modifiedSince')).toBe('2026-12-01T01:00:00');
  });

  it('przy pełnej ostatniej stronie robi jeszcze jedno zapytanie (pusta strona)', async () => {
    const { fetch, urls } = pagedFetch();
    const result = await new SejmClient({ fetch }).getProcessesModifiedSince(10, new Date(), { pageSize: 10 });
    expect(result).toHaveLength(20);
    expect(urls.map((u) => u.searchParams.get('offset'))).toEqual(['0', '10', '20']);
  });

  it('usuwa duplikaty po numerze (proces przesunięty między stronami)', async () => {
    const [a, b, c] = all;
    const pages = [[a, b], [b, c], []];
    const { fetch } = recordingFetch((_url, call) => json(pages[call - 1] ?? []));
    const result = await new SejmClient({ fetch }).getProcessesModifiedSince(10, new Date(), { pageSize: 2 });
    expect(result.map((p) => p.number)).toEqual([a?.number, b?.number, c?.number]);
  });

  it('pilnuje maxPages i zakresu pageSize', async () => {
    const { fetch } = recordingFetch(() => json(all.slice(0, 1)));
    const client = new SejmClient({ fetch });
    await expect(client.getProcessesModifiedSince(10, new Date(), { pageSize: 1, maxPages: 3 })).rejects.toThrow(/maxPages/);
    await expect(client.getProcessesModifiedSince(10, new Date(), { pageSize: 5001 })).rejects.toThrow(RangeError);
    await expect(client.getProcessesModifiedSince(0, new Date())).rejects.toThrow(RangeError);
  });

  it('odrzuca nieoczekiwany kształt odpowiedzi', async () => {
    const { fetch } = recordingFetch(() => json({ error: 'x' }));
    await expect(new SejmClient({ fetch }).getProcessesModifiedSince(10, new Date())).rejects.toThrow(/tablicy/);
  });
});

describe('SejmClient.getProcess', () => {
  it('zwraca szczegóły procesu', async () => {
    const { fetch, urls } = recordingFetch(() => new Response(readSample('process_258.json'), { status: 200 }));
    const p = await new SejmClient({ fetch }).getProcess(10, '258');
    expect(p?.ELI).toBe('DU/2026/1686');
    expect(p?.stages).toHaveLength(13);
    expect(urls[0]?.href).toBe('https://api.sejm.gov.pl/sejm/term10/processes/258');
  });

  it('404 → null (bez ponawiania)', async () => {
    const { fetch, urls } = recordingFetch(() => new Response('Not Found', { status: 404 }));
    expect(await new SejmClient({ fetch, ...noSleep }).getProcess(10, '999999')).toBeNull();
    expect(urls).toHaveLength(1);
  });

  it('waliduje numer druku', async () => {
    const { fetch } = recordingFetch(() => json({}));
    await expect(new SejmClient({ fetch }).getProcess(10, '../term9')).rejects.toThrow(RangeError);
    expect(processApiUrl(10, '1661-A')).toBe('https://api.sejm.gov.pl/sejm/term10/processes/1661-A');
  });
});

describe('SejmClient – ponawianie', () => {
  it('ponawia po 503 i 429 (z Retry-After), potem sukces', async () => {
    const delays: number[] = [];
    const responses = [
      () => new Response('', { status: 503, statusText: 'Service Unavailable' }),
      () => new Response('', { status: 429, headers: { 'Retry-After': '2' } }),
      () => new Response(readSample('terms.json'), { status: 200 }),
    ];
    const { fetch, urls } = recordingFetch((_u, call) => (responses[call - 1] ?? responses[2]!)());
    const client = new SejmClient({ fetch, sleep: async (ms) => void delays.push(ms), retryBaseDelayMs: 100 });
    expect((await client.getCurrentTerm()).num).toBe(10);
    expect(urls).toHaveLength(3);
    expect(delays).toEqual([100, 2000]);
  });

  it('maks. 3 ponowienia, potem SejmHttpError', async () => {
    const { fetch, urls } = recordingFetch(() => new Response('', { status: 502, statusText: 'Bad Gateway' }));
    const err = await new SejmClient({ fetch, ...noSleep }).getCurrentTerm().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SejmHttpError);
    expect((err as SejmHttpError).status).toBe(502);
    expect(urls).toHaveLength(4);
  });

  it('ponawia błąd sieci', async () => {
    let calls = 0;
    const fetch: FetchLike = async () => {
      calls++;
      if (calls === 1) throw new TypeError('fetch failed');
      return new Response(readSample('terms.json'), { status: 200 });
    };
    expect((await new SejmClient({ fetch, ...noSleep }).getCurrentTerm()).num).toBe(10);
    expect(calls).toBe(2);
  });

  it('nie ponawia 400', async () => {
    const { fetch, urls } = recordingFetch(() => new Response('', { status: 400 }));
    await expect(new SejmClient({ fetch, ...noSleep }).getCurrentTerm()).rejects.toBeInstanceOf(SejmHttpError);
    expect(urls).toHaveLength(1);
  });
});
