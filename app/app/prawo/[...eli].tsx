// Akt w „Prawie”: /prawo/DU/1997/602 (ELI ma ukośniki – trasa catch-all, jak /act).
// Nagłówek aktu, a pod nim trzy zakładki, żeby długi tekst (Kodeks cywilny > 1 MB) nie przykrywał reszty:
//   Tekst – aktualny tekst (tekst jednolity albo akt), ramka „Zmiany po tekście jednolitym”, szukanie w tekście,
//           „Przejdź do art. N”; wiersze w wirtualizowanej liście (FlatList),
//   Orzecznictwo – SAOS (funkcja law-case-law), pobierane dopiero po otwarciu zakładki,
//   Informacje – dane aktu, orzeczenia TK w Dz.U., akty wykonawcze, źródła.
// Akty UE (/prawo/EU/32006R0561) mają ten sam ekran: tekst z EUR-Lex, orzeczenia TSUE i sądów polskich.
// Pasek zakładek (i narzędzia tekstu) przykleja się u góry przy przewijaniu.

import { Link, Stack, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type ListRenderItem,
} from 'react-native';

import { useRepository } from '@/src/data/DataProvider';
import { useAsync, useDebouncedValue } from '@/src/data/hooks';
import type { LawAct, LawText, LawTextResult } from '@/src/data/types';
import { actTextLines, footnoteMark, type ActLine } from '@/src/lib/actText';
import { formatDatePl, formatDateTimePl, warsawToday } from '@/src/lib/dates';
import {
  actPath,
  eliDisplay,
  eliFromRouteParam,
  eliPdfUrl,
  eurLexUrl,
  isapUrlFromEli,
  isEuEli,
  parseEuEli,
} from '@/src/lib/eli';
import { EU_TEXT_NOTE, euCitation, euTitleHead } from '@/src/lib/euLaw';
import { euTextLines } from '@/src/lib/euText';
import {
  CONSTITUTION_ELI,
  actsCountLabel,
  findArticleLine,
  foldLines,
  formatCount,
  lawEntryLabel,
  lawKindLabel,
  lawStatusLabel,
  lawTextSourceLabel,
  lineSegments,
  matchFolded,
  parseArticleInput,
  sortAmendmentsAfterTj,
} from '@/src/lib/law';
import { codeScreenPath } from '@/src/lib/provisions';
import { Button } from '@/src/ui/Button';
import { EuCasesPanel, useEuCases } from '@/src/ui/EuCaseLaw';
import { ExternalLink } from '@/src/ui/ExternalLink';
import { SearchField, Segments } from '@/src/ui/FilterChips';
import { CaseLawPanel, useLawCaseLaw } from '@/src/ui/LawCaseLaw';
import { Field, Section } from '@/src/ui/Section';
import { Sources } from '@/src/ui/Sources';
import { EmptyView, ErrorView, LoadingView, MockDataBanner } from '@/src/ui/States';
import { AppText } from '@/src/ui/Text';
import { MIN_TOUCH, radius, spacing, useTheme } from '@/src/ui/theme';
import { WatchButton } from '@/src/ui/WatchButton';

type Tab = 'text' | 'caselaw' | 'info';
const TABS: { key: Tab; label: string }[] = [
  { key: 'text', label: 'Tekst' },
  { key: 'caselaw', label: 'Orzecznictwo' },
  { key: 'info', label: 'Informacje' },
];

/** Orzecznictwo aktu UE: TSUE albo sądy polskie (SAOS). */
type CourtTab = 'eu' | 'pl';
const COURT_TABS: { key: CourtTab; label: string }[] = [
  { key: 'eu', label: 'TSUE' },
  { key: 'pl', label: 'Sądy polskie' },
];

type Row =
  | { type: 'act' }
  | { type: 'bar' }
  | { type: 'textIntro' }
  | { type: 'textState' }
  | { type: 'line'; i: number }
  | { type: 'textEnd' }
  | { type: 'caselaw' }
  | { type: 'info' };

/** Wiersze przed tekstem: nagłówek aktu, pasek zakładek, informacja o źródle tekstu. */
const LINES_OFFSET = 3;
const INDENT = 18;
/** Ile zmian po tekście jednolitym pokazać przed „Pokaż wszystkie”. */
const AMENDMENTS_SHOWN = 5;
const TK_SHOWN = 10;

