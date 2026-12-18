// Cienka warstwa nad expo-notifications: zgoda, kanał Androida, token Expo, obsługa powiadomień na pierwszym planie.
// Na webie nic nie robi (powiadomienia push działają tylko w aplikacji na Androida i iOS).

import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { pushPlatform, resolveProjectId, type PushStatus } from '../lib/push';

/** Backend nie podaje channelId – Expo dostarcza wtedy do kanału 'default'. */
export const ANDROID_CHANNEL_ID = 'default';

export const pushSupported = Platform.OS === 'android' || Platform.OS === 'ios';

let foregroundHandlerSet = false;

/** Powiadomienie, które przyjdzie przy otwartej aplikacji, też pokazujemy (bez dźwięku – to nie alarm). */
export function configureForegroundHandler(): void {
  if (!pushSupported || foregroundHandlerSet) return;
  foregroundHandlerSet = true;
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
}

/** Kanał trzeba utworzyć przed prośbą o zgodę (Android 13+ pokazuje pytanie dopiero, gdy kanał istnieje). */
async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(ANDROID_CHANNEL_ID, {
    name: 'Zmiany w prawie',
    description: 'Nowe akty, etapy projektów ustaw i daty wejścia w życie z Twoich tematów i obserwowanych.',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
}

export type TokenResult =
  | { ok: true; token: string; platform: 'android' | 'ios' }
  | { ok: false; status: Exclude<PushStatus, 'on' | 'off'>; detail?: string };

const isExpoGo = (): boolean => Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

/**
 * Token Expo tego urządzenia. `ask` = wolno pokazać systemowe pytanie o zgodę (tylko po włączeniu przełącznika
 * przez użytkownika – nigdy przy starcie aplikacji).
 */
export async function obtainPushToken({ ask }: { ask: boolean }): Promise<TokenResult> {
  const platform = pushPlatform(Platform.OS);
  if (!platform) return { ok: false, status: 'unsupported-web' };

  const projectId = resolveProjectId({
    expoConfigExtra: Constants.expoConfig?.extra as { eas?: { projectId?: unknown } } | undefined,
    easConfig: Constants.easConfig as { projectId?: unknown } | null | undefined,
    env: process.env.EXPO_PUBLIC_EAS_PROJECT_ID,
  });

  try {
    await ensureAndroidChannel();
    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && ask && permission.canAskAgain) {
      permission = await Notifications.requestPermissionsAsync({
        ios: { allowAlert: true, allowBadge: false, allowSound: true },
      });
    }
    const provisional = permission.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
    if (!permission.granted && !provisional) return { ok: false, status: 'denied' };

    if (!projectId) return { ok: false, status: 'no-project-id' };
    const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
    return { ok: true, token: data, platform };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    let detail = message;
    if (isExpoGo()) detail = 'w Expo Go powiadomienia push nie działają – potrzebna wersja deweloperska (development build)';
    else if (!Device.isDevice) detail = 'emulator bez Usług Google Play / symulator nie dostaje tokenu push';
    console.warn('[push] Token:', message);
    return { ok: false, status: 'error', detail };
  }
}
