// Pierwszy import: włącza zgłaszanie błędów, zanim wystartuje reszta aplikacji.
import { Sentry } from '@/src/monitoring';

import { DarkTheme, DefaultTheme, ErrorBoundary as RouterErrorBoundary, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';

import { DataProvider } from '@/src/data/DataProvider';
import { UserPrefsProvider } from '@/src/data/UserPrefs';
import { PushProvider } from '@/src/push/PushProvider';
import { useNotificationObserver } from '@/src/push/useNotificationObserver';
import { useTheme } from '@/src/ui/theme';

// Błędy renderowania łapie granica błędów Expo Router; opakowanie przekazuje je też do Sentry.
export const ErrorBoundary = Sentry.wrapExpoRouterErrorBoundary(RouterErrorBoundary);

export const unstable_settings = {
  // Po przeładowaniu na ekranie szczegółów zostaje przycisk „wstecz” do zakładek.
  anchor: '(tabs)',
};

function RootLayout() {
  const { colors, scheme } = useTheme();
  // Kliknięcie powiadomienia → ekran z data.url (także przy zimnym starcie).
  useNotificationObserver();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.primary,
      background: colors.background,
      card: colors.background,
      text: colors.text,
      border: colors.border,
    },
  };

  return (
    <DataProvider>
      <UserPrefsProvider>
        <PushProvider>
          <ThemeProvider value={navTheme}>
            <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
            <Stack screenOptions={{ headerBackTitle: 'Wstecz' }}>
              <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
              <Stack.Screen name="act/[...eli]" options={{ title: 'Akt prawny' }} />
              <Stack.Screen name="prawo/[...eli]" options={{ title: 'Akt prawny' }} />
              <Stack.Screen name="process/[term]/[number]" options={{ title: 'Projekt ustawy' }} />
              <Stack.Screen name="kodeks/[slug]/index" options={{ title: 'Kodeks' }} />
              <Stack.Screen name="kodeks/[slug]/[...path]" options={{ title: 'Przepis' }} />
              <Stack.Screen name="powiadomienia" options={{ title: 'Historia powiadomień' }} />
              <Stack.Screen name="o-aplikacji" options={{ title: 'O aplikacji' }} />
              <Stack.Screen name="+not-found" options={{ title: 'Nie znaleziono' }} />
            </Stack>
          </ThemeProvider>
        </PushProvider>
      </UserPrefsProvider>
    </DataProvider>
  );
}

export default Sentry.wrap(RootLayout);
