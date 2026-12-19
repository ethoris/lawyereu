import { Link } from 'expo-router';
import { useMemo, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { useRepository } from '@/src/data/DataProvider';
import { useAsync, type AsyncState } from '@/src/data/hooks';
import type { Act, LawActListItem, Process } from '@/src/data/types';
import { useUserPrefs } from '@/src/data/UserPrefs';
import { addDays, formatDatePl, warsawToday } from '@/src/lib/dates';
import { actPath, eliDisplay, processPath } from '@/src/lib/eli';
import { lawActPath } from '@/src/lib/law';
import { codeByEli, codeScreenPath } from '@/src/lib/provisions';
import { MY_EU_LIMIT, MY_TOPICS_DAYS, MY_TOPICS_LIMIT, processKey, topicFeed, type FeedItem } from '@/src/lib/myRadar';
import {
  RADAR_CHANGED_BILLS_DAYS,
  RADAR_NEW_ACTS_DAYS,
  RADAR_UPCOMING_DAYS,
  sinceTimestamp,
  STAGED_LOOKBACK_DAYS,
  upcomingEntries,
  type UpcomingItem,
} from '@/src/lib/radar';
import { ActCard } from '@/src/ui/ActCard';
import { Card } from '@/src/ui/Card';
import { CountdownBadge } from '@/src/ui/Countdown';
import { LawCard } from '@/src/ui/LawCard';
import { ProcessCard } from '@/src/ui/ProcessCard';
import { Section } from '@/src/ui/Section';
import { MockDataBanner } from '@/src/ui/States';
import { AppText } from '@/src/ui/Text';
import { MIN_TOUCH, radius, spacing, useTheme } from '@/src/ui/theme';

/** Ile pozycji pokazać w każdej sekcji skrótu; reszta w zakładkach. */
const SECTION_LIMIT = 8;

/** „Mój radar”: skrót – co wchodzi w życie w ciągu 30 dni, nowe akty, projekty ze zmianami. */
export default function RadarScreen() {
  const repo = useRepository();
  const { colors } = useTheme();
  const today = useMemo(() => warsawToday(), []);

  const upcoming = useAsync(async () => {
    const acts = await repo.listUpcomingActs({
      from: today,
      to: addDays(today, RADAR_UPCOMING_DAYS),
      stagedPublishedSince: addDays(today, -STAGED_LOOKBACK_DAYS),
    });
    return upcomingEntries(acts, today, RADAR_UPCOMING_DAYS);
  }, [repo, today]);

  const newActs = useAsync(
    () => repo.listActs({ publishedSince: addDays(today, -RADAR_NEW_ACTS_DAYS), limit: SECTION_LIMIT }),
    [repo, today],
  );

  const changedBills = useAsync(
    () => repo.listBills({ changedSince: sinceTimestamp(today, RADAR_CHANGED_BILLS_DAYS), limit: SECTION_LIMIT }),
    [repo, today],
  );

  const prefs = useUserPrefs();
  const topicsKey = [...prefs.topics].sort().join(',');
  const watchedKey = [
    ...prefs.watched.acts.map((w) => w.eli),
    ...prefs.watched.processes.map((w) => processKey(w.term, w.number)),
  ].join(',');
  const topicNews = useAsync(async () => {
    if (prefs.topics.length === 0) return [];
    const [acts, bills] = await Promise.all([
      repo.listActs({ anyTopics: prefs.topics, publishedSince: addDays(today, -MY_TOPICS_DAYS), limit: MY_TOPICS_LIMIT * 2 }),
      repo.listBills({
        anyTopics: prefs.topics,
        changedSince: sinceTimestamp(today, MY_TOPICS_DAYS),
        limit: MY_TOPICS_LIMIT * 2,
      }),
    ]);
    return topicFeed(acts, bills, {
      topics: prefs.topics,
      watchedElis: prefs.watched.acts.map((w) => w.eli),
      watchedProcesses: prefs.watched.processes.map((w) => processKey(w.term, w.number)),
      limit: MY_TOPICS_LIMIT,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, today, topicsKey, watchedKey]);

  const euNews = useAsync(
    () =>
      prefs.topics.length === 0
        ? Promise.resolve([])
        : repo.listNewEuActs({ topics: prefs.topics, since: addDays(today, -MY_TOPICS_DAYS), limit: MY_EU_LIMIT }),
    [repo, today, topicsKey],
  );

  const refreshing = upcoming.refreshing || newActs.refreshing || changedBills.refreshing || topicNews.refreshing || euNews.refreshing;
  const refreshAll = () => {
    upcoming.refresh();
    newActs.refresh();
    changedBills.refresh();
    topicNews.refresh();
    euNews.refresh();
    prefs.reload();
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} />}
    >
      <MockDataBanner />
      <AppText variant="caption" muted>
        Dziś jest {formatDatePl(today)}.
      </AppText>

      <MyTopicsSection news={topicNews} euNews={euNews} today={today} />

      <Section
        title={`Wchodzą w życie w ciągu ${RADAR_UPCOMING_DAYS} dni`}
        subtitle="Także przepisy wchodzące w życie etapami."
      >
        <SectionBody state={upcoming} empty="W najbliższych 30 dniach nic nie wchodzi w życie.">
          {(items) => (
            <>
              {items.slice(0, SECTION_LIMIT).map((item) => (
                <UpcomingRow key={`${item.act.eli}:${item.event.date}:${item.event.provisions ?? ''}`} item={item} today={today} />
              ))}
              {items.length > SECTION_LIMIT ? (
                <AppText variant="caption" muted>
                  …i jeszcze {items.length - SECTION_LIMIT} pozycji. Pełna lista w zakładce Weszło.
                </AppText>
              ) : null}
            </>
          )}
        </SectionBody>
      </Section>

      <Section title="Nowe w Dzienniku Ustaw" subtitle={`Ogłoszone w ostatnich ${RADAR_NEW_ACTS_DAYS} dniach.`}>
        <SectionBody state={newActs} empty="W ostatnim tygodniu nie ogłoszono nowych aktów.">
          {(acts) => (
            <>
              {acts.map((act) => (
                <ActCard key={act.eli} act={act} today={today} />
              ))}
              <MoreLink href="/weszlo" label="Wszystkie akty – Weszło" />
            </>
          )}
        </SectionBody>
      </Section>

      <Section
        title="Projekty ustaw ze zmianami"
        subtitle={`Zmienione w Sejmie w ostatnich ${RADAR_CHANGED_BILLS_DAYS} dniach.`}
      >
        <SectionBody state={changedBills} empty="W ostatnim tygodniu żaden projekt nie zmienił etapu.">
          {(bills) => (
            <>
              {bills.map((p) => (
                <ProcessCard key={`${p.term}/${p.number}`} process={p} />
              ))}
              <MoreLink href="/w-drodze" label="Wszystkie projekty – W drodze" />
            </>
          )}
        </SectionBody>
      </Section>
    </ScrollView>
  );
}

function SectionBody<T>({
  state,
  empty,
  children,
}: {
  state: AsyncState<T[]>;
  empty: string;
  children: (items: T[]) => ReactNode;
}) {
  const { colors } = useTheme();
  if (state.loading) return <ActivityIndicator color={colors.primary} />;
  if (state.error) {
    return (
      <View style={styles.inlineError}>
        <AppText variant="caption" color={colors.danger}>
          Nie udało się pobrać: {state.error.message}
        </AppText>
        <Pressable onPress={state.refresh} accessibilityRole="button" style={styles.retry}>
          <AppText variant="bodyStrong" color={colors.primary}>
            Spróbuj ponownie
          </AppText>
        </Pressable>
      </View>
    );
  }
  const items = state.data ?? [];
  if (items.length === 0) {
    return (
      <AppText variant="body" muted>
        {empty}
      </AppText>
    );
  }
  return <View style={styles.items}>{children(items)}</View>;
}

function UpcomingRow({ item, today }: { item: UpcomingItem<Act>; today: string }) {
  const { act, event } = item;
  return (
    <Card href={actPath(act.eli)} accessibilityLabel={`${formatDatePl(event.date)}: ${act.title}`}>
      <View style={styles.upcomingHead}>
        <CountdownBadge date={event.date} today={today} />
        <AppText variant="caption" muted>
          {formatDatePl(event.date)} · {act.display_address ?? eliDisplay(act.eli)}
        </AppText>
      </View>
      <AppText variant="bodyStrong" numberOfLines={3}>
        {act.title}
      </AppText>
      {event.provisions ? (
        <AppText variant="caption" muted>
          Dotyczy: {event.provisions}
        </AppText>
      ) : null}
    </Card>
  );
}

function MoreLink({ href, label }: { href: '/weszlo' | '/w-drodze' | '/tematy'; label: string }) {
  const { colors } = useTheme();
  return (
    <Link href={href} asChild>
      <Pressable accessibilityRole="link" style={styles.more}>
        <AppText variant="bodyStrong" color={colors.primary}>
          {label} →
        </AppText>
      </Pressable>
    </Link>
  );
}

type TopicNews = AsyncState<FeedItem<Act, Process>[]>;

/** „Twoje tematy”: obserwowane akty i projekty + nowości z wybranych tematów (ostatnie 30 dni). */
function MyTopicsSection({
  news,
  euNews,
  today,
}: {
  news: TopicNews;
  euNews: AsyncState<LawActListItem[]>;
  today: string;
}) {
  const prefs = useUserPrefs();
  const repo = useRepository();
  const { colors } = useTheme();
  const topicList = useAsync(() => repo.listTopics(), [repo]);
  const { acts, processes } = prefs.watched;
  const hasWatched = acts.length > 0 || processes.length > 0;

  if (prefs.status === 'loading') {
    return (
      <Section title="Twoje tematy">
        <ActivityIndicator color={colors.primary} />
      </Section>
    );
  }

  if (prefs.topics.length === 0 && !hasWatched) {
    return (
      <View style={[styles.placeholder, { borderColor: colors.border }]}>
        <AppText variant="bodyStrong">Twoje tematy</AppText>
        <AppText variant="caption" muted>
          {prefs.status === 'unavailable'
            ? 'Wybór tematów wymaga połączenia z serwerem. Na razie widzisz wszystkie nowości.'
            : 'Wybierz tematy (np. praca, podatki, kierowcy) albo obserwuj konkretne akty i projekty, a radar pokaże tu to, co Cię dotyczy. Na razie widzisz wszystkie nowości.'}
        </AppText>
        <MoreLink href="/tematy" label="Wybierz tematy" />
      </View>
    );
  }

  const names = new Map((topicList.data ?? []).map((t) => [t.slug, t.name]));
  const chosen = prefs.topics.map((slug) => names.get(slug) ?? slug).join(', ');

  return (
    <Section
      title="Twoje tematy"
      subtitle={prefs.topics.length > 0 ? `Wybrane: ${chosen}.` : 'Nie wybrano tematów – tylko obserwowane.'}
    >
      {hasWatched ? (
        <View style={styles.items}>
          <AppText variant="label" muted>
            Obserwowane
          </AppText>
          {processes.slice(0, SECTION_LIMIT).map((w) =>
            w.process ? (
              <ProcessCard key={`p:${w.term}/${w.number}`} process={w.process} />
            ) : (
              <Card key={`p:${w.term}/${w.number}`} href={processPath(w.term, w.number)}>
                <AppText variant="bodyStrong">Projekt ustawy – druk nr {w.number}</AppText>
              </Card>
            ),
          )}
          {acts.slice(0, SECTION_LIMIT).map((w) =>
            w.act ? (
              <ActCard key={`a:${w.eli}`} act={w.act} today={today} />
            ) : (
              <Card
                key={`a:${w.eli}`}
                href={codeByEli(w.eli) ? codeScreenPath(codeByEli(w.eli)!.slug) : w.law ? lawActPath(w.eli) : actPath(w.eli)}
              >
                {w.law ? (
                  <AppText variant="label" muted>
                    {[w.law.type, w.law.display_address ?? eliDisplay(w.eli)].filter(Boolean).join(' · ')}
                  </AppText>
                ) : null}
                <AppText variant="bodyStrong">{codeByEli(w.eli)?.name ?? w.law?.subject ?? eliDisplay(w.eli)}</AppText>
              </Card>
            ),
          )}
        </View>
      ) : null}

      {prefs.topics.length > 0 ? (
        <View style={styles.items}>
          <AppText variant="label" muted>
            {`Nowe w Twoich tematach – ostatnie ${MY_TOPICS_DAYS} dni`}
          </AppText>
          <SectionBody state={news} empty={`W ostatnich ${MY_TOPICS_DAYS} dniach nic nowego w wybranych tematach.`}>
            {(items) => (
              <>
                {items.map((f) =>
                  f.kind === 'act' ? (
                    <ActCard key={f.key} act={f.item} today={today} />
                  ) : (
                    <ProcessCard key={f.key} process={f.item} />
                  ),
                )}
              </>
            )}
          </SectionBody>
        </View>
      ) : null}
      {prefs.topics.length > 0 ? (
        <View style={styles.items}>
          <AppText variant="label" muted>
            {`Nowe akty UE w Twoich tematach – ostatnie ${MY_TOPICS_DAYS} dni`}
          </AppText>
          <SectionBody state={euNews} empty={`W ostatnich ${MY_TOPICS_DAYS} dniach brak nowych aktów UE w wybranych tematach.`}>
            {(items) => items.map((a) => <LawCard key={a.eli} item={a} />)}
          </SectionBody>
        </View>
      ) : null}
      <MoreLink href="/tematy" label="Zmień tematy i obserwowane" />
    </Section>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.xl * 2 },
  items: { gap: spacing.md },
  upcomingHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
  more: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  inlineError: { gap: spacing.xs },
  retry: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  placeholder: { borderWidth: 1, borderStyle: 'dashed', borderRadius: radius.lg, padding: spacing.lg, gap: spacing.xs },
});
