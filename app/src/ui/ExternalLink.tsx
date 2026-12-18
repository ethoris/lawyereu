import * as WebBrowser from 'expo-web-browser';
import { Linking, Platform, Pressable, StyleSheet } from 'react-native';

import { AppText } from './Text';
import { MIN_TOUCH, spacing, useTheme } from './theme';

export async function openExternal(url: string): Promise<void> {
  if (Platform.OS === 'web') {
    await Linking.openURL(url);
    return;
  }
  try {
    await WebBrowser.openBrowserAsync(url);
  } catch {
    await Linking.openURL(url);
  }
}

/** Link do zewnętrznego źródła (ISAP, Sejm, API). Otwiera przeglądarkę w aplikacji. */
export function ExternalLink({ url, label, hint }: { url: string; label: string; hint?: string }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => void openExternal(url)}
      accessibilityRole="link"
      accessibilityLabel={label}
      accessibilityHint={hint ?? 'Otwiera stronę w przeglądarce'}
      hitSlop={4}
      style={({ pressed }) => [styles.link, { opacity: pressed ? 0.6 : 1 }]}
    >
      <AppText variant="bodyStrong" color={colors.primary} style={styles.text}>
        {label} ↗
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  link: { minHeight: MIN_TOUCH, justifyContent: 'center', paddingVertical: spacing.xs },
  text: { textDecorationLine: 'underline' },
});