export default function LawActScreen() {
  const params = useLocalSearchParams<{ eli: string[] }>();
  const eli = eliFromRouteParam(params.eli);
  const repo = useRepository();
  const { colors } = useTheme();
  const today = useMemo(() => warsawToday(), []);
  const [tab, setTab] = useState<Tab>('text');

  const act = useAsync(() => (eli ? repo.getLawAct(eli) : Promise.resolve(null)), [repo, eli]);
  const text = useAsync(
    () => (eli && act.data ? repo.getLawText(eli) : Promise.resolve(null)),
    [repo, eli, act.data?.eli],
  );
  const eu = parseEuEli(eli);
  const [courtTab, setCourtTab] = useState<CourtTab>('eu');
  const caseLaw = useLawCaseLaw(repo, act.data ? eli : null, tab === 'caselaw' && (!eu || courtTab === 'pl'));
  const euCases = useEuCases(repo, eu && act.data ? eli : null, tab === 'caselaw');

  const ready = text.data?.status === 'ready' ? text.data.text : null;
  const lines = useMemo(
    () => (ready ? (isEuEli(ready.eli) ? euTextLines : actTextLines)(ready.clean_text) : []),
    [ready],
  );
  const folded = useMemo(() => foldLines(lines), [lines]);

  // --- Szukaj w tekście / przejdź do artykułu ---
  const [search, setSearch] = useState('');
  const needle = useDebouncedValue(search, 250);
  const matches = useMemo(() => matchFolded(folded, needle), [folded, needle]);
  const [current, setCurrent] = useState(0);
  const [artInput, setArtInput] = useState('');
  const [artMessage, setArtMessage] = useState<string | null>(null);
  const [focusLine, setFocusLine] = useState<number | null>(null);
  const listRef = useRef<FlatList<Row>>(null);
  const barHeight = useRef(0);
  const headerHeight = useRef(0);
  const scrollY = useRef(0);
  const scrollTarget = useRef<number | null>(null);
  const scrollRetry = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(scrollRetry.current ?? undefined), []);

  // Zmiana zakładki głęboko w tekście → początek nowej zakładki pod przyklejonym paskiem.
  const changeTab = (t: Tab) => {
    setTab(t);
    if (scrollY.current > headerHeight.current) {
      requestAnimationFrame(() => listRef.current?.scrollToOffset({ offset: headerHeight.current, animated: false }));
    }
  };

  // Przy długim tytule pola są w dolnej połowie ekranu – klawiatura by je zasłoniła, więc podciągamy pasek pod nagłówek.
  const pinBar = () => {
    if (scrollY.current < headerHeight.current) {
      listRef.current?.scrollToOffset({ offset: headerHeight.current, animated: true });
    }
  };

  const scrollToLine = useCallback((i: number) => {
    setFocusLine(i);
    // Ponowienie po poprzednich literach zapytania nie może przewinąć listy w stare miejsce.
    clearTimeout(scrollRetry.current ?? undefined);
    scrollTarget.current = LINES_OFFSET + i;
    listRef.current?.scrollToIndex({ index: LINES_OFFSET + i, viewOffset: barHeight.current + spacing.sm, animated: true });
  }, []);

  useEffect(() => {
    setCurrent(0);
    if (matches.length > 0) scrollToLine(matches[0]!);
  }, [matches, scrollToLine]);

  const step = (delta: number) => {
    if (matches.length === 0) return;
    const next = (current + delta + matches.length) % matches.length;
    setCurrent(next);
    scrollToLine(matches[next]!);
  };

  const jumpToArticle = () => {
    const label = parseArticleInput(artInput);
    if (!label) {
      setArtMessage('Wpisz numer artykułu, np. 10, 10a albo 22^1.');
      return;
    }
    const i = findArticleLine(lines, artInput);
    if (i < 0) {
      setArtMessage(`W tekście nie ma art. ${label}.`);
      return;
    }
    setArtMessage(null);
    Keyboard.dismiss();
    scrollToLine(i);
  };

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [{ type: 'act' }, { type: 'bar' }];
    if (tab === 'text') {
      out.push({ type: 'textIntro' });
      if (ready && lines.length > 0) {
        for (let i = 0; i < lines.length; i++) out.push({ type: 'line', i });
        out.push({ type: 'textEnd' });
      } else out.push({ type: 'textState' });
    } else out.push({ type: tab });
    return out;
  }, [tab, ready, lines]);

  if (!eli) return <EmptyView title="Nieprawidłowy adres aktu" text="Oczekiwano adresu ELI, np. DU/1997/602." />;
  if (act.loading) return <LoadingView />;
  if (act.error) return <ErrorView error={act.error} onRetry={act.refresh} />;
  const law = act.data;
  if (!law) {
    const isap = isapUrlFromEli(eli);
    return (
      <EmptyView
        title="Tego aktu nie ma w katalogu"
        text={
          eu
            ? 'Katalog obejmuje obowiązujące rozporządzenia i dyrektywy UE, które mają polski tytuł w EUR-Lex (bez aktów uchylonych i decyzji).'
            : 'Katalog obejmuje obowiązujące akty z Dziennika Ustaw (bez obwieszczeń, aktów uchylonych i zmian już ujętych w tekstach jednolitych).'
        }
      >
        <Stack.Screen options={{ title: eliDisplay(eli) }} />
        {eu ? (
          <ExternalLink url={eurLexUrl(eu.celex)} label="Strona aktu w EUR-Lex" />
        ) : (
          <Link href={actPath(eli)} style={{ color: colors.primary, fontWeight: '600' }}>
            Dane aktu w „Weszło” / ISAP →
          </Link>
        )}
        {isap ? <ExternalLink url={isap} label="Karta aktu w ISAP" /> : null}
      </EmptyView>
    );
  }

  const highlightQuery = matches.length > 0 ? needle : '';
  const hit = matches[current] ?? null;

  const renderItem: ListRenderItem<Row> = ({ item }) => {
    switch (item.type) {
      case 'act':
        return (
          <View
            onLayout={(e: LayoutChangeEvent) => {
              headerHeight.current = e.nativeEvent.layout.height;
            }}
          >
            <ActHeader act={law} today={today} />
          </View>
        );
      case 'bar':
        return (
          <View
            style={[styles.bar, { backgroundColor: colors.background, borderBottomColor: colors.border }]}
            onLayout={(e: LayoutChangeEvent) => {
              barHeight.current = e.nativeEvent.layout.height;
            }}
          >
            <Segments options={TABS} value={tab} onChange={changeTab} />
            {tab === 'text' && lines.length > 0 ? (
              <View style={styles.tools}>
                <View style={styles.toolsRow}>
                  <SearchField
                    value={search}
                    onChangeText={setSearch}
                    onFocus={pinBar}
                    placeholder="Szukaj w tekście"
                    accessibilityLabel="Szukaj w tekście aktu"
                    onSubmitEditing={() => step(1)}
                    style={styles.flex}
                  />
                  <SearchField
                    value={artInput}
                    onChangeText={(v) => {
                      setArtInput(v);
                      setArtMessage(null);
                    }}
                    onFocus={pinBar}
                    placeholder="Art."
                    accessibilityLabel="Numer artykułu"
                    returnKeyType="go"
                    onSubmitEditing={jumpToArticle}
                    style={styles.artInput}
                  />
                  <Button label="Przejdź" onPress={jumpToArticle} accessibilityHint="Przewija tekst do artykułu" />
                </View>
                {needle.trim().length >= 2 ? (
                  <View style={styles.toolsRow}>
                    <AppText variant="caption" muted style={styles.flex} accessibilityLiveRegion="polite">
                      {matches.length > 0
                        ? `Akapit ${current + 1} z ${formatCount(matches.length)} z tą frazą`
                        : 'Brak trafień w tekście.'}
                    </AppText>
                    {matches.length > 1 ? (
                      <>
                        <Button label="▲" onPress={() => step(-1)} accessibilityHint="Poprzednie trafienie" />
                        <Button label="▼" onPress={() => step(1)} accessibilityHint="Następne trafienie" />
                      </>
                    ) : null}
                  </View>
                ) : null}
                {artMessage ? (
                  <AppText variant="caption" color={colors.warning}>
                    {artMessage}
                  </AppText>
                ) : null}
              </View>
            ) : null}
          </View>
        );
      case 'textIntro':
        return <TextIntro act={law} text={ready} />;
      case 'textState':
        return <TextState act={law} loading={text.loading} error={text.error} result={text.data ?? null} onRetry={text.refresh} />;
      case 'line':
        return (
          <TextLine
            line={lines[item.i]!}
            query={highlightQuery}
            current={item.i === hit}
            focused={item.i === focusLine && item.i !== hit}
          />
        );
      case 'textEnd':
        return ready ? <TextEnd text={ready} /> : null;
      case 'caselaw':
        return (
          <View style={[styles.padded, styles.tabBody]}>
            {eu ? <Segments options={COURT_TABS} value={courtTab} onChange={setCourtTab} /> : null}
            {eu && courtTab === 'eu' ? (
              <EuCasesPanel state={euCases} />
            ) : (
              <CaseLawPanel state={{ ...caseLaw, actName: act.data?.subject ?? null, euNumber: euCitation(law) }} />
            )}
          </View>
        );
      case 'info':
        return eu ? <EuInfoTab act={law} /> : <InfoTab act={law} />;
    }
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <Stack.Screen
        options={{
          title:
            law.eli === CONSTITUTION_ELI
              ? 'Konstytucja RP'
              : law.code_slug
                ? law.subject
                : (law.display_address ?? eliDisplay(law.eli)),
        }}
      />
      <FlatList
        ref={listRef}
        data={rows}
        keyExtractor={(r) => (r.type === 'line' ? `l${r.i}` : r.type)}
        renderItem={renderItem}
        extraData={[highlightQuery, hit, focusLine, tab, search, artInput, artMessage, matches.length, text.loading]}
        stickyHeaderIndices={[1]}
        initialNumToRender={20}
        maxToRenderPerBatch={30}
        windowSize={11}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.content}
        onScroll={(e) => {
          scrollY.current = e.nativeEvent.contentOffset.y;
        }}
        scrollEventThrottle={64}
        onScrollToIndexFailed={(info) => {
          // Wiersze mają różną wysokość: najpierw w przybliżone miejsce, potem dokładnie.
          listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: false });
          clearTimeout(scrollRetry.current ?? undefined);
          scrollRetry.current = setTimeout(() => {
            if (scrollTarget.current !== info.index) return;
            listRef.current?.scrollToIndex({
              index: info.index,
              viewOffset: barHeight.current + spacing.sm,
              animated: true,
            });
          }, 120);
        }}
      />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Nagłówek aktu
