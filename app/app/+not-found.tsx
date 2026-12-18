import { Link, Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/src/ui/Text';
import { MIN_TOUCH, spacing, useTheme } from '@/src/ui/theme';

export default function NotFoundScreen() {
  const { colors } = useTheme();
  return (
    <>
      <Stack.Screen options={{ title: 'Nie znaleziono' }} />
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <AppText variant="heading">Ten ekran nie istnieje.</AppText>
        <Link href="/" style={styles.link}>
          <AppText variant="bodyStrong" color={colors.primary}>
            Wróć do Mojego radaru
          </AppText>
        </Link>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md },
  link: { minHeight: MIN_TOUCH, paddingVertical: spacing.md },
});
