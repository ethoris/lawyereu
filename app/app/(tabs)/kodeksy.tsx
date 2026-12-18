// Placeholder – ekran Kodeksów powstaje w Etapie 3 (spis treści, artykuł, objaśnienia z etykietą AI).

import { StyleSheet, View } from 'react-native';

import { AppText } from '@/src/ui/Text';
import { spacing, useTheme } from '@/src/ui/theme';

export default function KodeksyScreen() {
  const { colors } = useTheme();
  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AppText variant="heading">Kodeksy</AppText>
      <AppText variant="body" muted style={styles.text}>
        Wkrótce: teksty kodeksów (pracy, cywilnego, karnego i innych) z objaśnieniami.
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.sm },
  text: { textAlign: 'center' },
});
