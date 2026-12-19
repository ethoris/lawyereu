// „Prawo”: wyszukiwarka obowiązującego prawa z Dziennika Ustaw (RPC search_law). Bez zapytania: Konstytucja,
// kodeksy (z liczbą nowelizacji po tekście jednolitym – RPC code_amendments, jedno zapytanie na kodeks) i najnowsze
// ustawy. Prawo UE (EUR-Lex) ma osobny filtr, a w wynikach wyszukiwania jest razem z polskim. Filtry: typ aktu, temat (te same co w „Tematach”), „Pokaż też akty zmieniające”. Wyniki stronicowane.

import { useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View } from 'react-native';

import { useDataSource, useRepository } from '@/src/data/DataProvider';
import { useAsync, useDebouncedValue, usePagedList } from '@/src/data/hooks';
import { fixtures } from '@/src/data/mock/fixtures';
import { DEFAULT_PAGE_SIZE } from '@/src/data/repository';
import { useTopicNames } from '@/src/data/topicNames';
import type { CodeListItem, LawActListItem } from '@/src/data/types';
import { amendmentsCountLabel } from '@/src/lib/amendments';
import { articlesLabel, consolidatedTextLabel } from '@/src/lib/codeText';
import { formatDatePl, formatDateTimePl } from '@/src/lib/dates';
import { eliDisplay } from '@/src/lib/eli';
import {
  CONSTITUTION_ELI,
  LAW_TYPE_FILTERS,
  lawActPath,
  lawKindsFor,
  lawListMeta,
  normalizeLawQuery,
  type LawTypeFilter,
} from '@/src/lib/law';
import { codeScreenPath } from '@/src/lib/provisions';
import { Card } from '@/src/ui/Card';
import { FilterChips, SearchField } from '@/src/ui/FilterChips';
import { LawCard } from '@/src/ui/LawCard';
import { EmptyView, ErrorView, LoadingView, MockDataBanner } from '@/src/ui/States';
import { SwitchRow } from '@/src/ui/SwitchRow';
import { AppText } from '@/src/ui/Text';
import { spacing, useTheme } from '@/src/ui/theme';

/** Akty pokazane wyżej (Konstytucja, kodeksy) nie powtarzają się na liście najnowszych ustaw. */
const notFeatured = (a: LawActListItem): boolean => a.eli !== CONSTITUTION_ELI && !a.code_slug;

const ANY_TOPIC = 'any';

