// Spis treści kodeksu: /kodeks/kp. Drzewo części → … → oddziały → artykuły (rozwijane nagłówki,
// wirtualizowana lista), wyszukiwarka po numerze artykułu („22¹”, „art. 94 § 1”) i po tekście (RPC search_code).
// Nad spisem: zmiany ogłoszone po tekście jednolitym (RPC code_amendments); artykuły nimi objęte mają znacznik.

import { FlashList } from '@shopify/flash-list';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { useDataSource, useRepository } from '@/src/data/DataProvider';
import { useAsync } from '@/src/data/hooks';
import { fixtures } from '@/src/data/mock/fixtures';
import type { AmendmentOp, CodeInfo, CodeSearchHit } from '@/src/data/types';
import { amendedArticleOps, tocMarker } from '@/src/lib/amendments';
import { consolidatedTextLabel, headingTitle, isHeadingType } from '@/src/lib/codeText';
import { allHeadingIds, ancestorIds, buildTocTree, findArticle, visibleRows, type TocRow } from '@/src/lib/codeToc';
import { formatDatePl, formatDateTimePl, warsawToday } from '@/src/lib/dates';
import { eliDisplay, isapUrlFromEli } from '@/src/lib/eli';
import {
  codeEliForSlug,
  codeIsapUrl,
  parseProvisionQuery,
  pathToCitation,
  provisionScreenPath,
} from '@/src/lib/provisions';
import { CodeAmendmentsSection } from '@/src/ui/Amendments';
import { Button } from '@/src/ui/Button';
import { ExternalLink } from '@/src/ui/ExternalLink';
import { EmptyView, ErrorView, LoadingView, MockDataBanner } from '@/src/ui/States';
import { AppText } from '@/src/ui/Text';
import { MIN_TOUCH, radius, spacing, useTheme } from '@/src/ui/theme';
import { WatchButton } from '@/src/ui/WatchButton';

type Row =
  | { type: 'toc'; row: TocRow }
  | { type: 'jump'; path: string; label: string; exists: boolean }
  | { type: 'hit'; hit: CodeSearchHit }
  | { type: 'note'; text: string };

const SEARCH_LIMIT = 50;
const INDENT = 14;

function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

