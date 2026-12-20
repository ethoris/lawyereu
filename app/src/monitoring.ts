// Sentry: awarie i błędy aplikacji. Włączone tylko w zbudowanej aplikacji z EXPO_PUBLIC_SENTRY_DSN.
// Import z efektem ubocznym – pierwszy w app/_layout.tsx, żeby złapać także błędy przy starcie.

import * as Sentry from '@sentry/react-native';

import { ANONYMOUS_USER, resolveDsn, scrubBreadcrumb, scrubEvent, setErrorReporter } from './lib/errorReporting';

const dsn = resolveDsn(process.env.EXPO_PUBLIC_SENTRY_DSN);

if (dsn && !__DEV__) {
  Sentry.init({
    dsn,
    sendDefaultPii: false,
    // Statystyki sesji wymagają identyfikatora instalacji, a nagrywania i pomiarów wydajności nie potrzebujemy.
    enableAutoSessionTracking: false,
    attachScreenshot: false,
    attachViewHierarchy: false,
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
    beforeSend: (event) => scrubEvent(event),
  });
  // Awarie natywne omijają beforeSend – stałą tożsamość ustawiamy więc także tutaj.
  Sentry.setUser({ ...ANONYMOUS_USER });
  setErrorReporter((error) => {
    Sentry.captureException(error);
  });
}

export { Sentry };
