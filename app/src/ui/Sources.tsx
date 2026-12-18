// Źródła i data pobrania – CLAUDE.md: „Każda informacja ma źródło (URL/ELI) i datę pobrania”.

import { StyleSheet, View } from 'react-native';

import { formatDateTimePl } from '../lib/dates';
import { ExternalLink } from './ExternalLink';
import { AppText } from './Text';
import { radius, spacing, useTheme } from './theme';

export interface SourceLink {
  label: string;
  url: string | null;
}

export function Sources({ links, fetchedAt, note }: { links: SourceLink[]; fetchedAt: string | null; note?: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.box, { borderColor: colors.border }]}>
      <AppText variant="heading">Źródła</AppText>
      {links
        .filter((l): l is { label: string; url: string } => Boolean(l.url))
        .map((l) => (
          <ExternalLink key={l.url} url={l.url} label={l.label} />
        ))}
      {fetchedAt ? (
        <AppText variant="caption" muted>
          Dane pobrano: {formatDateTimePl(fetchedAt)}
        </AppText>
      ) : null}
      {note ? (
        <AppText variant="caption" muted>
          {note}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderTopWidth: 1, paddingTop: spacing.lg, gap: spacing.xs, borderRadius: radius.sm },
});