// ---------------------------------------------------------------------------

function ActHeader({ act, today }: { act: LawAct; today: string }) {
  const { colors } = useTheme();
  const entry = lawEntryLabel(act.entry_into_force, today);
  const kind = lawKindLabel(act.kind);
  const status = lawStatusLabel(act.status);
  return (
    <View style={[styles.padded, styles.header]}>
      <MockDataBanner />
      <AppText variant="label" muted>
        {[act.type, act.display_address ?? eliDisplay(act.eli)].filter(Boolean).join(' · ')}
      </AppText>
      <AppText variant="title">{act.subject}</AppText>
      {act.title !== act.subject ? (
        <AppText variant="caption" muted selectable>
          {isEuEli(act.eli) ? euTitleHead(act.title, act.subject) : act.title}
        </AppText>
      ) : null}
      <View style={styles.chips}>
        {status ? <Chip text={`Status w ${isEuEli(act.eli) ? 'EUR-Lex' : 'ISAP'}: ${status}`} /> : null}
        {kind ? <Chip text={kind} /> : null}
      </View>
      {entry ? <AppText variant="bodyStrong">{entry}</AppText> : null}
      {act.keywords.length > 0 ? (
        <AppText variant="caption" muted numberOfLines={3}>
          Hasła ISAP: {act.keywords.join(', ')}
        </AppText>
      ) : null}
      {act.code_slug ? (
        <View style={[styles.codeBox, { borderColor: colors.primary, backgroundColor: colors.surface }]}>
          <AppText variant="bodyStrong">To jest kodeks</AppText>
          <AppText variant="caption" muted>
            Kodeks ma osobny ekran: spis treści, artykuły z orzecznictwem do każdego z nich i zmiany po tekście jednolitym.
          </AppText>
          <Button
            variant="primary"
            label={`Otwórz: ${act.subject}`}
            onPress={() => router.push(codeScreenPath(act.code_slug!))}
          />
        </View>
      ) : null}
      <WatchButton kind="act" eli={act.eli} />
    </View>
  );
}

