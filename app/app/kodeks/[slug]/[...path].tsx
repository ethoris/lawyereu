// Artykuł kodeksu: /kodeks/kp/art=22 (albo część: /kodeks/kp/art=22/par=1 – wyróżniona w tekście).
// Tekst z bieżącego tekstu jednolitego, brzmienie przyszłe (jeśli jest), poprzedni/następny artykuł, źródło
// i dwie warstwy objaśnień: orzecznictwo (SAOS) i oficjalne objaśnienia urzędów. Nad tekstem – ramki o zmianach
// ogłoszonych po tekście jednolitym (RPC code_amendments), jeśli dotyczą tego artykułu.

import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { useRepository } from '@/src/data/DataProvider';
import { useAsync } from '@/src/data/hooks';
import type { CodeAmendment, CodeArticle, CodeExplanation } from '@/src/data/types';
import { amendmentsOfArticle, type ArticleAmendment } from '@/src/lib/amendments';
import { articleView, consolidatedTextLabel, headingTitle } from '@/src/lib/codeText';
import { formatDatePl, warsawToday } from '@/src/lib/dates';
import { eliDisplay, isapUrlFromEli } from '@/src/lib/eli';
import {
  baseArticlePath,
  codeByEli,
  codeEliForSlug,
  codeIsapUrl,
  isFuturePath,
  pathToCitation,
  provisionPathFromRouteParam,
  provisionScreenPath,
  withVariant,
} from '@/src/lib/provisions';
import { ArticleAmendmentNotices } from '@/src/ui/Amendments';
import { CaseLawList, OfficialExplanationsList } from '@/src/ui/ArticleExplanations';
import { Button } from '@/src/ui/Button';
import { CaseLawPanel, useLawCaseLaw } from '@/src/ui/LawCaseLaw';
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
    const [article, explanations, amendments] = await Promise.all([
      repo.getCodeArticle(codeEli, articleKey),
      repo.listArticleExplanations(codeEli, articleKey),
      // Lista zmian jest dodatkiem – jej błąd nie blokuje tekstu artykułu (null = nie udało się sprawdzić).
      repo.listCodeAmendments(codeEli).catch((): CodeAmendment[] | null => null),
    ]);
    return { article, explanations, amendments };
  }, [repo, codeEli, articleKey]);

  if (!codeEli || !path || !params.slug) {
    return <EmptyView title="Nieprawidłowy adres przepisu" text="Oczekiwano np. /kodeks/kp/art=22." />;
  }
  if (state.loading) return <LoadingView />;
  if (state.error) return <ErrorView error={state.error} onRetry={state.refresh} />;
  const data = state.data?.article;
  const amendments = state.data?.amendments ?? null;
  const articleAmendments = amendments && articleKey ? amendmentsOfArticle(amendments, articleKey) : [];
  if (!data || data.article.length === 0) {
    const isap = data ? codeIsapUrl(data.code.code_eli) : null;
    // Artykuł dodawany aktem ogłoszonym po tekście jednolitym – jeszcze go nie ma w tekście, ale wiemy, skąd się weźmie.
    const added = articleAmendments.filter((a) => a.op === 'add');
    return (
      <>
        <Stack.Screen options={{ title: 'Przepis' }} />
        <EmptyView
          title="Nie znaleziono przepisu"
          text="Tego artykułu nie ma w bieżącym tekście jednolitym kodeksu (albo tekst nie został jeszcze pobrany)."
        >
          {added.length > 0 ? (
            <View style={styles.missingNotices}>
              <ArticleAmendmentNotices
                items={added}
                today={warsawToday()}
                tjAddress={data?.code.tj_eli ? eliDisplay(data.code.tj_eli) : null}
              />
            </View>
          ) : null}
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
      amendments={articleAmendments}
      amendmentsFailed={amendments === null}
      refreshing={state.refreshing}
      onRefresh={state.refresh}
    />
  );
}

/**
 * Wszystkie orzeczenia z SAOS powołujące kodeks, zawężone frazą „art. N” (użytkownik może ją zmienić).
 * Ładowane dopiero po naciśnięciu – każde zapytanie to wywołanie SAOS przez funkcję law-case-law.
 */
function MoreCaseLaw({ slug, articlePath }: { slug: string; articlePath: string }) {
  const repo = useRepository();
  const [open, setOpen] = useState(false);
  const codeEli = codeEliForSlug(slug);
  const phrase = pathToCitation(baseArticlePath(articlePath));
  const state = useLawCaseLaw(repo, codeEli, open, phrase);
  if (!codeEli) return null;
  return (
    <Section
      title="Więcej orzeczeń (SAOS)"
      subtitle={`Orzeczenia powołujące ten kodeks, w których występuje fraza „${phrase}” – od najnowszych`}
    >
      {open ? (
        <CaseLawPanel state={{ ...state, actName: codeByEli(codeEli)?.name ?? null }} />
      ) : (
        <Button label="Pokaż orzeczenia z SAOS" variant="secondary" onPress={() => setOpen(true)} />
      )}
    </Section>
  );
}

function ArticleContent({
  slug,
  data,
  requestedPath,
  explanations,
  amendments,
  amendmentsFailed,
  refreshing,
  onRefresh,
}: {
  slug: string;
  data: CodeArticle;
  requestedPath: string;
  explanations: readonly CodeExplanation[];
  amendments: readonly ArticleAmendment[];
  amendmentsFailed: boolean;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const hasFuture = data.future.length > 0;
  const [future, setFuture] = useState(hasFuture && isFuturePath(requestedPath));
  const units = future ? data.future : data.article;
  const view = useMemo(() => articleView(units), [units]);
  // Część z adresu (…/par=1) wyróżniona w tekście; po zmianie brzmienia – jej odpowiednik.
  const highlight = withVariant(requestedPath, future);

  if (!view) return <EmptyView title="Nie udało się odczytać przepisu" />;
  const { article } = view;
  const code = data.code;
  const caseLaw = explanations.filter((e) => e.kind === 'case_law');
  const official = explanations.filter((e) => e.kind === 'official');
  const tjIsap = code.tj_eli ? isapUrlFromEli(code.tj_eli) : null;
  const tjLabel = code.tj_eli
    ? consolidatedTextLabel(eliDisplay(code.tj_eli), code.valid_from ? formatDatePl(code.valid_from) : null)
    : null;
  const breadcrumb = data.ancestors.map((a) => headingTitle(a.label, a.text)).join(' › ');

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

      <ArticleAmendmentNotices
        items={amendments}
        today={warsawToday()}
        tjAddress={code.tj_eli ? eliDisplay(code.tj_eli) : null}
      />
      {amendmentsFailed ? (
        <AppText variant="caption" muted>
          Nie udało się sprawdzić, czy ten artykuł zmieniono po tekście jednolitym – sprawdź w ISAP.
        </AppText>
      ) : null}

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

      <ProvisionText blocks={view.blocks} highlight={highlight === article.path ? null : highlight} />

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

      <Section title="Orzecznictwo" subtitle="Orzeczenia sądów powołujące ten artykuł">
        <CaseLawList items={caseLaw} />
      </Section>

      <MoreCaseLaw slug={slug} articlePath={data.article[0]?.path ?? requestedPath} />

      <Section title="Oficjalne objaśnienia" subtitle="Materiały urzędów – link, tytuł i krótki opis">
        <OfficialExplanationsList items={official} />
      </Section>

      <Sources
        links={[
          {
            label: tjLabel ? `Tekst jednolity ${tjLabel} w ISAP` : 'Tekst jednolity w ISAP',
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
  missingNotices: { alignSelf: 'stretch' },
  nav: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
});
