// Pasek etapów: wpłynięcie → I czytanie → II czytanie → III czytanie → Senat → Prezydent → publikacja.

import { StyleSheet, View } from 'react-native';

import {
  processStatus,
  progressAccessibilityLabel,
  progressSegments,
  type ProcessStatusFields,
  type SegmentState,
} from '../lib/legislative';
import { AppText } from './Text';
import { radius, spacing, useTheme, type Palette } from './theme';

function segmentColor(state: SegmentState, colors: Palette): string {
  switch (state) {
    case 'done':
      return colors.success;
    case 'current':
      return colors.primary;
    case 'stopped':
      return colors.danger;
    default:
      return colors.stepTodo;
  }
}

export function StepBar({ process, showLabels = true }: { process: ProcessStatusFields; showLabels?: boolean }) {
  const { colors } = useTheme();
  const segments = progressSegments(process);
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={progressAccessibilityLabel(process)}>
      <View style={styles.bar}>
        {segments.map((s) => (
          <View
            key={s.step}
            style={[
              styles.segment,
              { backgroundColor: segmentColor(s.state, colors) },
              s.state === 'skipped' && styles.skipped,
            ]}
          />
        ))}
      </View>
      {showLabels ? (
        <View style={styles.labels}>
          {segments.map((s) => (
            <AppText
              key={s.step}
              variant="caption"
              numberOfLines={1}
              style={[styles.label, (s.state === 'current' || s.state === 'stopped') && styles.labelActive]}
              color={s.state === 'skipped' || s.state === 'todo' ? colors.textMuted : colors.text}
            >
              {s.shortLabel}
            </AppText>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Etykieta statusu: „Etap: II czytanie”, „Odrzucony w I czytaniu”, „Opublikowana w Dzienniku Ustaw”. */
export function ProcessStatusBadge({ process }: { process: ProcessStatusFields }) {
  const { colors } = useTheme();
  const status = processStatus(process);
  const palette =
    status.tone === 'closed'
      ? { bg: colors.dangerBg, fg: colors.danger }
      : status.tone === 'published'
        ? { bg: colors.successBg, fg: colors.success }
        : { bg: colors.surfaceAlt, fg: colors.text };
  return (
    <View style={[styles.badge, { backgroundColor: palette.bg }]}>
      <AppText variant="label" color={palette.fg}>
        {status.label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', gap: 3, height: 8 },
  segment: { flex: 1, borderRadius: 4 },
  skipped: { opacity: 0.45 },
  labels: { flexDirection: 'row', gap: 3, marginTop: spacing.xs },
  label: { flex: 1, textAlign: 'center', fontSize: 12 },
  labelActive: { fontWeight: '700' },
  badge: { alignSelf: 'flex-start', borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 3 },
});
