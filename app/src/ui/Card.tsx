import { Link, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { radius, spacing, useTheme } from './theme';

/**
 * Karta; z `href` jej główna część jest linkiem do ekranu szczegółów.
 * `footer` (np. link do ISAP) leży poza obszarem linku – zagnieżdżone elementy klikalne byłyby
 * niedostępne dla czytników ekranu i na webie wywoływałyby oba linki naraz.
 */
export function Card({
  children,
  footer,
  href,
  accessibilityLabel,
  style,
}: {
  children: ReactNode;
  footer?: ReactNode;
  href?: Href;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const [pressed, setPressed] = useState(false);
  const box = [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, style];
  if (!href) {
    return (
      <View style={[box, styles.padded]}>
        {children}
        {footer}
      </View>
    );
  }
  return (
    <View style={box}>
      {/* Link asChild (Slot) scala styl jako obiekt: styl-funkcja (pressed) ginął, a tablica w dev rzuca błąd –
          stąd spłaszczony obiekt i stan wciśnięcia z onPressIn/onPressOut. */}
      <Link href={href} asChild>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={accessibilityLabel}
          accessibilityHint="Otwiera szczegóły"
          onPressIn={() => setPressed(true)}
          onPressOut={() => setPressed(false)}
          style={StyleSheet.flatten([styles.padded, pressed && { backgroundColor: colors.surfaceAlt }])}
        >
          {children}
        </Pressable>
      </Link>
      {footer ? <View style={styles.footer}>{footer}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  padded: { padding: spacing.lg, gap: spacing.sm },
  footer: { paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
});
