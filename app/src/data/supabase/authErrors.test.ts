import { describe, expect, it } from 'vitest';

import { isAccountGone } from './authErrors';

describe('isAccountGone', () => {
  it('konto usunięte (GoTrue: 403 user_not_found – sprawdzone lokalnie)', () => {
    expect(isAccountGone({ status: 403, code: 'user_not_found' })).toBe(true);
    expect(isAccountGone({ code: 'session_not_found' })).toBe(true);
    expect(isAccountGone({ status: 401 })).toBe(true);
  });

  it('błąd sieci / serwera – zostajemy przy sesji', () => {
    expect(isAccountGone({ status: 0 })).toBe(false);
    expect(isAccountGone({})).toBe(false);
    expect(isAccountGone({ status: 500, code: 'unexpected_failure' })).toBe(false);
  });
});
