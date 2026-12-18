import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from './Text';
import { spacing } from './theme';

export function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <AppText variant="heading">{title}</AppText>
        {subtitle ? (
          <AppText variant="caption" muted>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** Para „etykieta: wartość” w szczegółach. */
export function Field({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null;
  return (
    <View style={styles.field}>
      <AppText variant="label" muted>
        {label}
      </AppText>
      <AppText variant="body">{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
  header: { gap: 2 },
  field: { gap: 2 },
});
