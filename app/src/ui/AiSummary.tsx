// Streszczenie AI z obowiązkową etykietą i linkiem do źródła (CLAUDE.md: „Twarde zasady prawne i treściowe”).

import { StyleSheet, View } from 'react-native';

import { formatDateTimePl } from '../lib/dates';
import type { SummaryDetails } from '../data/types';
import { ExternalLink } from './ExternalLink';
import { AppText } from './Text';
import { radius, spacing, useTheme } from './theme';

export type SummarySubject = 'act' | 'bill';

export const AI_SUMMARY_LABEL: Record<SummarySubject, string> = {
  act: 'Streszczenie (AI) — może zawierać błędy i nie jest poradą prawną. Sprawdź tekst aktu.',
  bill: 'Streszczenie (AI) — może zawierać błędy i nie jest poradą prawną. Sprawdź tekst projektu.',
};

export const SUMMARY_PENDING = 'Streszczenie w przygotowaniu';

/** Krótka wersja na listę: etykieta + 3 linie streszczenia. Link do źródła jest na karcie / w szczegółach. */
export function AiSummaryPreview({ summary, subject }: { summary: string | null; subject: SummarySubject }) {
  const { colors } = useTheme();
  if (!summary) {
    return (
      <AppText variant="caption" muted>
        {SUMMARY_PENDING}
      </AppText>
    );
  }
  return (
    <View style={[styles.preview, { backgroundColor: colors.aiBg, borderColor: colors.aiBorder }]}>
      <AppText variant="label" color={colors.aiText}>
        {AI_SUMMARY_LABEL[subject]}
      </AppText>
      <AppText variant="body" numberOfLines={3}>
        {summary}
      </AppText>
    </View>
  );
}

/** Pełne streszczenie w szczegółach: co się zmienia, kogo dotyczy, etykieta, link do źródła, data i model. */
export function AiSummaryBlock({
  summary,
  details,
  subject,
  sourceUrl,
  sourceLabel,
  generatedAt,
  model,
}: {
  summary: string | null;
  details: SummaryDetails | null;
  subject: SummarySubject;
  sourceUrl: string | null;
  sourceLabel: string;
  generatedAt: string | null;
  model: string | null;
}) {
  const { colors } = useTheme();
  if (!summary) {
    return (
      <View style={[styles.block, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <AppText variant="bodyStrong">{SUMMARY_PENDING}</AppText>
        <AppText variant="caption" muted>
          Streszczenie przygotowuje automat po pobraniu tekstu. Do tego czasu skorzystaj z tekstu źródłowego.
        </AppText>
        {sourceUrl ? <ExternalLink url={sourceUrl} label={sourceLabel} /> : null}
      </View>
    );
  }
  const keyChanges = details?.key_changes ?? [];
  const affected = details?.affected ?? [];
  return (
    <View
      style={[styles.block, { backgroundColor: colors.aiBg, borderColor: colors.aiBorder }]}
      accessibilityLabel="Streszczenie wygenerowane przez AI"
    >
      <AppText variant="label" color={colors.aiText}>
        {AI_SUMMARY_LABEL[subject]}
      </AppText>
      <AppText variant="body">{summary}</AppText>
      {details?.input === 'title' ? (
        <AppText variant="caption" color={colors.aiText}>
          Tekst nie był dostępny – streszczenie powstało tylko na podstawie tytułu.
        </AppText>
      ) : null}
      {details?.input_truncated ? (
        <AppText variant="caption" color={colors.aiText}>
          Tekst był bardzo długi – streszczenie obejmuje tylko jego początek.
        </AppText>
      ) : null}

      {keyChanges.length > 0 ? (
        <View style={styles.list}>
          <AppText variant="bodyStrong">Co się zmienia</AppText>
          {keyChanges.map((item) => (
            <Bullet key={item} text={item} />
          ))}
        </View>
      ) : null}

      {affected.length > 0 ? (
        <View style={styles.list}>
          <AppText variant="bodyStrong">Kogo dotyczy</AppText>
          {affected.map((item) => (
            <Bullet key={item} text={item} />
          ))}
        </View>
      ) : null}

      {sourceUrl ? <ExternalLink url={sourceUrl} label={sourceLabel} /> : null}
      {generatedAt ? (
        <AppText variant="caption" color={colors.aiText}>
          Wygenerowano: {formatDateTimePl(generatedAt)}
          {model ? ` · model: ${model}` : ''}
        </AppText>
      ) : null}
    </View>
  );
}

function Bullet({ text }: { text: string }) {
  return (
    <View style={styles.bullet}>
      <AppText variant="body" accessibilityElementsHidden importantForAccessibility="no">
        •
      </AppText>
      <AppText variant="body" style={styles.bulletText}>
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  preview: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  block: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  list: { gap: spacing.xs, marginTop: spacing.xs },
  bullet: { flexDirection: 'row', gap: spacing.sm },
  bulletText: { flex: 1 },
});
