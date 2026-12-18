import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { useDataSource } from '../data/DataProvider';
import { formatDateTimePl } from '../lib/dates';
import { fixtures } from '../data/mock/fixtures';
import { AppText } from './Text';
import { MIN_TOUCH, radius, spacing, useTheme } from './theme';

export function LoadingView({ label = 'Wczytywanie…' }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.center} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.primary} size="large" />
      <AppText variant="caption" muted>
        {label}
      </AppText>
    </View>
  );
}

export function ErrorView({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  const { colors } = useTheme();
  return (
    <View style={styles.center} accessibilityLiveRegion="assertive">
      <AppText variant="heading">Nie udało się pobrać danych</AppText>
      <AppText variant="caption" muted style={styles.centerText}>
        {error.message}
      </AppText>
      {onRetry ? (
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          style={({ pressed }) => [styles.button, { backgroundColor: colors.primary, opacity: pressed ? 0.8 : 1 }]}
        >
          <AppText variant="bodyStrong" color={colors.onPrimary}>
            Spróbuj ponownie
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

export function EmptyView({ title, text, children }: { title: string; text?: string; children?: ReactNode }) {
  return (
    <View style={styles.center}>
      <AppText variant="bodyStrong" style={styles.centerText}>
        {title}
      </AppText>
      {text ? (
        <AppText variant="caption" muted style={styles.centerText}>
          {text}
        </AppText>
      ) : null}
      {children}
    </View>
  );
}

/** Informacja, że aplikacja działa na danych przykładowych (bez backendu). */
export function MockDataBanner() {
  const { config } = useDataSource();
  const { colors } = useTheme();
  if (config.kind !== 'mock') return null;
  return (
    <View style={[styles.banner, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}>
      <AppText variant="label">Dane przykładowe</AppText>
      <AppText variant="caption" muted>
        Aplikacja działa bez serwera, na odpowiedziach API Sejmu pobranych {formatDateTimePl(fixtures.meta.fetched_at)}.
        {config.reason === 'missing-config' ? ' Ustaw EXPO_PUBLIC_SUPABASE_URL i klucz, aby pobierać aktualne dane.' : ''}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md },
  centerText: { textAlign: 'center' },
  button: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.md,
    justifyContent: 'center',
  },
  banner: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, gap: 2 },
});
