// Znaczniki (nieklikalne): tematy aplikacji i słowa kluczowe ISAP na karcie aktu.

import { StyleSheet, View } from 'react-native';

import type { CardTags } from '../lib/tags';
import { AppText } from './Text';
import { radius, spacing, useTheme } from './theme';

export function TagRow({ tags }: { tags: CardTags }) {
  const { colors } = useTheme();
  if (tags.topics.length === 0 && tags.keywords.length === 0) return null;
  const label = [
    tags.topics.length ? `Tematy: ${tags.topics.join(', ')}` : null,
    tags.keywords.length ? `Słowa kluczowe ISAP: ${tags.keywords.join(', ')}` : null,
  ]
    .filter(Boolean)
    .join('. ');
  return (
    <View style={styles.row} accessible accessibilityLabel={label}>
      {tags.topics.map((t) => (
        <View key={`t:${t}`} style={[styles.tag, { backgroundColor: colors.surfaceAlt, borderColor: colors.surfaceAlt }]}>
          <AppText variant="label">{t}</AppText>
        </View>
      ))}
      {tags.keywords.map((k) => (
        <View key={`k:${k}`} style={[styles.tag, { borderColor: colors.border }]}>
          <AppText variant="label" muted>
            {k}
          </AppText>
        </View>
      ))}
      {tags.moreKeywords > 0 ? (
        <AppText variant="label" muted style={styles.more}>
          +{tags.moreKeywords}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, alignItems: 'center' },
  tag: { borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 2 },
  more: { paddingHorizontal: spacing.xs },
});
