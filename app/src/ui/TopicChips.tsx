import { Pressable, ScrollView, StyleSheet } from 'react-native';

import { useAsync } from '../data/hooks';
import { useRepository } from '../data/DataProvider';
import { AppText } from './Text';
import { MIN_TOUCH, radius, spacing, useTheme } from './theme';

/** Filtr tematów (tabela topics). `null` = wszystkie. */
export function TopicChips({ value, onChange }: { value: string | null; onChange: (slug: string | null) => void }) {
  const repo = useRepository();
  const { data: topics } = useAsync(() => repo.listTopics(), [repo]);
  const options = [{ slug: null as string | null, name: 'Wszystkie' }, ...(topics ?? [])];
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroller}
      contentContainerStyle={styles.row}
      accessibilityLabel="Filtr tematów"
    >
      {options.map((t) => (
        <Chip key={t.slug ?? 'all'} label={t.name} selected={value === t.slug} onPress={() => onChange(t.slug)} />
      ))}
    </ScrollView>
  );
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={`Temat: ${label}`}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: selected ? colors.primary : colors.surface,
          borderColor: selected ? colors.primary : colors.border,
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <AppText variant="bodyStrong" color={selected ? colors.onPrimary : colors.text} style={styles.chipText}>
        {label}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Bez tego lista pod spodem (flex: 1) ściska pasek i ucina chipsy.
  scroller: { flexGrow: 0, flexShrink: 0 },
  row: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  chip: {
    minHeight: MIN_TOUCH,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg * 2,
    borderWidth: 1,
  },
  chipText: { fontSize: 15 },
});
