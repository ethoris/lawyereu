// Placeholder – wybór tematów i obserwowanych aktów powstaje w Etapie 4 (user_topics, user_watched_acts).

import { StyleSheet, View } from 'react-native';

import { AppText } from '@/src/ui/Text';
import { spacing, useTheme } from '@/src/ui/theme';

export default function TematyScreen() {
  const { colors } = useTheme();
  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <AppText variant="heading">Tematy i powiadomienia</AppText>
      <AppText variant="body" muted style={styles.text}>
        Wkrótce: wybór tematów i aktów do obserwowania oraz powiadomienia o zmianach.
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.sm },
  text: { textAlign: 'center' },
});