export default function PrawoScreen() {
  const repo = useRepository();
  const { colors } = useTheme();
  const [input, setInput] = useState('');
  const [filterKey, setFilterKey] = useState<LawTypeFilter['key']>('all');
  const [withAmending, setWithAmending] = useState(false);
  const [topicKey, setTopicKey] = useState(ANY_TOPIC);
  const topicNames = useTopicNames();
  const topicOptions = useMemo(
    () => [{ key: ANY_TOPIC, label: 'Każdy temat' }, ...[...topicNames].map(([key, label]) => ({ key, label }))],
    [topicNames],
  );
  const topic = topicKey === ANY_TOPIC ? null : topicKey;
  const query = normalizeLawQuery(useDebouncedValue(input, 350));
  const filter = LAW_TYPE_FILTERS.find((f) => f.key === filterKey) ?? LAW_TYPE_FILTERS[0]!;
  /** Ekran startowy: bez zapytania i bez filtrów – Konstytucja, kodeksy, najnowsze ustawy. */
  const home = query === null && filter.key === 'all' && topic === null;

  const list = usePagedList(
    (page) =>
      repo.searchLaw({
        ...page,
        query,
        types: home ? ['Ustawa'] : filter.types,
        kinds: lawKindsFor(withAmending),
        topic,
      }),
    [repo, query, filter.key, withAmending, topic, home],
    DEFAULT_PAGE_SIZE,
    home ? notFeatured : undefined,
  );

  const typing = normalizeLawQuery(input) !== query;

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <View style={[styles.controls, { borderBottomColor: colors.border }]}>
        <SearchField
          value={input}
          onChangeText={setInput}
          placeholder="Szukaj, np. ruchu drogowym albo 561/2006"
          accessibilityLabel="Szukaj aktów prawnych po tytule albo numerze"
          style={styles.search}
        />
        <FilterChips
          options={LAW_TYPE_FILTERS}
          value={filter.key}
          onChange={setFilterKey}
          accessibilityLabel="Rodzaj aktu"
        />
        {topicOptions.length > 1 ? (
          <FilterChips options={topicOptions} value={topicKey} onChange={setTopicKey} accessibilityLabel="Temat" />
        ) : null}
      </View>

      {list.loading ? (
        <LoadingView label={query ? 'Szukanie…' : 'Wczytywanie…'} />
      ) : list.error && list.items.length === 0 ? (
        <ErrorView error={list.error} onRetry={list.refresh} />
      ) : (
        <FlatList
          data={list.items}
          keyExtractor={(a) => a.eli}
          renderItem={({ item }) => <LawCard item={item} />}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={Separator}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ListHeaderComponent={
            <View style={styles.header}>
              <MockDataBanner />
              <SwitchRow label="Pokaż też akty zmieniające" value={withAmending} onValueChange={setWithAmending} />
              {home ? <HomeSections /> : null}
              <AppText variant="heading" accessibilityLiveRegion="polite">
                {home
                  ? 'Najnowsze ustawy'
                  : query
                    ? `Wyniki${typing ? '…' : ''}`
                    : `${[topic ? topicNames.get(topic) : null, filter.key === 'all' && topic ? null : filter.label]
                        .filter(Boolean)
                        .join(' · ')} – ${filter.key === 'ue' ? 'podstawowe najpierw' : 'ustawy najpierw'}, od najnowszych`}
              </AppText>
            </View>
          }
          ListEmptyComponent={
            <EmptyView
              title={query ? 'Nic nie znaleziono' : 'Brak aktów'}
              text={
                query
                  ? `Żaden ${withAmending ? '' : 'podstawowy '}akt nie ma w tytule wszystkich słów „${query}”.${
                      withAmending ? '' : ' Spróbuj włączyć „Pokaż też akty zmieniające”.'
                    }`
                  : 'W katalogu nie ma aktów pasujących do wybranych filtrów.'
              }
            />
          }
          ListFooterComponent={list.loadingMore ? <ActivityIndicator color={colors.primary} style={styles.more} /> : undefined}
          onEndReached={list.loadMore}
          onEndReachedThreshold={0.5}
          refreshControl={<RefreshControl refreshing={list.refreshing} onRefresh={list.refresh} />}
        />
      )}
    </View>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

/** Konstytucja i kodeksy (z liczbą nowelizacji po tekście jednolitym). */
function HomeSections() {
  const repo = useRepository();
  const { config } = useDataSource();
  const constitution = useAsync(() => repo.getLawAct(CONSTITUTION_ELI), [repo]);
  const codes = useAsync(async () => {
    const list = await repo.listCodes();
    // Liczba zmian to dodatek: błąd przy jednym kodeksie → bez licznika (null), lista działa dalej.
    const counts = await Promise.all(
      list.map((c) =>
        c.tj_eli
          ? repo.listCodeAmendments(c.code_eli).then(
              (a) => a.length,
              () => null,
            )
          : Promise.resolve(null),
      ),
    );
    return list.map((code, i) => ({ code, amendments: counts[i] ?? null }));
  }, [repo]);

  const konst = constitution.data;
  return (
    <View style={styles.sections}>
      {konst ? (
        <Card href={lawActPath(konst.eli)} accessibilityLabel={`${konst.subject}. ${lawListMeta(konst)}`}>
          <AppText variant="label" muted>
            Ustawa zasadnicza
          </AppText>
          <AppText variant="title">{konst.subject}</AppText>
          <AppText variant="caption" muted>
            {lawListMeta(konst)}
          </AppText>
        </Card>
      ) : null}

      <View style={styles.section}>
        <AppText variant="heading">Kodeksy</AppText>
        <AppText variant="caption" muted>
          Teksty z najnowszych tekstów jednolitych (ISAP). Przy artykułach: orzecznictwo sądów i oficjalne objaśnienia
          urzędów.
        </AppText>
        {codes.loading ? <ActivityIndicator /> : null}
        {codes.error ? (
          <AppText variant="caption" muted>
            Nie udało się wczytać listy kodeksów ({codes.error.message}).
          </AppText>
        ) : null}
        {(codes.data ?? []).map(({ code, amendments }) => (
          <CodeCard
            key={code.code_eli}
            code={code}
            amendments={amendments}
            mockWithoutText={config.kind === 'mock' && !fixtures.codeTexts[code.code_eli]}
          />
        ))}
      </View>
    </View>
  );
}

function CodeCard({
  code,
  amendments,
  mockWithoutText,
}: {
  code: CodeListItem;
  /** Liczba aktów zmieniających po tekście jednolitym; null – nie wiadomo. */
  amendments: number | null;
  mockWithoutText: boolean;
}) {
  const { colors } = useTheme();
  const tj = code.tj_eli
    ? consolidatedTextLabel(eliDisplay(code.tj_eli), code.valid_from ? formatDatePl(code.valid_from) : null)
    : null;
  const a11y = `${code.name}${tj ? `, tekst jednolity ${tj}` : ''}${
    amendments ? `, ${amendmentsCountLabel(amendments)} po tekście jednolitym` : ''
  }`;
  return (
    <Card href={codeScreenPath(code.slug)} accessibilityLabel={a11y}>
      <View style={styles.titleRow}>
        <AppText variant="bodyStrong" style={styles.title}>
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
      {amendments ? (
        <AppText variant="caption" color={colors.noticeText}>
          ● Po tekście jednolitym: {amendmentsCountLabel(amendments)} (tych zmian nie ma jeszcze w tekście).
        </AppText>
      ) : null}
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
  screen: { flex: 1 },
  controls: { paddingTop: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  search: { marginHorizontal: spacing.lg },
  list: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
  header: { gap: spacing.md, marginBottom: spacing.md },
  sections: { gap: spacing.xl },
  section: { gap: spacing.md },
  separator: { height: spacing.md },
  more: { marginTop: spacing.md },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  title: { flex: 1 },
});
