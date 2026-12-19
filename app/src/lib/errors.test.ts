import { describe, expect, it } from 'vitest';

import { OFFLINE_MESSAGE, userErrorMessage } from './errors';

describe('userErrorMessage', () => {
  it.each([
    'Error: fetch failed: java.net.ConnectException: Failed to connect to /10.0.2.2:54321', // Android (emulator)
    'TypeError: Network request failed',
    'TypeError: Failed to fetch',
    'Failed to send a request to the Edge Function',
    'The Internet connection appears to be offline.',
  ])('zamienia błąd sieci: %s', (m) => {
    expect(userErrorMessage(m)).toBe(OFFLINE_MESSAGE);
  });
  it('zostawia inne komunikaty', () => {
    expect(userErrorMessage('SAOS: limit zapytań')).toBe('SAOS: limit zapytań');
  });
});