export default function CodeScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const codeEli = codeEliForSlug(slug);
  const repo = useRepository();
  const router = useRouter();
  const { config } = useDataSource();
  const { colors } = useTheme();

  const toc = useAsync(async () => (codeEli ? repo.getCodeToc(codeEli) : null), [repo, codeEli]);
  const tree = useMemo(() => (toc.data ? buildTocTree(toc.data.items) : null), [toc.data]);
  const amendments = useAsync(async () => (codeEli ? repo.listCodeAmendments(codeEli) : []), [repo, codeEli]);
  const amendedOps = useMemo(() => amendedArticleOps(amendments.data ?? []), [amendments.data]);
  const today = useMemo(() => warsawToday(), []);
  const articleExists = useCallback((path: string) => Boolean(tree && findArticle(tree, path)), [tree]);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const [query, setQuery] = useState('');
  const trimmed = query.trim();
  const debounced = useDebounced(trimmed, 350);

  // Numer przepisu → skok do artykułu (bez serwera); inaczej wyszukiwanie po tekście.
  const provisionPath = useMemo(() => (trimmed ? parseProvisionQuery(trimmed) : null), [trimmed]);
  const textQuery = !provisionPath && debounced.length >= 3 ? debounced : '';
  const search = useAsync(
    async () => (codeEli && textQuery ? repo.searchCode(codeEli, textQuery, SEARCH_LIMIT + 1) : []),
    [repo, codeEli, textQuery],
  );

  const toggle = useCallback((id: number) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const rows: Row[] = useMemo(() => {
    if (!tree) return [];
    if (!trimmed) return visibleRows(tree, expanded).map((row) => ({ type: 'toc', row }));
    if (provisionPath) {
      const art = findArticle(tree, provisionPath);
      return [{ type: 'jump', path: provisionPath, label: pathToCitation(provisionPath), exists: Boolean(art) }];
    }
    if (trimmed.length < 3) return [{ type: 'note', text: 'Wpisz co najmniej 3 znaki albo numer artykułu (np. 22¹, art. 94 § 1).' }];
    if (search.loading || debounced !== trimmed) return [{ type: 'note', text: 'Szukam…' }];
    if (search.error) return [{ type: 'note', text: `Wyszukiwanie nie powiodło się: ${search.error.message}` }];
    const hits = search.data ?? [];
    if (hits.length === 0) return [{ type: 'note', text: `Brak przepisów zawierających „${trimmed}”.` }];
    const out: Row[] = hits.slice(0, SEARCH_LIMIT).map((hit) => ({ type: 'hit', hit }));
    if (hits.length > SEARCH_LIMIT) {
      out.push({ type: 'note', text: `Pokazujemy pierwsze ${SEARCH_LIMIT} wyników – doprecyzuj zapytanie.` });
    }
    return out;
  }, [tree, trimmed, expanded, provisionPath, search.loading, search.error, search.data, debounced]);

  const openProvision = useCallback(
    (path: string) => {
      if (slug) router.push(provisionScreenPath(slug, path));
    },
    [router, slug],
  );

  // Nagłówek z wyników wyszukiwania → spis treści rozwinięty do tego nagłówka.
  const revealHeading = useCallback(
    (path: string) => {
      if (!tree) return;
      const node = [...tree.byId.values()].find((n) => n.item.path === path);
      if (!node) return;
      setExpanded((prev) => new Set([...prev, node.item.id, ...ancestorIds(tree, node.item.id)]));
      setQuery('');
    },
    [tree],
  );

  if (!codeEli) {
    return <EmptyView title="Nie ma takiego kodeksu" text="Wybierz kodeks z listy w zakładce Prawo." />;
  }
  if (toc.loading) return <LoadingView label="Wczytywanie spisu treści…" />;
  if (toc.error) return <ErrorView error={toc.error} onRetry={toc.refresh} />;
  if (!toc.data || !tree) return <EmptyView title="Nie ma takiego kodeksu" />;

  const code = toc.data.code;
  const allExpanded = expanded.size > 0 && expanded.size >= allHeadingIds(tree).size;
  const mockFragment = config.kind === 'mock' ? fixtures.codeTexts[codeEli]?.fragment : undefined;

  const header = (
    <View style={styles.header}>
      <MockDataBanner />
      <CodeHeader code={code} articleCount={tree.articles.length} />
      {mockFragment ? (
        <AppText variant="caption" color={colors.warning}>
          Dane przykładowe zawierają tylko fragment kodeksu: {mockFragment}.
        </AppText>
      ) : null}
      <WatchButton kind="act" eli={code.code_eli} />
      <AppText variant="caption" muted>
        Obserwując kodeks, dostaniesz powiadomienie, gdy w Dzienniku Ustaw pojawi się akt, który go zmienia.
      </AppText>
      {slug ? (
        <CodeAmendmentsSection
          slug={slug}
          amendments={amendments.data ?? null}
          loading={amendments.loading}
          error={amendments.error}
          onRetry={amendments.refresh}
          articleExists={articleExists}
          today={today}
        />
      ) : null}
    </View>
  );

  if (toc.data.items.length === 0) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ title: code.short_name }} />
        <View style={styles.padded}>{header}</View>
        <EmptyView
          title="Brak tekstu kodeksu"
          text={
            config.kind === 'mock'
              ? 'W danych przykładowych jest tylko fragment Kodeksu pracy.'
              : 'Tekst tego kodeksu nie został jeszcze pobrany.'
          }
        >
          {codeIsapUrl(code.code_eli) ? <ExternalLink url={codeIsapUrl(code.code_eli)!} label="Kodeks w ISAP" /> : null}
        </EmptyView>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ title: code.short_name }} />
      <View style={[styles.searchBar, { borderBottomColor: colors.border, backgroundColor: colors.background }]}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Szukaj: numer (22¹, art. 94 § 1) lub słowa"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel={`Szukaj w: ${code.name}`}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          clearButtonMode="while-editing"
          onSubmitEditing={() => {
            if (provisionPath && findArticle(tree, provisionPath)) openProvision(provisionPath);
          }}
          style={[
            styles.input,
            { color: colors.text, borderColor: colors.border, backgroundColor: colors.surface },
          ]}
        />
        {trimmed ? (
          <Button label="Wyczyść" onPress={() => setQuery('')} />
        ) : (
          <Button
            label={allExpanded ? 'Zwiń' : 'Rozwiń'}
            onPress={() => setExpanded(allExpanded ? new Set() : allHeadingIds(tree))}
            accessibilityHint={allExpanded ? 'Zwija cały spis treści' : 'Rozwija cały spis treści'}
          />
        )}
      </View>
      <FlashList
        data={rows}
        keyExtractor={(r, i) =>
          r.type === 'toc' ? r.row.key : r.type === 'hit' ? `hit-${r.hit.path}` : `${r.type}-${i}`
        }
        getItemType={(r) => (r.type === 'toc' ? r.row.kind : r.type)}
        extraData={amendedOps}
        // Przy wyszukiwaniu bez opisu kodeksu: na telefonie klawiatura i opis zasłaniały wyniki.
        ListHeaderComponent={trimmed ? null : header}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <RowView row={item} amendedOps={amendedOps} onToggle={toggle} onOpen={openProvision} onReveal={revealHeading} />
        )}
      />
    </View>
  );
}

