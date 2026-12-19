// Pozycja listy „Prawo”: przedmiot aktu (duży), typ + Dz.U. + status, „Kodeks →” dla kodeksów.

import { Link } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';

import type { LawActListItem } from '../data/types';
import { formatDatePl } from '../lib/dates';
import { lawActPath, lawKindLabel, lawListMeta } from '../lib/law';
import { codeScreenPath } from '../lib/provisions';
import { Card } from './Card';
import { AppText } from './Text';
import { MIN_TOUCH, useTheme } from './theme';

export function LawCard({ item }: { item: LawActListItem }) {
  const { colors } = useTheme();
  const meta = [lawListMeta(item), item.announcement_date ? `z ${formatDatePl(item.announcement_date)} r.` : null]
    .filter(Boolean)
    .join(' · ');
  const kind = lawKindLabel(item.kind);
  return (
    <Card
      href={lawActPath(item.eli)}
      accessibilityLabel={`${item.subject}. ${meta}${kind ? `. ${kind}` : ''}`}
      footer={
        item.code_slug ? (
          <Link href={codeScreenPath(item.code_slug)} asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={`${item.subject} – artykuły kodeksu`} style={styles.code}>
              <AppText variant="bodyStrong" color={colors.primary}>
                Kodeks →
              </AppText>
            </Pressable>
          </Link>
        ) : undefined
      }
    >
      <AppText variant="heading">{item.subject}</AppText>
      <AppText variant="caption" muted>
        {meta}
      </AppText>
      {kind ? (
        <AppText variant="label" color={colors.warning}>
          {kind}
        </AppText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  code: { minHeight: MIN_TOUCH, justifyContent: 'center', alignSelf: 'flex-start' },
});
