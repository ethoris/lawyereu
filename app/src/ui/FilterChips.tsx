// Pasek chipów (jeden wybrany) – filtry typu aktu w „Prawie”, sądu w orzecznictwie, zakładki ekranu aktu.

import { Pressable, ScrollView, StyleSheet, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';

import { AppText } from './Text';
import { MIN_TOUCH, radius, spacing, useTheme } from './theme';

export interface ChipOption<K extends string> {
  key: K;
  label: string;
}

export function FilterChips<K extends string>({
  options,
  value,
  onChange,
  accessibilityLabel,
  inset = spacing.lg,
}: {
  options: readonly ChipOption<K>[];
  value: K;
  onChange: (key: K) => void;
  accessibilityLabel: string;
  /** Odstęp z lewej/prawej (0 – w treści z własnym marginesem). */
  inset?: number;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroller}
      contentContainerStyle={[styles.row, { paddingHorizontal: inset }]}
      accessibilityLabel={accessibilityLabel}
    >
      {options.map((o) => (
        <Chip key={o.key} label={o.label} selected={o.key === value} onPress={() => onChange(o.key)} />
      ))}
    </ScrollView>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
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

/** Segmenty (zakładki w obrębie ekranu) – cała szerokość, równe części. */
export function Segments<K extends string>({
  options,
  value,
  onChange,
}: {
  options: readonly ChipOption<K>[];
  value: K;
  onChange: (key: K) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.segments, { backgroundColor: colors.surfaceAlt }]} accessibilityRole="tablist">
      {options.map((o) => {
        const selected = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={o.label}
            style={({ pressed }) => [
              styles.segment,
              selected && { backgroundColor: colors.background, borderColor: colors.border },
              { opacity: pressed ? 0.7 : 1 },
            ]}
          >
            <AppText
              variant="bodyStrong"
              color={selected ? colors.text : colors.textMuted}
              numberOfLines={1}
              // Duża czcionka w telefonie: pomniejszamy napis zamiast ucinać („Orzeczni…”).
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {o.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Pole wyszukiwania w stylu aplikacji. */
export function SearchField({ style, ...props }: TextInputProps & { style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <TextInput
      placeholderTextColor={colors.textMuted}
      autoCorrect={false}
      autoCapitalize="none"
      returnKeyType="search"
      clearButtonMode="while-editing"
      {...props}
      style={[styles.input, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surface }, style]}
    />
  );
}

const styles = StyleSheet.create({
  // Bez tego lista pod spodem (flex: 1) ściska pasek i ucina chipsy.
  scroller: { flexGrow: 0, flexShrink: 0 },
  row: { gap: spacing.sm, paddingVertical: spacing.sm },
  chip: {
    minHeight: MIN_TOUCH,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radius.lg * 2,
    borderWidth: 1,
  },
  chipText: { fontSize: 15 },
  segments: { flexDirection: 'row', borderRadius: radius.md, padding: 3, gap: 3 },
  segment: {
    flex: 1,
    minHeight: MIN_TOUCH - 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md - 2,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'transparent',
    paddingHorizontal: spacing.sm,
  },
  input: {
    minHeight: MIN_TOUCH,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
});
