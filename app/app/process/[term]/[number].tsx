// Szczegóły projektu ustawy: /process/10/258

import { Stack, useLocalSearchParams } from 'expo-router';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { useRepository } from '@/src/data/DataProvider';
import { useAsync } from '@/src/data/hooks';
import { formatDatePl, warsawToday } from '@/src/lib/dates';
import { actPath, eliDisplay, sejmProcessPageUrl } from '@/src/lib/eli';
import { processDescriptionText } from '@/src/lib/legislative';
import { Card } from '@/src/ui/Card';
import { EntryLine } from '@/src/ui/Countdown';
import { ExternalLink } from '@/src/ui/ExternalLink';
import { Field, Section } from '@/src/ui/Section';
import { Sources } from '@/src/ui/Sources';
import { StageTimeline } from '@/src/ui/StageTimeline';
import { EmptyView, ErrorView, LoadingView } from '@/src/ui/States';
import { ProcessStatusBadge, StepBar } from '@/src/ui/StepBar';
import { AppText } from '@/src/ui/Text';
import { spacing, useTheme } from '@/src/ui/theme';
import { WatchButton } from '@/src/ui/WatchButton';

const URGENCY_LABELS: Record<string, string> = {
  URGENT: 'pilny',
  PRIORITY: 'priorytetowy',
};

export default function ProcessScreen() {
  const params = useLocalSearchParams<{ term: string; number: string }>();
  const term = Number(params.term);
  const number = typeof params.number === 'string' ? params.number : '';
  const valid = Number.isInteger(term) && term > 0 && number !== '';
  const repo = useRepository();
  const { colors } = useTheme();

  const state = useAsync(async () => {
    if (!valid) return null;
    const [process, stages] = await Promise.all([repo.getProcess(term, number), repo.listProcessStages(term, number)]);
    const act = process?.eli ? await repo.getAct(process.eli) : null;
    return { process, stages, act };
  }, [repo, term, number, valid]);

  if (!valid) return <EmptyView title="Nieprawidłowy adres projektu" />;
  if (state.loading) return <LoadingView />;
  if (state.error) return <ErrorView error={state.error} onRetry={state.refresh} />;
  const data = state.data;
  if (!data?.process) {
    return <EmptyView title={`Nie mamy projektu z druku nr ${number}`} text="Mógł jeszcze nie zostać pobrany." />;
  }

  const { process, stages, act } = data;
  const today = warsawToday();
  const sejmPage = sejmProcessPageUrl(process.term, process.number);
  const description = processDescriptionText(process.description);

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={state.refreshing} onRefresh={state.refresh} />}
    >
      <Stack.Screen options={{ title: `Druk nr ${process.number}` }} />

      <View style={styles.header}>
        <AppText variant="label" muted>
          {[process.document_type, `druk nr ${process.number}`, `kadencja ${process.term}`].filter(Boolean).join(' · ')}
        </AppText>
        <AppText variant="title">{process.title}</AppText>
        <ProcessStatusBadge process={process} />
        <WatchButton kind="process" term={process.term} number={process.number} />
      </View>

      <Section title="Opis projektu (Sejm)">
        {description ? (
          <AppText variant="body" selectable>
            {description}
          </AppText>
        ) : (
          <AppText variant="body" muted>
            Sejm nie podał opisu tego projektu.
          </AppText>
        )}
        <AppText variant="caption" muted>
          Opis pochodzi z danych Sejmu. Pełny tekst projektu i uzasadnienie są w drukach sejmowych.
        </AppText>
        <ExternalLink url={sejmPage} label="Projekt i druki na stronie Sejmu" />
      </Section>

      <Section title="Postęp prac">
        <StepBar process={process} />
        {process.closed_outcome ? (
          <AppText variant="body">Wynik w Sejmie: {process.closed_outcome}</AppText>
        ) : null}
      </Section>

      {process.eli ? (
        <Section title="Opublikowana ustawa" subtitle="Akt w Dzienniku Ustaw, który powstał z tego projektu.">
          <Card href={actPath(process.eli)} accessibilityLabel={`Akt ${eliDisplay(process.eli)}`}>
            <AppText variant="label" muted>
              {act?.display_address ?? eliDisplay(process.eli)}
            </AppText>
            <AppText variant="bodyStrong">{act?.title ?? 'Szczegóły aktu'}</AppText>
            {act ? (
              <EntryLine date={act.entry_into_force} today={today} emptyText="Brak daty wejścia w życie" />
            ) : null}
          </Card>
        </Section>
      ) : null}

      <Section title="Dane projektu">
        <Field label="Wpłynął do Sejmu" value={formatDatePl(process.process_start_date)} />
        <Field label="Zakończenie prac w Sejmie" value={formatDatePl(process.closure_date)} />
        <Field
          label="Tytuł uchwalonej ustawy"
          value={process.title_final && !process.title.endsWith(process.title_final) ? process.title_final : null}
        />
        <Field label="Tryb" value={process.urgency_status ? URGENCY_LABELS[process.urgency_status] : null} />
      </Section>

      <Section title="Etapy" subtitle="Przebieg prac według Sejmu.">
        <StageTimeline stages={stages} />
      </Section>

      <Sources
        links={[
          { label: 'Przebieg procesu na stronie Sejmu', url: sejmPage },
          { label: 'Dane w API Sejmu', url: process.source_url },
        ]}
        fetchedAt={process.fetched_at}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.xl * 2 },
  header: { gap: spacing.sm },
});
