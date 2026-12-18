// „Wolna interpretacja (AI)” przepisu – generowana na żądanie (Edge Function `explain`), zawsze z etykietą
// z docs/teksty-zastrzezen.md, oznaczeniem przepisu i linkiem do tekstu w ISAP (CLAUDE.md, zasada 1).

import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useRepository } from '../data/DataProvider';
import { formatDatePl, formatDateTimePl } from '../lib/dates';
import { eliDisplay, isapUrlFromEli } from '../lib/eli';
import {
  AI_EXPLANATION_LABEL,
  ExplainFailure,
  EXPLAIN_MESSAGES,
  ISAP_LINK_LABEL,
  type ExplainResponse,
} from '../lib/explain';
import { pathToCitation } from '../lib/provisions';
import { Button } from './Button';
import { ExternalLink } from './ExternalLink';
import { AppText } from './Text';
import { MIN_TOUCH, radius, spacing, useTheme } from './theme';

type Entry =
  | { status: 'loading' }
  | { status: 'done'; data: ExplainResponse }
  | { status: 'error'; error: ExplainFailure };

export interface ExplainTarget {
  path: string;
  label: string;
}

export function AiExplanationPanel({
  codeEli,
  codeName,
  targets,
  selected,
  onSelect,
  isRepealed,
  tjEli,
}: {
  codeEli: string;
  codeName: string;
  /** Pierwszy = cały artykuł, dalej jego części (§, ust., pkt). */
  targets: readonly ExplainTarget[];
  selected: string;
  onSelect: (path: string) => void;
  /** Artykuł uchylony – nie ma czego objaśniać. */
  isRepealed: boolean;
  tjEli: string | null;
}) {
  const repo = useRepository();
  const { colors } = useTheme();
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const entry = entries[selected];
  const citation = pathToCitation(selected);
  const isapFallback = tjEli ? isapUrlFromEli(tjEli) : null;

  const load = async (path: string) => {
    setEntries((e) => ({ ...e, [path]: { status: 'loading' } }));
    try {
      const data = await repo.explainProvision(codeEli, path);
      if (mounted.current) setEntries((e) => ({ ...e, [path]: { status: 'done', data } }));
    } catch (err) {
      const error =
        err instanceof ExplainFailure ? err : new ExplainFailure('network', EXPLAIN_MESSAGES.network);
      if (mounted.current) setEntries((e) => ({ ...e, [path]: { status: 'error', error } }));
    }
  };

  return (
    <View style={styles.panel}>
      <AppText variant="caption" muted>
        Objaśnienie prostym językiem przygotowuje sztuczna inteligencja na podstawie samego tekstu przepisu. Może
        zawierać błędy lub uproszczenia.
      </AppText>

      {targets.length > 1 ? (
        <View style={styles.targets} accessibilityRole="radiogroup" accessibilityLabel="Co objaśnić">
          {targets.map((t) => {
            const active = t.path === selected;
            return (
              <Pressable
                key={t.path}
                onPress={() => onSelect(t.path)}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                accessibilityLabel={t.label}
                style={[
                  styles.chip,
                  {
                    backgroundColor: active ? colors.primary : colors.surface,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <AppText variant="label" color={active ? colors.onPrimary : colors.text}>
                  {t.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {isRepealed ? (
        <AppText variant="body" muted>
          {EXPLAIN_MESSAGES.repealed}
        </AppText>
      ) : !entry ? (
        <Button
          label={`Pokaż wolną interpretację (AI): ${citation}`}
          variant="primary"
          onPress={() => void load(selected)}
          accessibilityHint="Pobiera objaśnienie przepisu przygotowane przez sztuczną inteligencję"
        />
      ) : entry.status === 'loading' ? (
        <View style={styles.loading} accessibilityLiveRegion="polite">
          <Button label="Przygotowuję objaśnienie…" busy onPress={() => {}} />
          <AppText variant="caption" muted>
            Pierwsze objaśnienie przepisu może potrwać do kilkudziesięciu sekund. Kolejne osoby dostaną je od razu.
          </AppText>
        </View>
      ) : entry.status === 'error' ? (
        <View
          style={[styles.error, { backgroundColor: colors.dangerBg, borderColor: colors.danger }]}
          accessibilityLiveRegion="assertive"
        >
          <AppText variant="bodyStrong" color={colors.danger}>
            {entry.error.message}
          </AppText>
          {entry.error.retryable ? (
            <Button label="Spróbuj ponownie" onPress={() => void load(selected)} />
          ) : null}
        </View>
      ) : (
        <ExplanationCard data={entry.data} codeName={codeName} isapFallback={isapFallback} />
      )}
    </View>
  );
}

function ExplanationCard({
  data,
  codeName,
  isapFallback,
}: {
  data: ExplainResponse;
  codeName: string;
  isapFallback: string | null;
}) {
  const { colors } = useTheme();
  const isap = data.isap_url ?? isapFallback;
  return (
    <View
      style={[styles.card, { backgroundColor: colors.aiBg, borderColor: colors.aiBorder }]}
      accessibilityLabel="Wolna interpretacja przepisu przygotowana przez AI"
    >
      {/* Etykieta zawsze w brzmieniu z docs/teksty-zastrzezen.md – stała w aplikacji, niezależna od serwera. */}
      <AppText variant="label" color={colors.aiText}>
        {AI_EXPLANATION_LABEL}
      </AppText>
      {data.example ? (
        <View style={[styles.badge, { borderColor: colors.aiBorder }]}>
          <AppText variant="label" color={colors.aiText}>
            Przykład w danych demonstracyjnych – nie wygenerowano go na serwerze.
          </AppText>
        </View>
      ) : null}
      <AppText variant="bodyStrong">
        {data.citation} – {data.code_name || codeName}
      </AppText>
      {isap ? <ExternalLink url={isap} label={ISAP_LINK_LABEL} /> : null}

      <AppText variant="body">{data.summary}</AppText>

      {data.key_points.length > 0 ? (
        <View style={styles.list}>
          <AppText variant="bodyStrong">Najważniejsze</AppText>
          {data.key_points.map((p) => (
            <Bullet key={p} text={p} />
          ))}
        </View>
      ) : null}

      {data.terms.length > 0 ? (
        <View style={styles.list}>
          <AppText variant="bodyStrong">Pojęcia</AppText>
          {data.terms.map((t) => (
            <AppText key={t.term} variant="body">
              <AppText variant="bodyStrong">{t.term}</AppText> – {t.meaning}
            </AppText>
          ))}
        </View>
      ) : null}

      {data.references.length > 0 ? (
        <AppText variant="caption" color={colors.aiText}>
          Przepis odsyła do: {data.references.join('; ')}
        </AppText>
      ) : null}

      <AppText variant="caption" color={colors.aiText}>
        Na podstawie tekstu jednolitego {eliDisplay(data.source.tj_eli)}
        {data.source.valid_from ? ` (obwieszczenie z ${formatDatePl(data.source.valid_from)} r.)` : ''}. Wygenerowano:{' '}
        {formatDateTimePl(data.generated_at)}
        {data.model ? ` · model: ${data.model}` : ''}
      </AppText>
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
  panel: { gap: spacing.md },
  targets: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loading: { gap: spacing.sm },
  error: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  badge: { borderWidth: 1, borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 2, alignSelf: 'flex-start' },
  list: { gap: spacing.xs, marginTop: spacing.xs },
  bullet: { flexDirection: 'row', gap: spacing.sm },
  bulletText: { flex: 1 },
});
