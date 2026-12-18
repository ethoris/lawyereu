// Artykuł kodeksu: /kodeks/kp/art=22 (albo część: /kodeks/kp/art=22/par=1 – wybiera ją do objaśnienia).
// Tekst z bieżącego tekstu jednolitego, brzmienie przyszłe (jeśli jest), poprzedni/następny artykuł, źródło
// i trzy warstwy objaśnień: wolna interpretacja (AI) na żądanie, orzecznictwo (SAOS), oficjalne objaśnienia.

import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { useRepository } from '@/src/data/DataProvider';
import { useAsync } from '@/src/data/hooks';
import type { CodeArticle, CodeExplanation } from '@/src/data/types';
import { articleView, consolidatedTextLabel, explainTargets, headingTitle } from '@/src/lib/codeText';
import { formatDatePl } from '@/src/lib/dates';
import { eliDisplay, isapUrlFromEli } from '@/src/lib/eli';
import {
  articlePathOf,
  baseArticlePath,
  codeEliForSlug,
  codeIsapUrl,
  isFuturePath,
  provisionPathFromRouteParam,
  provisionScreenPath,
  withVariant,
} from '@/src/lib/provisions';
import { AiExplanationPanel } from '@/src/ui/AiExplanation';
import { CaseLawList, OfficialExplanationsList } from '@/src/ui/ArticleExplanations';
import { Button } from '@/src/ui/Button';
import { ExternalLink } from '@/src/ui/ExternalLink';
import { ProvisionText } from '@/src/ui/ProvisionText';
import { Section } from '@/src/ui/Section';
import { Sources } from '@/src/ui/Sources';
import { EmptyView, ErrorView, LoadingView, MockDataBanner } from '@/src/ui/States';
import { AppText } from '@/src/ui/Text';
import { MIN_TOUCH, radius, spacing, useTheme } from '@/src/ui/theme';

export default function ProvisionScreen() {
  const params = useLocalSearchParams<{ slug: string; path: string[] }>();
  const codeEli = codeEliForSlug(params.slug);
  const path = provisionPathFromRouteParam(params.path);
  const repo = useRepository();

  const articleKey = path ? baseArticlePath(path) : null;
  const state = useAsync(async () => {
    if (!codeEli || !articleKey) return null;
    const [article, explanations] = await Promise.all([
      repo.getCodeArticle(codeEli, articleKey),
      repo.listArticleExplanations(codeEli, articleKey),
    ]);
    return { article, explanations };
  }, [repo, codeEli, articleKey]);

  if (!codeEli || !path || !params.slug) {
    return <EmptyView title="Nieprawidłowy adres przepisu" text="Oczekiwano np. /kodeks/kp/art=22." />;
  }
  if (state.loading) return <LoadingView />;
  if (state.error) return <ErrorView error={state.error} onRetry={state.refresh} />;
  const data = state.data?.article;
  if (!data || data.article.length === 0) {
    const isap = data ? codeIsapUrl(data.code.code_eli) : null;
    return (
      <>
        <Stack.Screen options={{ title: 'Przepis' }} />
        <EmptyView
          title="Nie znaleziono przepisu"
          text="Tego artykułu nie ma w bieżącym tekście jednolitym kodeksu (albo tekst nie został jeszcze pobrany)."
        >
          {isap ? <ExternalLink url={isap} label="Kodeks w ISAP" /> : null}
        </EmptyView>
      </>
    );
  }

  return (
    <ArticleContent
      key={articleKey}
      slug={params.slug}
      data={data}
      requestedPath={path}
      explanations={state.data?.explanations ?? []}
      refreshing={state.refreshing}
      onRefresh={state.refresh}
    />
  );
}

