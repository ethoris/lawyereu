// Konfiguracja Metro z Expo + identyfikatory map źródeł Sentry (czytelne ślady błędów ze zbudowanej aplikacji).
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

module.exports = getSentryExpoConfig(__dirname);
