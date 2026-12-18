import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { useRepository } from '@/src/data/DataProvider';
import { usePagedList } from '@/src/data/hooks';
import { DEFAULT_PAGE_SIZE } from '@/src/data/repository';
import { warsawToday } from '@/src/lib/dates';
import { ActCard } from '@/src/ui/ActCard';
import { EmptyView, ErrorView, LoadingView } from '@/src/ui/States';
import { AppText } from '@/src/ui/Text';
import { TopicChips } from '@/src/ui/TopicChips';
import { spacing, useTheme } from '@/src/ui/theme';

/** „Weszło”: nowe akty z Dziennika Ustaw, z datą wejścia w życie i licznikiem. */
export default function WeszloScreen() {
  const repo = useRepository();
  const { colors } = useTheme();
  const [topic, setTopic] = useState<string | null>(null);
  const today = useMemo(() => warsawToday(), []);
  const list = usePagedList((page) => repo.listActs({ ...page, topic }), [repo, topic], DEFAULT_PAGE_SIZE);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <TopicChips value={topic} onChange={setTopic} />
      {list.loading ? (
        <LoadingView />
      ) : list.error && list.items.length === 0 ? (
        <ErrorView error={list.error} onRetry={list.refresh} />
      ) : (
        <FlatList
          data={list.items}
          keyExtractor={(a) => a.eli}
          renderItem={({ item }) => <ActCard act={item} today={today} />}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListHeaderComponent={
            <AppText variant="caption" muted style={styles.intro}>
              Akty z Dziennika Ustaw od najnowszych (bez obwieszczeń o tekstach jednolitych).
            </AppText>
          }
          ListEmptyComponent={
            <EmptyView
              title="Brak aktów"
              text={topic ? 'W tym temacie nie ma jeszcze nowych aktów.' : 'Nie pobrano jeszcze żadnych aktów.'}
            />
          }
          ListFooterComponent={list.loadingMore ? <ActivityIndicator color={colors.primary} /> : undefined}
          onEndReached={list.loadMore}
          onEndReachedThreshold={0.5}
          refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={list.refresh} />}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
  intro: { marginBottom: spacing.md },
  separator: { height: spacing.md },
});
