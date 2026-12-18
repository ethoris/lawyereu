// „Kodeksy”: lista kodeksów z informacją o tekście jednolitym, z którego pochodzi tekst, i datą pobrania.

import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { useDataSource, useRepository } from '@/src/data/DataProvider';
import { useAsync } from '@/src/data/hooks';
import { fixtures } from '@/src/data/mock/fixtures';
import type { CodeSummary } from '@/src/data/types';
import { articlesLabel, consolidatedTextLabel } from '@/src/lib/codeText';
import { formatDatePl, formatDateTimePl } from '@/src/lib/dates';
import { eliDisplay } from '@/src/lib/eli';
import { codeScreenPath } from '@/src/lib/provisions';
import { Card } from '@/src/ui/Card';
import { EmptyView, ErrorView, LoadingView, MockDataBanner } from '@/src/ui/States';
import { AppText } from '@/src/ui/Text';
import { spacing, useTheme } from '@/src/ui/theme';

export default function KodeksyScreen() {
  const repo = useRepository();
  const { config } = useDataSource();
  const { colors } = useTheme();
  const state = useAsync(() => repo.listCodes(), [repo]);

  if (state.loading) return <LoadingView />;
  if (state.error) return <ErrorView error={state.error} onRetry={state.refresh} />;
  const codes = state.data ?? [];

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={state.refreshing} onRefresh={state.refresh} />}
    >
      <MockDataBanner />
      <AppText variant="caption" muted>
        Teksty kodeksów z najnowszych tekstów jednolitych ogłoszonych w Dzienniku Ustaw (ISAP). Przy każdym artykule:
        wolna interpretacja (AI), orzecznictwo i oficjalne objaśnienia.
      </AppText>
      {codes.length === 0 ? <EmptyView title="Brak kodeksów" text="Lista kodeksów jest jeszcze pusta." /> : null}
      {codes.map((code) => (
        <CodeCard
          key={code.code_eli}
          code={code}
          mockWithoutText={config.kind === 'mock' && !fixtures.codeTexts[code.code_eli]}
        />
      ))}
    </ScrollView>
  );
}

function CodeCard({ code, mockWithoutText }: { code: CodeSummary; mockWithoutText: boolean }) {
  const { colors } = useTheme();
  const tj = code.tj_eli
    ? consolidatedTextLabel(eliDisplay(code.tj_eli), code.valid_from ? formatDatePl(code.valid_from) : null)
    : null;
  return (
    <Card
      href={codeScreenPath(code.slug)}
      accessibilityLabel={`${code.name}${tj ? `, tekst jednolity ${tj}` : ''}`}
    >
      <View style={styles.titleRow}>
        <AppText variant="heading" style={styles.title}>
          {code.name}
        </AppText>
        <AppText variant="label" color={colors.textMuted}>
          {code.short_name}
        </AppText>
      </View>
      {tj ? (
        <AppText variant="caption" muted>
          Tekst jednolity: {tj}
          {code.article_count ? ` · ${articlesLabel(code.article_count)}` : ''}
        </AppText>
      ) : (
        <AppText variant="caption" muted>
          Tekst kodeksu nie został jeszcze pobrany.
        </AppText>
      )}
      {code.fetched_at ? (
        <AppText variant="caption" muted>
          Pobrano: {formatDateTimePl(code.fetched_at)}
        </AppText>
      ) : null}
      {mockWithoutText ? (
        <AppText variant="caption" color={colors.warning}>
          W danych przykładowych bez tekstu (jest tylko fragment Kodeksu pracy).
        </AppText>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xl * 2 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  title: { flex: 1 },
});
