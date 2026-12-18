import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';

import { DataProvider } from '@/src/data/DataProvider';
import { useTheme } from '@/src/ui/theme';

export {
  // Błędy renderowania łapie granica błędów Expo Router.
  ErrorBoundary,
} from 'expo-router';

export const unstable_settings = {
  // Po przeładowaniu na ekranie szczegółów zostaje przycisk „wstecz” do zakładek.
  anchor: '(tabs)',
};

export default function RootLayout() {
  const { colors, scheme } = useTheme();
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
      <ThemeProvider value={navTheme}>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        <Stack screenOptions={{ headerBackTitle: 'Wstecz' }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="act/[...eli]" options={{ title: 'Akt prawny' }} />
          <Stack.Screen name="process/[term]/[number]" options={{ title: 'Projekt ustawy' }} />
          <Stack.Screen name="+not-found" options={{ title: 'Nie znaleziono' }} />
        </Stack>
      </ThemeProvider>
    </DataProvider>
  );
}
