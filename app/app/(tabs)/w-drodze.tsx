import { useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { useRepository } from '@/src/data/DataProvider';
import { usePagedList } from '@/src/data/hooks';
import { DEFAULT_PAGE_SIZE } from '@/src/data/repository';
import { ProcessCard } from '@/src/ui/ProcessCard';
import { EmptyView, ErrorView, LoadingView } from '@/src/ui/States';
import { AppText } from '@/src/ui/Text';
import { TopicChips } from '@/src/ui/TopicChips';
import { spacing, useTheme } from '@/src/ui/theme';

/** „W drodze”: projekty ustaw w Sejmie z paskiem etapów. */
export default function WDrodzeScreen() {
  const repo = useRepository();
  const { colors } = useTheme();
  const [topic, setTopic] = useState<string | null>(null);
  const list = usePagedList((page) => repo.listBills({ ...page, topic }), [repo, topic], DEFAULT_PAGE_SIZE);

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
          keyExtractor={(p) => `${p.term}/${p.number}`}
          renderItem={({ item }) => <ProcessCard process={item} />}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListHeaderComponent={
            <AppText variant="caption" muted style={styles.intro}>
              Projekty ustaw w Sejmie, od ostatnio zmienionych. Pasek: wpłynięcie → I, II, III czytanie → Senat →
              Prezydent → publikacja w Dzienniku Ustaw.
            </AppText>
          }
          ListEmptyComponent={
            <EmptyView
              title="Brak projektów"
              text={topic ? 'W tym temacie nie ma projektów ustaw.' : 'Nie pobrano jeszcze żadnych projektów.'}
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
