// Kliknięcie powiadomienia → ekran z data.url (ścieżka Expo Router), także gdy powiadomienie uruchomiło aplikację.

import * as Notifications from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { useEffect } from 'react';

import { notificationTargetPath } from '../lib/push';
import { pushSupported } from './native';

export function useNotificationObserver(): void {
  useEffect(() => {
    if (!pushSupported) return;
    const handled = new Set<string>();

    function open(response: Notifications.NotificationResponse | null | undefined) {
      if (!response || response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
      const id = response.notification.request.identifier;
      if (handled.has(id)) return;
      handled.add(id);
      const path = notificationTargetPath(response.notification.request.content.data);
      try {
        Notifications.clearLastNotificationResponse();
      } catch {
        // starsze platformy – bez znaczenia dla nawigacji
      }
      if (path) router.push(path as Href);
    }

    // Zimny start: aplikację otworzyło kliknięcie powiadomienia.
    try {
      open(Notifications.getLastNotificationResponse());
    } catch (e) {
      console.warn('[push] Ostatnie powiadomienie:', e instanceof Error ? e.message : e);
    }
    const subscription = Notifications.addNotificationResponseReceivedListener(open);
    return () => subscription.remove();
  }, []);
}
