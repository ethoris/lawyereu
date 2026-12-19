// Szczegóły aktu: /act/DU/2026/1245 (ELI ma ukośniki – trasa catch-all).

import { Redirect, Stack, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { useRepository } from '@/src/data/DataProvider';
import { useAsync } from '@/src/data/hooks';
import type { Act, ActReference } from '@/src/data/types';
import { entryCountdown } from '@/src/lib/countdown';
import { formatDatePl, warsawToday } from '@/src/lib/dates';
import { eliDisplay, eliFromRouteParam, isapUrlFromEli, parseEli, processPath } from '@/src/lib/eli';
import { amendedArticlesSummary } from '@/src/lib/amendments';
import { entryEvents } from '@/src/lib/entries';
import { lawActPath } from '@/src/lib/law';
import { codeByEli, codeScreenPath } from '@/src/lib/provisions';
import { ActTextSection } from '@/src/ui/ActTextView';
import { Card } from '@/src/ui/Card';
import { EntryLine } from '@/src/ui/Countdown';
import { ExternalLink } from '@/src/ui/ExternalLink';
import { Field, Section } from '@/src/ui/Section';
import { Sources } from '@/src/ui/Sources';
import { EmptyView, ErrorView, LoadingView } from '@/src/ui/States';
import { ProcessStatusBadge } from '@/src/ui/StepBar';
import { AppText } from '@/src/ui/Text';
import { radius, spacing, useTheme } from '@/src/ui/theme';
import { WatchButton } from '@/src/ui/WatchButton';

/** Kolejność i limit typów powiązań pokazywanych w szczegółach. */
const REFERENCE_ORDER = ['Akty zmienione', 'Akty uchylone', 'Akty uznane za uchylone', 'Podstawa prawna', 'Akty wykonawcze'];
const REFERENCES_PER_TYPE = 6;

export default function ActScreen() {
  const params = useLocalSearchParams<{ eli: string[] }>();
  const eli = eliFromRouteParam(params.eli);
  const repo = useRepository();
  const { colors } = useTheme();
  const today = useMemo(() => warsawToday(), []);

  const state = useAsync(async () => {
    if (!eli) return null;
    const [act, references, processes, law] = await Promise.all([
      repo.getAct(eli),
      repo.listActReferences(eli),
      repo.listProcessesForAct(eli),
      // Czy akt jest w katalogu „Prawo” (aktualny tekst, orzecznictwo) – dodatek, błąd nie psuje ekranu.
      repo.getLawAct(eli).catch(() => null),
    ]);
    // Akt spoza „Weszło”: tytuł i daty z listy zmian kodeksów (akt zmieniający kodeks), jeśli tam jest.
    const amendments = act ? [] : await repo.listAmendmentsByAct(eli).catch(() => []);
    return { act, references, processes, amendments, inLaw: law !== null };
  }, [repo, eli]);

  const title = eli ? eliDisplay(eli) : 'Akt prawny';

  if (!eli) {
    return <EmptyView title="Nieprawidłowy adres aktu" text="Oczekiwano adresu ELI, np. DU/2026/1245." />;
  }
  if (state.loading) return <LoadingView />;
  if (state.error) return <ErrorView error={state.error} onRetry={state.refresh} />;

  const data = state.data;
  if (!data?.act) {
    // Akt spoza listy „Weszło” (np. akt zmieniający kodeks z listy ISAP) – bez metadanych, ale tekst z RPC act_text
    // (szuka po ELI niezależnie od tabeli acts) i linki do ISAP / API ELI.
    const isap = isapUrlFromEli(eli);
    const parts = parseEli(eli);
    const amendments = data?.amendments ?? [];
    const info = amendments[0] ?? null;
    // Akt jest w „Prawie”, a tu nie mamy o nim nic więcej – od razu pełny ekran aktu.
    if (data?.inLaw && amendments.length === 0) return <Redirect href={lawActPath(eli)} />;
    return (
      <ScrollView
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={state.refreshing} onRefresh={state.refresh} />}
      >
        <Stack.Screen options={{ title }} />
        <View style={styles.header}>
          <AppText variant="label" muted>
            {eliDisplay(eli)}
          </AppText>
          {info ? (
            <>
              <AppText variant="title">{info.act_title}</AppText>
              <EntryLine date={info.entry_into_force} today={today} />
              <AppText variant="caption" muted>
                Data wejścia w życie całego aktu – część przepisów może wchodzić w życie w innym terminie (ISAP).
              </AppText>
            </>
          ) : (
            <>
              <AppText variant="title">Akt spoza listy „Weszło”</AppText>
              <AppText variant="body" muted>
                Nie mamy danych tego aktu w aplikacji (tytułu, dat, statusu) – lista „Weszło” obejmuje akty pobierane
                codziennie z Dziennika Ustaw. Datę wejścia w życie i pełne dane sprawdź w ISAP.
              </AppText>
            </>
          )}
          {isap ? <ExternalLink url={isap} label="Karta aktu w ISAP" /> : null}
          {data?.inLaw ? <LawLink eli={eli} /> : null}
        </View>
        {amendments.length > 0 ? (
          <Section title="Zmienia kodeksy" subtitle="Zmiany jeszcze nieujęte w tekście jednolitym kodeksu.">
            {amendments.map((a) => {
              const code = codeByEli(a.code_eli);
              const summary = amendedArticlesSummary(a.articles);
              return (
                <Card
                  key={a.code_eli}
                  href={code ? codeScreenPath(code.slug) : undefined}
                  accessibilityLabel={`${code?.name ?? a.code_eli}: ${summary || 'zmiany'}`}
                >
                  <AppText variant="bodyStrong">{code?.name ?? eliDisplay(a.code_eli)}</AppText>
                  <AppText variant="body">{summary || 'Nie rozpoznano zmienianych artykułów – sprawdź tekst aktu.'}</AppText>
                </Card>
              );
            })}
          </Section>
        ) : null}
        <ActTextSection act={{ eli, isap_url: null }} outsideList />
        <Sources
          links={[
            { label: 'Karta aktu w ISAP', url: isap },
            {
              label: 'Dane w API ELI (Sejm)',
              url: parts ? `https://api.sejm.gov.pl/eli/acts/${parts.publisher}/${parts.year}/${parts.position}` : null,
            },
          ]}
          fetchedAt={info?.fetched_at ?? null}
          note={`Adres ELI: ${eli}`}
        />
      </ScrollView>
    );
  }

  const { act, references, processes, inLaw } = data;
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={state.refreshing} onRefresh={state.refresh} />}
    >
      <Stack.Screen options={{ title }} />

      <View style={styles.header}>
        <AppText variant="label" muted>
          {[act.type, act.display_address ?? eliDisplay(act.eli)].filter(Boolean).join(' · ')}
        </AppText>
        <AppText variant="title">{act.title}</AppText>
        {act.status ? <StatusChip text={act.status} /> : null}
        <WatchButton kind="act" eli={act.eli} />
        {inLaw ? <LawLink eli={act.eli} /> : null}
      </View>

      <EntrySection act={act} today={today} />

      <ActTextSection act={act} />

      {processes.length > 0 ? (
        <Section title="Projekt ustawy" subtitle="Proces legislacyjny, z którego powstał ten akt.">
          {processes.map((p) => (
            <Card key={`${p.term}/${p.number}`} href={processPath(p.term, p.number)} accessibilityLabel={`Projekt: ${p.title}`}>
              <AppText variant="label" muted>
                Druk nr {p.number} · kadencja {p.term}
              </AppText>
              <AppText variant="bodyStrong">{p.title}</AppText>
              <ProcessStatusBadge process={p} />
            </Card>
          ))}
        </Section>
      ) : null}

      <ReferencesSection references={references} />

      <Section title="Dane aktu">
        <Field label="Data aktu" value={formatDatePl(act.announcement_date)} />
        <Field label="Ogłoszono w Dzienniku Ustaw" value={formatDatePl(act.promulgation_date)} />
        <Field label="Uchylony z dniem" value={formatDatePl(act.repeal_date)} />
        <Field label="Słowa kluczowe ISAP" value={act.keywords.join(', ')} />
      </Section>

      <Sources
        links={[
          { label: 'Karta aktu w ISAP', url: act.isap_url },
          { label: 'Dane w API ELI (Sejm)', url: act.source_url },
        ]}
        fetchedAt={act.fetched_at}
        note={`Adres ELI: ${act.eli}`}
      />
    </ScrollView>
  );
}

