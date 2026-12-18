import { StyleSheet, View } from 'react-native';

import { entryCountdown } from '../lib/countdown';
import { formatDatePl, type IsoDate } from '../lib/dates';
import { AppText } from './Text';
import { radius, spacing, useTheme } from './theme';

/** Plakietka licznika: „za 14 dni” / „dziś” / „obowiązuje od 3 dni”. */
export function CountdownBadge({ date, today }: { date: IsoDate | null; today: IsoDate }) {
  const { colors } = useTheme();
  const c = entryCountdown(date, today);
  const palette =
    c.state === 'future'
      ? { bg: colors.surfaceAlt, fg: colors.primary }
      : c.state === 'today'
        ? { bg: colors.primary, fg: colors.onPrimary }
        : c.state === 'past'
          ? { bg: colors.successBg, fg: colors.success }
          : { bg: colors.surfaceAlt, fg: colors.textMuted };
  return (
    <View style={[styles.badge, { backgroundColor: palette.bg }]} accessibilityLabel={c.sentence}>
      <AppText variant="label" color={palette.fg}>
        {c.label}
      </AppText>
    </View>
  );
}

/** Linia „Wejście w życie: 1 stycznia 2027” + licznik. */
export function EntryLine({
  date,
  today,
  provisions,
  emptyText = 'Brak daty wejścia w życie',
}: {
  date: IsoDate | null;
  today: IsoDate;
  provisions?: string | null;
  emptyText?: string;
}) {
  if (!date) {
    return (
      <AppText variant="caption" muted>
        {emptyText}
      </AppText>
    );
  }
  return (
    <View style={styles.row}>
      <CountdownBadge date={date} today={today} />
      <View style={styles.rowText}>
        <AppText variant="caption">{formatDatePl(date)}</AppText>
        {provisions ? (
          <AppText variant="caption" muted>
            {provisions}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 3, alignSelf: 'flex-start' },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  rowText: { flex: 1, gap: 2 },
});
