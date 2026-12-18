// Web: powiadomienia push nie są obsługiwane – bez importu expo-notifications (ostrzeżenia i zbędny kod w bundlu).

import type { TokenResult } from './native';

export type { TokenResult } from './native';

export const ANDROID_CHANNEL_ID = 'default';

export const pushSupported = false;

export function configureForegroundHandler(): void {}

export async function obtainPushToken(_opts: { ask: boolean }): Promise<TokenResult> {
  return { ok: false, status: 'unsupported-web' };
}