function EntrySection({ act, today }: { act: Act; today: string }) {
  const events = entryEvents(act);
  const main = entryCountdown(act.entry_into_force, today);
  return (
    <Section title="Od kiedy obowiązuje">
      {act.entry_into_force ? (
        <AppText variant="bodyStrong" accessibilityRole="text">
          {main.sentence}
        </AppText>
      ) : (
        <AppText variant="body" muted>
          {act.type === 'Obwieszczenie'
            ? 'Obwieszczenie nie ma daty wejścia w życie – porządkuje treść istniejącego aktu.'
            : 'Brak daty wejścia w życie w ISAP.'}
        </AppText>
      )}
      {events.length > 1 ? (
        <View style={styles.events}>
          <AppText variant="label" muted>
            Wejście w życie etapami
          </AppText>
          {events.map((e) => (
            <EntryLine
              key={`${e.date}:${e.provisions ?? ''}`}
              date={e.date}
              today={today}
              provisions={e.provisions ?? 'pozostałe przepisy'}
            />
          ))}
        </View>
      ) : null}
      {act.entry_into_force_notes ? (
        <View style={styles.events}>
          <AppText variant="label" muted>
            Uwagi ISAP o wejściu w życie
          </AppText>
          <AppText variant="caption">{act.entry_into_force_notes}</AppText>
        </View>
      ) : null}
    </Section>
  );
}