function Chip({ text }: { text: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.chip, { backgroundColor: colors.surfaceAlt }]}>
      <AppText variant="label">{text}</AppText>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Zakładka „Tekst”
// ---------------------------------------------------------------------------

function TextIntro({ act, text }: { act: LawAct; text: LawText | null }) {
  const { colors } = useTheme();
  const [all, setAll] = useState(false);
  // Źródło: z pobranego tekstu, a zanim go mamy – ze stanu w bazie albo z najnowszego TJ.
  const source =
    text ?? act.text ?? (act.tj_eli ? { source_kind: 'tj' as const, source_eli: act.tj_eli } : { source_kind: 'act' as const, source_eli: act.eli });
  const fromTj = source.source_kind === 'tj';
  const amendments = fromTj ? sortAmendmentsAfterTj(act.amendments_after_tj) : [];
  const shown = all ? amendments : amendments.slice(0, AMENDMENTS_SHOWN);
  const fetched = text?.fetched_at ?? act.text?.fetched_at ?? null;
  return (
    <View style={[styles.padded, styles.intro]}>
      <AppText variant="heading">Aktualny tekst</AppText>
      <AppText variant="body">
        Źródło: {lawTextSourceLabel(source, fromTj && source.source_eli === act.tj_eli ? act.tj_announcement_date : null)}
      </AppText>
      {fetched ? (
        <AppText variant="caption" muted>
          Pobrano: {formatDateTimePl(fetched)}
        </AppText>
      ) : null}
      {amendments.length > 0 ? (
        <View
          style={[styles.notice, { backgroundColor: colors.noticeBg, borderColor: colors.noticeBorder }]}
          accessibilityRole="summary"
        >
          <AppText variant="bodyStrong" color={colors.noticeText}>
            Zmiany po tekście jednolitym ({amendments.length})
          </AppText>
          <AppText variant="caption" color={colors.noticeText}>
            Tekst poniżej nie uwzględnia zmian wprowadzonych przez te akty (ISAP: „Nowelizacje po tekście
            jednolitym”). Część z nich może już obowiązywać.
          </AppText>
          {shown.map((a) => (
            <Link key={a.eli} href={actPath(a.eli)} asChild>
              <Pressable accessibilityRole="link" style={styles.amendment}>
                <AppText variant="bodyStrong" color={colors.primary}>
                  {eliDisplay(a.eli)}
                  {a.date ? (
                    <AppText variant="caption" color={colors.noticeText}>
                      {`  · akt z ${formatDatePl(a.date)} r.`}
                    </AppText>
                  ) : null}
                </AppText>
              </Pressable>
            </Link>
          ))}
          {amendments.length > AMENDMENTS_SHOWN ? (
            <Button
              label={all ? 'Pokaż mniej' : `Pokaż wszystkie (${amendments.length})`}
              onPress={() => setAll((v) => !v)}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function TextState({
  act,
  loading,
  error,
  result,
  onRetry,
}: {
  act: LawAct;
  loading: boolean;
  error: Error | null;
  result: LawTextResult | null;
  onRetry: () => void;
}) {
  const { colors } = useTheme();
  const eu = parseEuEli(act.eli);
  const place = eu ? 'EUR-Lex' : 'ISAP';
  const isap = act.isap_url ?? isapUrlFromEli(act.eli);
  const fallbackPdf = eliPdfUrl(act.tj_eli ?? act.eli);
  const links = (pdf: string | null) => (
    <View>
      {pdf ? <ExternalLink url={pdf} label={eu ? 'Plik PDF (EUR-Lex)' : 'Plik PDF (API Sejmu, ELI)'} /> : null}
      {eu ? <ExternalLink url={eurLexUrl(eu.celex)} label="Strona aktu w EUR-Lex" /> : null}
      {isap ? <ExternalLink url={isap} label="Tekst aktu w ISAP" /> : null}
    </View>
  );
  const box = [styles.box, { backgroundColor: colors.surface, borderColor: colors.border }];

  if (loading) {
    return (
      <View style={[styles.padded, styles.row]}>
        <ActivityIndicator color={colors.primary} />
        <AppText variant="caption" muted style={styles.flex}>
          Wczytywanie tekstu… Długie akty (np. kodeksy) mogą wczytywać się kilkanaście sekund.
        </AppText>
      </View>
    );
  }
  if (error) {
    return (
      <View style={[styles.padded, box]}>
        <AppText variant="bodyStrong">Nie udało się wczytać tekstu</AppText>
        <AppText variant="caption" muted>
          {error.message}
        </AppText>
        <Button label="Spróbuj ponownie" onPress={onRetry} />
        {links(fallbackPdf)}
      </View>
    );
  }
  if (result?.status === 'deferred') {
    return (
      <View style={[styles.padded, box]}>
        <AppText variant="bodyStrong">Tekst w przygotowaniu</AppText>
        <AppText variant="caption" muted>
          Plik tego aktu jest obszerny – odczytamy go {eu ? 'z EUR-Lex' : 'z Dziennika Ustaw'} zwykle w ciągu doby. Do tego
          czasu przeczytasz go w pliku PDF albo w {place}.
        </AppText>
        {links(result.pdf_url ?? fallbackPdf)}
      </View>
    );
  }
  if (result?.status === 'unavailable') {
    return (
      <View style={[styles.padded, box]}>
        <AppText variant="bodyStrong">Tekst niedostępny w aplikacji</AppText>
        <AppText variant="caption" muted>
          Nie udało się pobrać tekstu tego aktu{result.reason ? ` (${result.reason.replace(/\.$/, '')})` : ''}. Przeczytasz go w pliku PDF
          albo w {place}.
        </AppText>
        {links(result.pdf_url ?? fallbackPdf)}
      </View>
    );
  }
  return (
    <View style={[styles.padded, box]}>
      <AppText variant="body" muted>
        Plik aktu nie zawiera tekstu do odczytania (np. sam skan). Skorzystaj z pliku PDF.
      </AppText>
      {links(fallbackPdf)}
    </View>
  );
}

function TextLine({ line, query, current, focused }: { line: ActLine; query: string; current: boolean; focused: boolean }) {
  const { colors } = useTheme();
  const bg = current ? { backgroundColor: colors.noticeBg } : focused ? { backgroundColor: colors.surface } : null;
  const quote = line.quoted ? [styles.quote, { borderLeftColor: colors.border }] : null;
  const segments = lineSegments(line, query);
  const hitStyle = { backgroundColor: colors.noticeBorder, color: colors.text };
  const body = segments.map((s, k) => (
    <AppText key={k} variant={s.lead ? 'bodyStrong' : 'body'} style={s.hit ? hitStyle : undefined}>
      {s.text}
    </AppText>
  ));

  switch (line.kind) {
    case 'masthead':
      return (
        <View style={[styles.lineRow, bg]}>
          <AppText variant="caption" muted selectable style={styles.center}>
            {body}
          </AppText>
        </View>
      );
    case 'heading':
      return (
        <View style={[styles.lineRow, styles.headingRow, bg]}>
          <AppText variant="bodyStrong" selectable accessibilityRole="header" style={[styles.center, styles.heading]}>
            {body}
          </AppText>
        </View>
      );
    case 'articleTitle':
      return (
        <View style={[styles.lineRow, bg]}>
          <AppText variant="bodyStrong" selectable style={styles.line}>
            {body}
          </AppText>
        </View>
      );
    case 'title':
      return (
        <View style={[styles.lineRow, bg]}>
          <AppText variant="body" selectable style={styles.center}>
            {body}
          </AppText>
        </View>
      );
    case 'signature':
      return (
        <View style={[styles.lineRow, bg]}>
          <AppText variant="caption" muted selectable style={styles.signature}>
            {body}
          </AppText>
        </View>
      );
    default:
      return (
        <View style={[styles.lineRow, line.kind === 'article' && styles.articleRow, bg]}>
          <View style={quote}>
            <AppText variant="body" selectable style={[styles.line, { paddingLeft: line.indent * INDENT }]}>
              {body}
            </AppText>
          </View>
        </View>
      );
  }
}

function TextEnd({ text }: { text: LawText }) {
  const { colors } = useTheme();
  const eu = parseEuEli(text.source_eli);
  return (
    <View style={[styles.padded, styles.end]}>
      {text.footnotes.length > 0 ? (
        <View style={[styles.footnotes, { borderTopColor: colors.border }]}>
          <AppText variant="label" muted>
            Przypisy
          </AppText>
          {text.footnotes.map((f) => (
            <View key={`${f.label}:${f.page ?? ''}`} style={styles.footnote}>
              <AppText variant="caption" style={styles.footnoteMark}>
                {footnoteMark(f.label)}
              </AppText>
              <AppText variant="caption" selectable style={styles.flex}>
                {f.text}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
      <View style={styles.source}>
        <ExternalLink
          url={eu ? eurLexUrl(eu.celex) : text.source_url}
          label={eu ? `${lawTextSourceLabel(text).replace(/^./, (c) => c.toUpperCase())} – ${eu.celex}` : `${text.source_kind === 'tj' ? 'Tekst jednolity' : 'Tekst aktu'} ${eliDisplay(text.source_eli)} (${
            text.format === 'html' ? 'HTML' : 'PDF'
          }, API Sejmu, ELI)`}
        />
        {text.fetched_at ? (
          <AppText variant="caption" muted>
            Pobrano: {formatDateTimePl(text.fetched_at)}
          </AppText>
        ) : null}
        <AppText variant="caption" muted>
          {eu
            ? EU_TEXT_NOTE
            : text.format === 'pdf'
            ? 'Tekst odczytany automatycznie z pliku PDF. Tabele, wzory i grafiki mogą wyglądać inaczej niż w oryginale – wiążący jest tekst ogłoszony w Dzienniku Ustaw.'
            : 'Tekst z wersji HTML udostępnianej w API Sejmu (ELI). Tabele i grafiki mogą wyglądać inaczej niż w oryginale – wiążący jest tekst ogłoszony w Dzienniku Ustaw.'}
        </AppText>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Zakładka „Informacje”
// ---------------------------------------------------------------------------

function InfoTab({ act }: { act: LawAct }) {
  const { colors } = useTheme();
  const [allTk, setAllTk] = useState(false);
  const tk = allTk ? act.tk_rulings : act.tk_rulings.slice(0, TK_SHOWN);
  return (
    <View style={[styles.padded, styles.info]}>
      <Section title="Dane aktu">
        <Field label="Rodzaj" value={act.type} />
        <Field label="Status w ISAP" value={act.status} />
        <Field label="Data aktu" value={formatDatePl(act.announcement_date)} />
        <Field label="Ogłoszono w Dzienniku Ustaw" value={formatDatePl(act.promulgation_date)} />
        <Field label="Wejście w życie" value={formatDatePl(act.entry_into_force)} />
        <Field label="Adres publikacyjny" value={act.display_address} />
        <Field
          label="Najnowszy tekst jednolity"
          value={
            act.tj_eli
              ? `${act.tj_display ?? eliDisplay(act.tj_eli)}${act.tj_announcement_date ? ` (obwieszczenie z ${formatDatePl(act.tj_announcement_date)} r.)` : ''}`
              : null
          }
        />
        <Field label="Akty zmieniające (ISAP)" value={act.amending_count > 0 ? actsCountLabel(act.amending_count) : null} />
        <Field label="Hasła ISAP" value={act.keywords.join(', ')} />
      </Section>

      <Section
        title="Orzeczenia Trybunału Konstytucyjnego w Dz.U."
        subtitle="Wyroki TK dotyczące tego aktu ogłoszone w Dzienniku Ustaw (według ISAP)."
      >
        {act.tk_rulings.length === 0 ? (
          <AppText variant="body" muted>
            ISAP nie wskazuje orzeczeń TK dotyczących tego aktu.
          </AppText>
        ) : (
          <View>
            {tk.map((r) => (
              <Link key={r.eli} href={actPath(r.eli)} asChild>
                <Pressable accessibilityRole="link" style={styles.linkRow}>
                  <AppText variant="bodyStrong" color={colors.primary} style={styles.linkText}>
                    Orzeczenie TK – {eliDisplay(r.eli)} →
                  </AppText>
                </Pressable>
              </Link>
            ))}
            {act.tk_rulings.length > TK_SHOWN ? (
              <Button
                label={allTk ? 'Pokaż mniej' : `Pokaż wszystkie (${act.tk_rulings.length})`}
                onPress={() => setAllTk((v) => !v)}
              />
            ) : null}
          </View>
        )}
      </Section>

      <Section title={`Akty wykonawcze: ${formatCount(act.executive_count)}`}>
        <AppText variant="body" muted>
          {act.executive_count > 0
            ? 'Rozporządzenia i inne akty wydane na podstawie tego aktu (według ISAP). Pełna lista – na karcie aktu w ISAP.'
            : 'ISAP nie wskazuje aktów wykonawczych do tego aktu.'}
        </AppText>
      </Section>

      <Sources
        links={[
          { label: 'Karta aktu w ISAP', url: act.isap_url ?? isapUrlFromEli(act.eli) },
          { label: 'Dane w API ELI (Sejm)', url: act.source_url },
          {
            label: `Tekst jednolity ${act.tj_eli ? eliDisplay(act.tj_eli) : ''} w API ELI`,
            url: act.tj_eli ? `https://api.sejm.gov.pl/eli/acts/${act.tj_eli}` : null,
          },
        ]}
        fetchedAt={act.fetched_at}
        note={`Adres ELI: ${act.eli}`}
      />
    </View>
  );
}

/** Akt UE: dane z EUR-Lex (CELLAR); nie ma tu pól ISAP (hasła, akty wykonawcze, orzeczenia TK). */
function EuInfoTab({ act }: { act: LawAct }) {
  const eu = parseEuEli(act.eli)!;
  const tj = parseEuEli(act.tj_eli);
  const cases = act.eu_case_count ?? 0;
  return (
    <View style={[styles.padded, styles.info]}>
      <Section title="Dane aktu">
        <Field label="Rodzaj" value={act.type} />
        <Field label="Numer" value={act.display_address} />
        <Field label="Status w EUR-Lex" value={act.status} />
        <Field label="Data aktu" value={formatDatePl(act.announcement_date)} />
        <Field label="Wejście w życie" value={formatDatePl(act.entry_into_force)} />
        <Field label="Najnowsza wersja skonsolidowana" value={tj?.consolidated ? `z ${formatDatePl(tj.consolidated)} r.` : null} />
        <Field label="Orzeczenia TSUE (po polsku)" value={cases > 0 ? formatCount(cases) : null} />
        <Field label="Numer CELEX" value={eu.celex} />
      </Section>
      <Sources
        links={[
          { label: 'Strona aktu w EUR-Lex', url: eurLexUrl(eu.celex) },
          { label: 'Wersja skonsolidowana w EUR-Lex', url: tj ? eurLexUrl(tj.celex) : null },
          { label: 'Plik PDF z Dziennika Urzędowego UE', url: eliPdfUrl(act.eli) },
        ]}
        fetchedAt={act.fetched_at}
        note={EU_TEXT_NOTE}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { paddingBottom: spacing.xl * 2 },
  padded: { paddingHorizontal: spacing.lg },
  header: { gap: spacing.sm, paddingTop: spacing.lg, paddingBottom: spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: { borderRadius: radius.sm, paddingHorizontal: spacing.sm, paddingVertical: 3 },
  codeBox: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm, marginVertical: spacing.xs },
  bar: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tools: { gap: spacing.xs },
  toolsRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  artInput: { width: 72 },
  flex: { flex: 1 },
  intro: { gap: spacing.sm, paddingTop: spacing.lg, paddingBottom: spacing.md },
  notice: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.xs },
  amendment: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  box: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm, marginHorizontal: spacing.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  lineRow: { paddingHorizontal: spacing.lg, paddingVertical: spacing.xs },
  articleRow: { paddingTop: spacing.md },
  headingRow: { paddingTop: spacing.md },
  quote: { borderLeftWidth: 3, paddingLeft: spacing.md },
  line: { lineHeight: 25 },
  center: { textAlign: 'center' },
  heading: { letterSpacing: 0.5 },
  signature: { textAlign: 'right', fontStyle: 'italic' },
  end: { gap: spacing.md, paddingTop: spacing.lg },
  footnotes: { borderTopWidth: 1, paddingTop: spacing.md, gap: spacing.xs },
  footnote: { flexDirection: 'row', gap: spacing.xs },
  footnoteMark: { minWidth: 28 },
  source: { gap: 2 },
  info: { gap: spacing.xl, paddingTop: spacing.lg },
  tabBody: { paddingTop: spacing.lg, gap: spacing.lg },
  linkRow: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  linkText: { textDecorationLine: 'underline' },
});