function CodeHeader({ code, articleCount }: { code: CodeInfo; articleCount: number }) {
  const tjIsap = code.tj_eli ? isapUrlFromEli(code.tj_eli) : null;
  const baseIsap = codeIsapUrl(code.code_eli);
  return (
    <View style={styles.codeHeader}>
      <AppText variant="title">{code.name}</AppText>
      {code.tj_eli ? (
        <AppText variant="caption" muted>
          Tekst jednolity:{' '}
          {consolidatedTextLabel(eliDisplay(code.tj_eli), code.valid_from ? formatDatePl(code.valid_from) : null)}.
          {` W spisie: ${articleCount} art.`}
        </AppText>
      ) : null}
      <AppText variant="caption" muted>
        Tekst jednolity nie obejmuje zmian ogłoszonych po jego publikacji – aktualny stan sprawdź w ISAP.
        {code.fetched_at ? ` Pobrano: ${formatDateTimePl(code.fetched_at)}.` : ''}
      </AppText>
      <View style={styles.links}>
        {tjIsap ? <ExternalLink url={tjIsap} label="Tekst jednolity w ISAP" /> : null}
        {baseIsap ? <ExternalLink url={baseIsap} label="Kodeks i zmiany w ISAP" /> : null}
      </View>
    </View>
  );
}

