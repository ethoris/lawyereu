import { StyleSheet, Text, type TextProps } from 'react-native';

import { useTheme } from './theme';

export type TextVariant = 'title' | 'heading' | 'body' | 'bodyStrong' | 'caption' | 'label';

/** Tekst z motywem. Rozmiary czcionek skalują się z ustawieniami systemu (allowFontScaling domyślnie włączone). */
export function AppText({
  variant = 'body',
  muted = false,
  color,
  style,
  ...rest
}: TextProps & { variant?: TextVariant; muted?: boolean; color?: string }) {
  const { colors } = useTheme();
  return (
    <Text
      {...rest}
      style={[styles[variant], { color: color ?? (muted ? colors.textMuted : colors.text) }, style]}
      accessibilityRole={variant === 'title' || variant === 'heading' ? 'header' : rest.accessibilityRole}
    />
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: '700' },
  body: { fontSize: 16, lineHeight: 23 },
  bodyStrong: { fontSize: 16, lineHeight: 23, fontWeight: '600' },
  caption: { fontSize: 14, lineHeight: 20 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '600', letterSpacing: 0.2 },
});
