import { StyleSheet, View } from 'react-native';

import type { ProcessStage } from '../data/types';
import { formatDatePl } from '../lib/dates';
import { buildTimeline } from '../lib/stages';
import { AppText } from './Text';
import { radius, spacing, useTheme } from './theme';

/** Oś etapów procesu (process_stages) – podetapy wcięte. */
export function StageTimeline({ stages }: { stages: readonly ProcessStage[] }) {
  const { colors } = useTheme();
  const items = buildTimeline(stages);
  if (items.length === 0) {
    return (
      <AppText variant="body" muted>
        Brak pobranych etapów.
      </AppText>
    );
  }
  return (
    <View>
      {items.map(({ stage, depth, stepLabel }, i) => (
        <View
          key={stage.ordinal}
          style={[styles.row, { marginLeft: Math.min(depth, 3) * spacing.lg }]}
          accessible
          accessibilityLabel={[
            stage.stage_date ? formatDatePl(stage.stage_date) : 'bez daty',
            stage.stage_name,
            stage.decision,
          ]
            .filter(Boolean)
            .join(', ')}
        >
          <View style={styles.rail}>
            <View
              style={[
                styles.dot,
                { backgroundColor: stepLabel ? colors.primary : colors.border },
                depth > 0 && styles.dotSmall,
              ]}
            />
            {i < items.length - 1 ? <View style={[styles.line, { backgroundColor: colors.border }]} /> : null}
          </View>
          <View style={styles.body}>
            <AppText variant="caption" muted>
              {stage.stage_date ? formatDatePl(stage.stage_date) : 'bez daty'}
              {stepLabel ? ` · ${stepLabel}` : ''}
            </AppText>
            <AppText variant={depth === 0 ? 'bodyStrong' : 'body'}>{stage.stage_name}</AppText>
            {stage.decision ? (
              <AppText variant="caption" muted>
                Decyzja: {stage.decision}
              </AppText>
            ) : null}
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md },
  rail: { width: 14, alignItems: 'center' },
  dot: { width: 12, height: 12, borderRadius: radius.sm, marginTop: 4 },
  dotSmall: { width: 8, height: 8, marginTop: 6 },
  line: { width: 2, flex: 1, marginTop: 2 },
  body: { flex: 1, paddingBottom: spacing.md, gap: 2 },
});