function ReferencesSection({ references }: { references: ActReference[] }) {
  const groups = REFERENCE_ORDER.map((type) => ({
    type,
    items: references.filter((r) => r.ref_type === type),
  })).filter((g) => g.items.length > 0);
  if (groups.length === 0) return null;
  return (
    <Section title="Powiązane akty" subtitle="Według ISAP.">
      {groups.map((g) => (
        <View key={g.type} style={styles.refGroup}>
          <AppText variant="bodyStrong">{g.type}</AppText>
          {g.items.slice(0, REFERENCES_PER_TYPE).map((r) => {
            const label = `${eliDisplay(r.to_eli)}${r.art ? ` (${r.art})` : ''}`;
            const url = isapUrlFromEli(r.to_eli);
            return url ? (
              <ExternalLink key={`${r.to_eli}:${r.art ?? ''}`} url={url} label={label} />
            ) : (
              <AppText key={`${r.to_eli}:${r.art ?? ''}`} variant="body">
                {label}
              </AppText>
            );
          })}
          {g.items.length > REFERENCES_PER_TYPE ? (
            <AppText variant="caption" muted>
              …i {g.items.length - REFERENCES_PER_TYPE} więcej (pełna lista w ISAP)
            </AppText>
          ) : null}
        </View>
      ))}
    </Section>
  );
}

/** Akt jest w katalogu „Prawo”: tam aktualny tekst (także jednolity), orzecznictwo i orzeczenia TK. */
function LawLink({ eli }: { eli: string }) {
  return (
    <Card href={lawActPath(eli)} accessibilityLabel="Zobacz w Prawie: aktualny tekst i orzecznictwo">
      <AppText variant="bodyStrong">Zobacz w Prawie →</AppText>
      <AppText variant="caption" muted>
        Aktualny tekst, orzecznictwo sądów (SAOS) i orzeczenia Trybunału Konstytucyjnego.
      </AppText>
    </Card>
  );
}

function StatusChip({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.chip, { backgroundColor: colors.surfaceAlt }]}>
      <AppText variant="label">Status w ISAP: {text}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.xl * 2 },
  header: { gap: spacing.sm },
  events: { gap: spacing.sm },
  refGroup: { gap: 2 },
  chip: { alignSelf: 'flex-start', borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 3 },
});
