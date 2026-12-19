// Historia powiadomień (notification_log, tylko odczyt). Tytuły aktów i projektów dociągamy z tabel publicznych.

import type { Href } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { useRepository, useSession } from '@/src/data/DataProvider';
import { useAsync, usePagedList } from '@/src/data/hooks';
import type { NotificationLogEntry } from '@/src/data/types';
import { formatDateTimePl } from '@/src/lib/dates';
import { eliDisplay, isEuEli } from '@/src/lib/eli';
import {
  collectTargets,
  describeEvent,
  eventPath,
  parseEventKey,
  reasonLabel,
  statusLabel,
  type ParsedEventKey,
} from '@/src/lib/notificationLog';
import { Card } from '@/src/ui/Card';
import { EmptyView, ErrorView, LoadingView, MockDataBanner } from '@/src/ui/States';
import { AppText } from '@/src/ui/Text';
import { spacing, useTheme } from '@/src/ui/theme';

const PAGE = 30;

interface Row {
  entry: NotificationLogEntry;
  parsed: ParsedEventKey | null;
}

export default function NotificationHistoryScreen() {
  const repo = useRepository();
  const { auth, userId } = useSession();
  const { colors } = useTheme();

  const list = usePagedList((p) => repo.listNotificationLog(p), [repo, userId], PAGE);
  const rows: Row[] = useMemo(
    () => list.items.map((entry) => ({ entry, parsed: parseEventKey(entry.event_key) })),
    [list.items],
  );

  const targetsKey = rows.map((r) => r.entry.event_key).join('|');
  const titles = useAsync(async () => {
    const { elis, processes } = collectTargets(rows.map((r) => r.parsed));
    const [acts, law, procs, topics] = await Promise.all([
      repo.getActsByElis(elis.filter((e) => !isEuEli(e))),
      // akty UE są tylko w katalogu „Prawo”
      repo.getLawTitles(elis.filter(isEuEli)),
      repo.getProcessesByKeys(processes),
      repo.listTopics(),
    ]);
    return {
      acts: new Map([...acts, ...law].map((a) => [a.eli, a.title])),
      processes: new Map(procs.map((p) => [`${p.term}/${p.number}`, p.title])),
      topics: new Map(topics.map((t) => [t.slug, t.name])),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, targetsKey]);

  if (auth === 'anonymous-unavailable') {
    return <EmptyView title="Historia niedostępna" text="Nie udało się połączyć z serwerem. Spróbuj ponownie później." />;
  }
  if (list.loading || auth === 'pending') return <LoadingView />;
  if (list.error && rows.length === 0) return <ErrorView error={list.error} onRetry={list.refresh} />;

  return (
    <FlatList
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      data={rows}
      keyExtractor={(r) => String(r.entry.id)}
      ListHeaderComponent={
        <View style={styles.header}>
          <MockDataBanner />
          <AppText variant="caption" muted>
            Powiadomienia wysłane na to konto – z Twoich tematów i obserwowanych pozycji.
          </AppText>
        </View>
      }
      ListEmptyComponent={
        <EmptyView
          title="Nie ma jeszcze powiadomień"
          text="Pojawią się tu, gdy w Twoich tematach lub obserwowanych aktach i projektach coś się zmieni."
        />
      }
      renderItem={({ item }) => <HistoryRow row={item} titles={titles.data} />}
      ItemSeparatorComponent={() => <View style={{ height: spacing.md }} />}
      onEndReached={list.loadMore}
      onEndReachedThreshold={0.4}
      ListFooterComponent={list.loadingMore ? <ActivityIndicator color={colors.primary} /> : undefined}
      refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={list.refresh} />}
    />
  );
}

function HistoryRow({
  row,
  titles,
}: {
  row: Row;
  titles: { acts: Map<string, string>; processes: Map<string, string>; topics: Map<string, string> } | undefined;
}) {
  const { entry, parsed } = row;
  const target = parsed?.target ?? null;
  const subject =
    target?.type === 'act'
      ? (titles?.acts.get(target.eli) ?? eliDisplay(target.eli))
      : target?.type === 'process'
        ? (titles?.processes.get(`${target.term}/${target.number}`) ?? `Druk nr ${target.number}`)
        : null;
  const reason = reasonLabel(entry.reason, entry.topic_slug ? titles?.topics.get(entry.topic_slug) : null);
  const heading = describeEvent(parsed);
  const body = (
    <>
      <AppText variant="label" muted>
        {formatDateTimePl(entry.created_at)} · {reason}
      </AppText>
      <AppText variant="bodyStrong">{heading}</AppText>
      {subject ? (
        <AppText variant="body" numberOfLines={3}>
          {subject}
        </AppText>
      ) : null}
      <AppText variant="caption" muted>
        {statusLabel(entry.status)}
      </AppText>
    </>
  );
  return target ? (
    <Card href={eventPath(target) as Href} accessibilityLabel={`${heading}: ${subject ?? ''}`}>
      {body}
    </Card>
  ) : (
    <Card>{body}</Card>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 2, flexGrow: 1 },
  header: { gap: spacing.sm, marginBottom: spacing.md },
});
