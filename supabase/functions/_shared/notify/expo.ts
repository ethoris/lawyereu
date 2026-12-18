// Klient Expo Push API (bez paczek – sam fetch). Dokumentacja: https://docs.expo.dev/push-notifications/sending-notifications/
// - POST /push/send: tablica do 100 wiadomości → tablica „ticketów” w tej samej kolejności,
// - POST /push/getReceipts: do 1000 id ticketów → mapa id → potwierdzenie (brak id = jeszcze niegotowe),
// - błąd całego żądania: pole `errors` (np. TOO_MANY_REQUESTS, PUSH_TOO_MANY_NOTIFICATIONS),
// - DeviceNotRegistered (w tickecie albo potwierdzeniu, w details.error) → token do usunięcia.
// Opcjonalny EXPO_ACCESS_TOKEN (gdy w projekcie Expo włączono „enhanced push security”) → nagłówek Authorization.

export const EXPO_PUSH_SEND_URL = 'https://exp.host/--/api/v2/push/send';
export const EXPO_PUSH_RECEIPTS_URL = 'https://exp.host/--/api/v2/push/getReceipts';
export const MAX_MESSAGES_PER_REQUEST = 100;
export const MAX_RECEIPT_IDS_PER_REQUEST = 1000;

export interface ExpoPushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: 'default' | null;
  /** sekundy */
  ttl?: number;
  priority?: 'default' | 'normal' | 'high';
  channelId?: string;
}

export interface ExpoErrorDetails {
  error?: string;
  expoPushToken?: string;
  [key: string]: unknown;
}

export type ExpoPushTicket =
  | { status: 'ok'; id: string }
  | { status: 'error'; message: string; details?: ExpoErrorDetails };

export interface ExpoPushReceipt {
  status: 'ok' | 'error';
  message?: string;
  details?: ExpoErrorDetails;
}

/** Błąd całego żądania – nic z paczki nie zostało przyjęte (można ponowić). */
export class ExpoRequestError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number,
    readonly code: string | null,
  ) {
    super(message);
    this.name = 'ExpoRequestError';
  }
}

export interface PushSender {
  send(messages: ExpoPushMessage[]): Promise<ExpoPushTicket[]>;
  getReceipts(ids: string[]): Promise<Record<string, ExpoPushReceipt>>;
}

export type FetchFn = (input: string, init: RequestInit) => Promise<Response>;

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function isDeviceNotRegistered(r: { status: string; details?: ExpoErrorDetails } | undefined): boolean {
  return r?.status === 'error' && r.details?.error === 'DeviceNotRegistered';
}

/** Kod błędu z ticketu/potwierdzenia do logu, np. 'DeviceNotRegistered' albo treść komunikatu. */
export function errorCode(r: { status: string; message?: string; details?: ExpoErrorDetails }): string | null {
  if (r.status !== 'error') return null;
  return r.details?.error ?? r.message ?? 'unknown';
}

interface ExpoEnvelope<T> {
  data?: T;
  errors?: { code?: string; message?: string }[];
}

export class ExpoPushClient implements PushSender {
  private readonly fetchFn: FetchFn;
  private readonly accessToken: string | undefined;

  constructor(opts: { fetch?: FetchFn; accessToken?: string } = {}) {
    this.fetchFn = opts.fetch ?? ((input, init) => fetch(input, init));
    this.accessToken = opts.accessToken || undefined;
  }

  async send(messages: ExpoPushMessage[]): Promise<ExpoPushTicket[]> {
    if (messages.length === 0) return [];
    if (messages.length > MAX_MESSAGES_PER_REQUEST) {
      throw new Error(`Expo: maks. ${MAX_MESSAGES_PER_REQUEST} wiadomości w żądaniu, podano ${messages.length}`);
    }
    const tickets = await this.post<ExpoPushTicket[]>(EXPO_PUSH_SEND_URL, messages);
    if (!Array.isArray(tickets) || tickets.length !== messages.length) {
      throw new ExpoRequestError(
        `Expo: oczekiwano ${messages.length} ticketów, otrzymano ${Array.isArray(tickets) ? tickets.length : 'brak'}`,
        200,
        null,
      );
    }
    return tickets;
  }

  async getReceipts(ids: string[]): Promise<Record<string, ExpoPushReceipt>> {
    if (ids.length === 0) return {};
    if (ids.length > MAX_RECEIPT_IDS_PER_REQUEST) {
      throw new Error(`Expo: maks. ${MAX_RECEIPT_IDS_PER_REQUEST} id potwierdzeń w żądaniu, podano ${ids.length}`);
    }
    return (await this.post<Record<string, ExpoPushReceipt>>(EXPO_PUSH_RECEIPTS_URL, { ids })) ?? {};
  }

  private async post<T>(url: string, body: unknown): Promise<T | undefined> {
    const headers: Record<string, string> = {
      accept: 'application/json',
      'accept-encoding': 'gzip, deflate',
      'content-type': 'application/json',
    };
    if (this.accessToken) headers.authorization = `Bearer ${this.accessToken}`;

    const res = await this.fetchFn(url, { method: 'POST', headers, body: JSON.stringify(body) });
    let json: ExpoEnvelope<T> | null = null;
    try {
      json = (await res.json()) as ExpoEnvelope<T>;
    } catch {
      json = null;
    }
    const firstError = json?.errors?.[0];
    if (!res.ok || firstError) {
      const code = firstError?.code ?? null;
      const msg = firstError?.message ?? `HTTP ${res.status}`;
      throw new ExpoRequestError(`Expo ${url.slice(url.lastIndexOf('/') + 1)}: ${code ?? ''} ${msg}`.trim(), res.status, code);
    }
    return json?.data;
  }
}
