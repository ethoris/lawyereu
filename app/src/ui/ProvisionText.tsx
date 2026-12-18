// Tekst artykułu: bloki (§ / ust. / pkt) z wcięciami punktów i liter, wyróżnione oznaczenia, uchylone wyszarzone.
// Tekst można zaznaczać i kopiować (selectable).

import { StyleSheet, View } from 'react-native';

import type { ArticleBlock } from '../lib/codeText';
import { AppText } from './Text';
import { radius, spacing, useTheme } from './theme';

const INDENT = 18;

export function ProvisionText({ blocks, highlight }: { blocks: readonly ArticleBlock[]; highlight?: string | null }) {
  const { colors } = useTheme();
  return (
    <View style={styles.text}>
      {blocks.map((block, i) => {
        const active = highlight != null && block.path === highlight;
        return (
          <View
            key={block.path ?? `${block.label}-${i}`}
            style={[
              styles.block,
              active && { backgroundColor: colors.surface, borderLeftColor: colors.primary },
            ]}
            accessibilityLabel={active ? `Wybrany fragment: ${block.label}` : undefined}
          >
            {block.lines.map((line, j) => (
              <AppText
                key={j}
                variant="body"
                selectable
                muted={block.is_repealed}
                style={[styles.line, { paddingLeft: line.indent * INDENT }]}
              >
                {line.lead ? <AppText variant="bodyStrong" muted={block.is_repealed}>{`${line.lead} `}</AppText> : null}
                {line.text}
              </AppText>
            ))}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  text: { gap: spacing.sm },
  block: {
    gap: 2,
    borderLeftWidth: 3,
    borderLeftColor: 'transparent',
    borderRadius: radius.sm,
    paddingLeft: spacing.sm,
    paddingVertical: 2,
  },
  line: { lineHeight: 25 },
});