function RowView({
  row,
  amendedOps,
  onToggle,
  onOpen,
  onReveal,
}: {
  row: Row;
  amendedOps: ReadonlyMap<string, AmendmentOp[]>;
  onToggle: (id: number) => void;
  onOpen: (path: string) => void;
  onReveal: (headingPath: string) => void;
}) {
  const { colors } = useTheme();

  if (row.type === 'note') {
    return (
      <AppText variant="caption" muted style={styles.note}>
        {row.text}
      </AppText>
    );
  }

  if (row.type === 'jump') {
    if (!row.exists) {
      return (
        <AppText variant="body" muted style={styles.note}>
          Nie ma {row.label} w tym kodeksie (w bieżącym tekście jednolitym).
        </AppText>
      );
    }
    return (
      <Pressable
        onPress={() => onOpen(row.path)}
        accessibilityRole="link"
        accessibilityLabel={`Przejdź do ${row.label}`}
        style={({ pressed }) => [
          styles.row,
          styles.jump,
          { borderColor: colors.primary, backgroundColor: pressed ? colors.surfaceAlt : colors.surface },
        ]}
      >
        <AppText variant="bodyStrong" color={colors.primary}>
          Przejdź do {row.label} →
        </AppText>
      </Pressable>
    );
  }

  if (row.type === 'hit') {
    const { hit } = row;
    const heading = isHeadingType(hit.unit_type);
    return (
      <Pressable
        onPress={() => (heading ? onReveal(hit.path) : onOpen(hit.path))}
        accessibilityRole={heading ? 'button' : 'link'}
        accessibilityHint={heading ? 'Pokazuje tę część w spisie treści' : undefined}
        style={({ pressed }) => [styles.row, { backgroundColor: pressed ? colors.surfaceAlt : 'transparent' }]}
      >
        <AppText variant="bodyStrong" muted={hit.is_repealed}>
          {heading ? headingTitle(hit.label, '') : hit.label}
          {hit.variant === 'future' ? ' (brzmienie przyszłe)' : ''}
        </AppText>
        <AppText variant="caption" muted numberOfLines={3}>
          {hit.snippet}
        </AppText>
      </Pressable>
    );
  }

  const { row: r } = row;
  if (r.kind === 'heading' && r.articleCount === 0) {
    // Pusty nagłówek (np. „Rozdział IIa (zawierający art. 67¹–67⁴ – uchylony)”) – nie ma czego rozwijać.
    return (
      <View style={[styles.row, styles.headingRow, { paddingLeft: spacing.sm + r.depth * INDENT }]}>
        <View style={styles.chevron} />
        <AppText variant="bodyStrong" muted style={styles.flex}>
          {r.title}
        </AppText>
      </View>
    );
  }
  if (r.kind === 'heading') {
    return (
      <Pressable
        onPress={() => onToggle(r.item.id)}
        accessibilityRole="button"
        accessibilityState={{ expanded: r.expanded }}
        accessibilityLabel={`${r.title}, ${r.articleCount} art.`}
        style={({ pressed }) => [
          styles.row,
          styles.headingRow,
          { paddingLeft: spacing.sm + r.depth * INDENT, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' },
        ]}
      >
        <AppText variant="bodyStrong" style={styles.chevron} accessibilityElementsHidden importantForAccessibility="no">
          {r.expanded ? '▾' : '▸'}
        </AppText>
        <View style={styles.flex}>
          <AppText variant="bodyStrong" muted={r.item.is_repealed}>
            {r.title}
          </AppText>
          <AppText variant="caption" muted>
            {r.articleCount} art.
          </AppText>
        </View>
      </Pressable>
    );
  }

  const ops = amendedOps.get(r.item.path);
  const marker = ops ? tocMarker(ops) : null;
  return (
    <Pressable
      onPress={() => onOpen(r.item.path)}
      accessibilityRole="link"
      accessibilityLabel={`${r.item.label}${marker ? `, ${marker.a11y}` : ''}. ${r.title}`}
      style={({ pressed }) => [
        styles.row,
        { paddingLeft: spacing.sm + r.depth * INDENT + 22, backgroundColor: pressed ? colors.surfaceAlt : 'transparent' },
      ]}
    >
      <AppText variant="bodyStrong" muted={r.item.is_repealed}>
        {r.item.label}
        {r.item.has_future ? (
          <AppText variant="caption" color={colors.warning}>
            {'  '}+ brzmienie przyszłe
          </AppText>
        ) : null}
        {marker ? (
          <AppText variant="caption" color={colors.noticeText}>
            {'  '}● {marker.text}
          </AppText>
        ) : null}
      </AppText>
      <AppText variant="caption" muted numberOfLines={2}>
        {r.title}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  padded: { padding: spacing.lg },
  header: { gap: spacing.sm, paddingBottom: spacing.md },
  codeHeader: { gap: spacing.xs },
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  input: {
    flex: 1,
    minHeight: MIN_TOUCH,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    fontSize: 16,
  },
  list: { padding: spacing.lg, paddingBottom: spacing.xl * 2 },
  row: { minHeight: MIN_TOUCH, paddingVertical: spacing.sm, paddingHorizontal: spacing.sm, borderRadius: radius.sm, gap: 2 },
  headingRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  chevron: { width: 14 },
  flex: { flex: 1 },
  jump: { borderWidth: 1, borderRadius: radius.md, justifyContent: 'center' },
  note: { paddingVertical: spacing.md },
});
