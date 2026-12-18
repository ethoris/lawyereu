import { describe, expect, it } from 'vitest';
import {
  chunk,
  errorCode,
  EXPO_PUSH_RECEIPTS_URL,
  EXPO_PUSH_SEND_URL,
  ExpoPushClient,
  type ExpoPushMessage,
  ExpoRequestError,
  type FetchFn,
  isDeviceNotRegistered,
} from './expo.ts';

interface Call {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

function fakeFetch(respond: (url: string, body: unknown) => { status?: number; json?: unknown; text?: string }) {
  const calls: Call[] = [];
  const fn: FetchFn = async (url, init) => {
    const body = JSON.parse(String(init.body));
    calls.push({ url, headers: init.headers as Record<string, string>, body });
    const r = respond(url, body);
    const payload = r.text ?? JSON.stringify(r.json);
    return new Response(payload, { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  };
  return { fn, calls };
}

const msg = (to: string): ExpoPushMessage => ({ to, title: 'Nowy akt', body: 'Ustawa…', data: { url: '/act/DU/2026/1' } });

describe('chunk', () => {
  it('dzieli na paczki po n, ostatnia krótsza', () => {
    const parts = chunk(Array.from({ length: 250 }, (_, i) => i), 100);
    expect(parts.map((p) => p.length)).toEqual([100, 100, 50]);
    expect(parts[2]![0]).toBe(200);
    expect(chunk([], 100)).toEqual([]);
  });
});

describe('ExpoPushClient.send', () => {
  it('wysyła tablicę wiadomości, zwraca tickety w tej samej kolejności', async () => {
    const { fn, calls } = fakeFetch((_u, body) => ({
      json: { data: (body as unknown[]).map((_, i) => ({ status: 'ok', id: `t${i}` })) },
    }));
    const client = new ExpoPushClient({ fetch: fn });
    const tickets = await client.send([msg('ExponentPushToken[a]'), msg('ExponentPushToken[b]')]);

    expect(tickets).toEqual([
      { status: 'ok', id: 't0' },
      { status: 'ok', id: 't1' },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(EXPO_PUSH_SEND_URL);
    expect(calls[0]!.headers['content-type']).toBe('application/json');
    expect(calls[0]!.headers.authorization).toBeUndefined();
    expect((calls[0]!.body as ExpoPushMessage[])[1]!.to).toBe('ExponentPushToken[b]');
  });

  it('dodaje nagłówek Authorization, gdy jest EXPO_ACCESS_TOKEN', async () => {
    const { fn, calls } = fakeFetch(() => ({ json: { data: [{ status: 'ok', id: 'x' }] } }));
    await new ExpoPushClient({ fetch: fn, accessToken: 'sekret' }).send([msg('ExponentPushToken[a]')]);
    expect(calls[0]!.headers.authorization).toBe('Bearer sekret');
  });

  it('odmawia wysłania więcej niż 100 wiadomości w jednym żądaniu', async () => {
    const { fn, calls } = fakeFetch(() => ({ json: { data: [] } }));
    const many = Array.from({ length: 101 }, (_, i) => msg(`ExponentPushToken[${i}]`));
    await expect(new ExpoPushClient({ fetch: fn }).send(many)).rejects.toThrow(/maks. 100/);
    expect(calls).toHaveLength(0);
  });

  it('przepuszcza tickety z błędem (DeviceNotRegistered) – to nie jest błąd żądania', async () => {
    const { fn } = fakeFetch(() => ({
      json: {
        data: [
          {
            status: 'error',
            message: '"ExponentPushToken[a]" is not a registered push notification recipient',
            details: { error: 'DeviceNotRegistered', expoPushToken: 'ExponentPushToken[a]' },
          },
        ],
      },
    }));
    const [ticket] = await new ExpoPushClient({ fetch: fn }).send([msg('ExponentPushToken[a]')]);
    expect(isDeviceNotRegistered(ticket)).toBe(true);
    expect(errorCode(ticket!)).toBe('DeviceNotRegistered');
  });

  it('błąd całego żądania (errors[]) → ExpoRequestError z kodem', async () => {
    const { fn } = fakeFetch(() => ({
      status: 429,
      json: { errors: [{ code: 'TOO_MANY_REQUESTS', message: 'Rate limit exceeded' }] },
    }));
    const err = await new ExpoPushClient({ fetch: fn }).send([msg('ExponentPushToken[a]')]).catch((e) => e);
    expect(err).toBeInstanceOf(ExpoRequestError);
    expect(err.code).toBe('TOO_MANY_REQUESTS');
    expect(err.httpStatus).toBe(429);
  });

  it('errors[] przy HTTP 200 też jest błędem żądania', async () => {
    const { fn } = fakeFetch(() => ({
      json: { errors: [{ code: 'PUSH_TOO_MANY_EXPERIENCE_IDS', message: 'mixed projects' }] },
    }));
    await expect(new ExpoPushClient({ fetch: fn }).send([msg('ExponentPushToken[a]')])).rejects.toMatchObject({
      code: 'PUSH_TOO_MANY_EXPERIENCE_IDS',
    });
  });

  it('HTTP 502 bez JSON-a → ExpoRequestError', async () => {
    const { fn } = fakeFetch(() => ({ status: 502, text: '<html>Bad gateway</html>' }));
    const err = await new ExpoPushClient({ fetch: fn }).send([msg('ExponentPushToken[a]')]).catch((e) => e);
    expect(err).toBeInstanceOf(ExpoRequestError);
    expect(err.httpStatus).toBe(502);
    expect(err.code).toBeNull();
  });

  it('liczba ticketów różna od liczby wiadomości → błąd (nie da się przypisać tokenów)', async () => {
    const { fn } = fakeFetch(() => ({ json: { data: [{ status: 'ok', id: 'x' }] } }));
    await expect(
      new ExpoPushClient({ fetch: fn }).send([msg('ExponentPushToken[a]'), msg('ExponentPushToken[b]')]),
    ).rejects.toThrow(/oczekiwano 2/);
  });
});

describe('ExpoPushClient.getReceipts', () => {
  it('wysyła {ids}, zwraca mapę; brakujące id = jeszcze niegotowe', async () => {
    const { fn, calls } = fakeFetch(() => ({
      json: {
        data: {
          r1: { status: 'ok' },
          r3: { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } },
        },
      },
    }));
    const receipts = await new ExpoPushClient({ fetch: fn }).getReceipts(['r1', 'r2', 'r3']);
    expect(calls[0]!.url).toBe(EXPO_PUSH_RECEIPTS_URL);
    expect(calls[0]!.body).toEqual({ ids: ['r1', 'r2', 'r3'] });
    expect(receipts.r1).toEqual({ status: 'ok' });
    expect(receipts.r2).toBeUndefined();
    expect(isDeviceNotRegistered(receipts.r3)).toBe(true);
  });

  it('pusta lista – bez żądania; ponad 1000 id – błąd', async () => {
    const { fn, calls } = fakeFetch(() => ({ json: { data: {} } }));
    const client = new ExpoPushClient({ fetch: fn });
    expect(await client.getReceipts([])).toEqual({});
    await expect(client.getReceipts(Array.from({ length: 1001 }, (_, i) => `r${i}`))).rejects.toThrow(/1000/);
    expect(calls).toHaveLength(0);
  });
});