function ArticleContent({
  slug,
  data,
  requestedPath,
  explanations,
  refreshing,
  onRefresh,
}: {
  slug: string;
  data: CodeArticle;
  requestedPath: string;
  explanations: readonly CodeExplanation[];
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const hasFuture = data.future.length > 0;
  const [future, setFuture] = useState(hasFuture && isFuturePath(requestedPath));
  const units = future ? data.future : data.article;
  const view = useMemo(() => articleView(units), [units]);
  const targets = useMemo(() => (view ? explainTargets(view) : []), [view]);

  // Wybrany fragment do objaśnienia: część z adresu (…/par=1) albo cały artykuł; po zmianie brzmienia – odpowiednik.
  const initial = withVariant(requestedPath, future);
  const [selected, setSelected] = useState(initial);
  useEffect(() => {
    setSelected((cur) => {
      const mapped = withVariant(cur, future);
      return targets.some((t) => t.path === mapped) ? mapped : (targets[0]?.path ?? mapped);
    });
  }, [future, targets]);

  if (!view) return <EmptyView title="Nie udało się odczytać przepisu" />;
  const { article } = view;
  const code = data.code;
  const caseLaw = explanations.filter((e) => e.kind === 'case_law');
  const official = explanations.filter((e) => e.kind === 'official');
  const tjIsap = code.tj_eli ? isapUrlFromEli(code.tj_eli) : null;
  const breadcrumb = data.ancestors.map((a) => headingTitle(a.label, a.text)).join(' › ');
  const selectedTarget = targets.some((t) => t.path === selected) ? selected : article.path;

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      <Stack.Screen options={{ title: `${article.label} ${code.short_name}` }} />
      <MockDataBanner />

      <View style={styles.header}>
        {breadcrumb ? (
          <AppText variant="caption" muted>
            {code.name} › {breadcrumb}
          </AppText>
        ) : (
          <AppText variant="caption" muted>
            {code.name}
          </AppText>
        )}
        <AppText variant="title">
          {article.label}
          {article.is_repealed ? ' (uchylony)' : ''}
        </AppText>
      </View>

      {hasFuture ? (
        <View style={styles.variantBox}>
          <View style={styles.segment} accessibilityRole="tablist">
            {[
              { value: false, label: 'Obowiązujące' },
              { value: true, label: 'Brzmienie przyszłe' },
            ].map((opt) => {
              const active = future === opt.value;
              return (
                <Pressable
                  key={opt.label}
                  onPress={() => setFuture(opt.value)}
                  accessibilityRole="tab"
                  accessibilityLabel={opt.label}
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.segmentItem,
                    {
                      backgroundColor: active ? colors.primary : colors.surface,
                      borderColor: active ? colors.primary : colors.border,
                    },
                  ]}
                >
                  <AppText variant="label" color={active ? colors.onPrimary : colors.text}>
                    {opt.label}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
          <AppText variant="caption" color={colors.warning}>
            Tekst jednolity podaje dwa brzmienia tego artykułu: obecne i to, które zacznie obowiązywać po wejściu
            w życie zmiany. Datę zmiany sprawdź w ISAP.
          </AppText>
        </View>
      ) : null}

      <ProvisionText blocks={view.blocks} highlight={selectedTarget === article.path ? null : selectedTarget} />

      <View style={styles.nav}>
        {data.prev ? (
          <Button
            label={`← ${data.prev.label}`}
            onPress={() => router.replace(provisionScreenPath(slug, data.prev!.path))}
            accessibilityHint="Poprzedni artykuł"
          />
        ) : (
          <View />
        )}
        {data.next ? (
          <Button
            label={`${data.next.label} →`}
            onPress={() => router.replace(provisionScreenPath(slug, data.next!.path))}
            accessibilityHint="Następny artykuł"
          />
        ) : null}
      </View>

      <Section title="Wolna interpretacja (AI)">
        <AiExplanationPanel
          key={articlePathOf(article.path)}
          codeEli={code.code_eli}
          codeName={code.name}
          targets={targets}
          selected={selectedTarget}
          onSelect={setSelected}
          isRepealed={article.is_repealed}
          tjEli={code.tj_eli}
        />
      </Section>

      <Section title="Orzecznictwo" subtitle="Orzeczenia sądów powołujące ten artykuł">
        <CaseLawList items={caseLaw} />
      </Section>

      <Section title="Oficjalne objaśnienia" subtitle="Materiały urzędów – link, tytuł i krótki opis">
        <OfficialExplanationsList items={official} />
      </Section>

      <Sources
        links={[
          {
            label: code.tj_eli
              ? `Tekst jednolity ${consolidatedTextLabel(eliDisplay(code.tj_eli), code.valid_from ? formatDatePl(code.valid_from) : null)} w ISAP`
              : 'Tekst jednolity w ISAP',
            url: tjIsap,
          },
          { label: `${code.name} – wszystkie wersje i zmiany w ISAP`, url: codeIsapUrl(code.code_eli) },
          { label: 'Plik PDF tekstu jednolitego (API Sejmu, ELI)', url: code.source_url },
        ]}
        fetchedAt={code.fetched_at}
        note="Tekst przepisu pochodzi z tekstu jednolitego i nie obejmuje zmian ogłoszonych po jego publikacji. Przypisy redakcyjne pominięto."
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.xl * 2 },
  header: { gap: spacing.xs },
  variantBox: { gap: spacing.sm },
  segment: { flexDirection: 'row', gap: spacing.sm },
  segmentItem: {
    minHeight: MIN_TOUCH,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    justifyContent: 'center',
  },
  nav: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
});
