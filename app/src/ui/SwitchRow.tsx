import { Pressable, StyleSheet, Switch, View } from 'react-native';

import { AppText } from './Text';
import { MIN_TOUCH, spacing, useTheme } from './theme';

/** Wiersz z przełącznikiem; cały wiersz jest klikalny (większy obszar dotyku), czytnik ekranu widzi „przełącznik”. */
export function SwitchRow({
  label,
  description,
  value,
  onValueChange,
  disabled = false,
}: {
  label: string;
  description?: string | null;
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const { colors, scheme } = useTheme();
  return (
    <Pressable
      onPress={() => onValueChange(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={description ?? undefined}
      accessibilityState={{ checked: value, disabled }}
      style={({ pressed }) => [styles.row, { opacity: disabled ? 0.55 : pressed ? 0.7 : 1 }]}
    >
      <View style={styles.text}>
        <AppText variant="bodyStrong">{label}</AppText>
        {description ? (
          <AppText variant="caption" muted>
            {description}
          </AppText>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        trackColor={{ false: colors.stepTodo, true: colors.primary }}
        // Wyłączony w trybie ciemnym: gałka w kolorze tła była niewidoczna.
        thumbColor={value || scheme === 'light' ? colors.background : colors.textMuted}
        // Wiersz obsługuje dostępność – sam przełącznik nie jest osobnym elementem.
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: MIN_TOUCH,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
  },
  text: { flex: 1, gap: 2 },
});
