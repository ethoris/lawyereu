// Orzecznictwo aktu z SAOS (funkcja law-case-law): filtr sądu, fraza, „Pokaż więcej”, łączna liczba, źródło.
// Orzeczeń nie chroni prawo autorskie (art. 4 pr. aut.) – pokazujemy fragment i link do pełnego tekstu w SAOS.
// Stan trzymamy w hooku na poziomie ekranu, żeby przełączanie zakładek nie gubiło wyników.

import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useDebouncedValue } from '../data/hooks';
import type { Repository } from '../data/repository';
import type { LawCaseLawItem, LawCaseLawPage, SaosCourtType } from '../data/types';
import { formatDatePl, formatDateTimePl } from '../lib/dates';
import { COURT_FILTERS, courtTypeLabel, judgmentTypeLabel, judgmentsCountLabel } from '../lib/law';
import { Button } from './Button';
import { ExternalLink } from './ExternalLink';
import { FilterChips, SearchField } from './FilterChips';
import { AppText } from './Text';

/** Centralna Baza Orzeczeń Sądów Administracyjnych – bez API, więc tylko link (data/sources.md, „CBOSA”). */
export const CBOSA_SEARCH_URL = 'https://orzeczenia.nsa.gov.pl/cbo/query';
import { radius, spacing, useTheme } from './theme';

type CourtKey = SaosCourtType | 'ALL';

export interface CaseLawState {
  court: CourtKey;
  setCourt: (c: CourtKey) => void;
  phrase: string;
  setPhrase: (q: string) => void;
  /** Pobrane strony (pierwsza + „Pokaż więcej”). */
  pages: LawCaseLawPage[];
  loading: boolean;
  loadingMore: boolean;
  error: Error | null;
  loadMore: () => void;
  retry: () => void;
  /** Nazwa aktu do podpowiedzi przy linku do CBOSA (opcjonalna). */
  actName?: string | null;
  /** Akt UE: numer, po którym SAOS szuka w treści orzeczeń (np. „561/2006”). */
  euNumber?: string | null;
}

/** Orzeczenia pobieramy dopiero po otwarciu zakładki (`enabled`) – każde zapytanie to wywołanie SAOS. */
/** `initialPhrase` – fraza na start (np. „art. 22” na ekranie artykułu kodeksu); użytkownik może ją zmienić. */
export function useLawCaseLaw(repo: Repository, eli: string | null, enabled: boolean, initialPhrase = ''): CaseLawState {
  const [court, setCourt] = useState<CourtKey>('ALL');
  const [phrase, setPhrase] = useState(initialPhrase);
  const q = useDebouncedValue(phrase.replace(/\s+/g, ' ').trim(), 500);
  const [pages, setPages] = useState<LawCaseLawPage[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [tick, setTick] = useState(0);
  const generation = useRef(0);
  const loadedKey = useRef<string | null>(null);
  const key = `${eli}|${court}|${q}|${tick}`;

  useEffect(() => {
    if (!enabled || !eli || loadedKey.current === key) return;
    loadedKey.current = key;
    const gen = ++generation.current;
    setLoading(true);
    setError(null);
    setPages([]);
    repo
      .listLawCaseLaw(eli, { court: court === 'ALL' ? null : court, q: q || null, page: 0 })
      .then((p) => {
        if (gen === generation.current) setPages([p]);
      })
      .catch((e: unknown) => {
        if (gen === generation.current) setError(e instanceof Error ? e : new Error(String(e)));
      })
      .finally(() => {
        if (gen === generation.current) setLoading(false);
      });
  }, [enabled, eli, key, repo, court, q]);

  const loadMore = useCallback(() => {
    const last = pages[pages.length - 1];
    if (!eli || !last || loading || loadingMore) return;
    const gen = generation.current;
    setLoadingMore(true);
    setError(null);
    repo
      .listLawCaseLaw(eli, { court: court === 'ALL' ? null : court, q: q || null, page: last.page + 1 })
      .then((p) => {
        if (gen === generation.current) setPages((prev) => [...prev, p]);
      })
      .catch((e: unknown) => {
        if (gen === generation.current) setError(e instanceof Error ? e : new Error(String(e)));
      })
      .finally(() => {
        if (gen === generation.current) setLoadingMore(false);
      });
  }, [eli, pages, loading, loadingMore, repo, court, q]);

  const retry = useCallback(() => {
    if (pages.length > 0) loadMore();
    else setTick((t) => t + 1);
  }, [pages.length, loadMore]);

  return { court, setCourt, phrase, setPhrase, pages, loading, loadingMore, error, loadMore, retry };
}

const COURT_OPTIONS = COURT_FILTERS.map((c) => ({ key: (c.court ?? 'ALL') as CourtKey, label: c.label }));

export function CaseLawPanel({ state }: { state: CaseLawState }) {
  const { colors } = useTheme();
  const items = state.pages.flatMap((p) => p.items);
  const first = state.pages[0];
  const last = state.pages[state.pages.length - 1];
  const total = first?.total ?? 0;
  const hasMore = Boolean(last && items.length < total && last.items.length >= last.page_size);

  return (
    <View style={styles.panel}>
      <AppText variant="heading">{state.euNumber ? 'Sądy polskie' : 'Orzecznictwo'}</AppText>
      <AppText variant="caption" muted>
        {state.euNumber
          ? `Orzeczenia polskich sądów, w których treści jest „${state.euNumber}”`
          : 'Orzeczenia sądów powołujące ten akt'}{' '}
        – z Systemu Analizy Orzeczeń Sądowych (SAOS), od najnowszych. SAOS nie
        obejmuje orzeczeń sądów administracyjnych (NSA, WSA).
      </AppText>
      <ExternalLink
        url={CBOSA_SEARCH_URL}
        label={`Orzeczenia NSA i WSA – wyszukiwarka CBOSA${
          state.euNumber
            ? ` (w polu „Szukane słowa” wpisz: ${state.euNumber})`
            : state.actName
              ? ` (w polu „Powołane przepisy” wpisz: ${state.actName})`
              : ''
        }`}
      />
      <FilterChips options={COURT_OPTIONS} value={state.court} onChange={state.setCourt} accessibilityLabel="Sąd" inset={0} />
      <SearchField
        value={state.phrase}
        onChangeText={state.setPhrase}
        placeholder="Fraza w treści, np. art. 10"
        accessibilityLabel="Szukaj frazy w treści orzeczeń"
      />

      {state.loading ? (
        <View style={styles.row}>
          <ActivityIndicator color={colors.primary} />
          <AppText variant="caption" muted>
            Wyszukiwanie w SAOS…
          </AppText>
        </View>
      ) : first ? (
        <AppText variant="bodyStrong" accessibilityLiveRegion="polite">
          {total > 0
            ? `Znaleziono: ${judgmentsCountLabel(total)}`
            : state.court === 'ALL' && !state.phrase.trim()
              ? 'W SAOS nie ma orzeczeń powołujących ten akt.'
              : 'Brak orzeczeń przy tych filtrach.'}
        </AppText>
      ) : null}

      {items.map((item) => (
        <CaseLawCard key={item.id} item={item} />
      ))}

      {state.error ? (
        <View style={styles.gap}>
          <AppText variant="body" muted>
            Nie udało się pobrać orzeczeń: {state.error.message}
          </AppText>
          <Button label="Spróbuj ponownie" onPress={state.retry} />
        </View>
      ) : null}

      {hasMore && !state.error ? (
        <Button
          label={state.loadingMore ? 'Wczytywanie…' : `Pokaż więcej (pokazano ${items.length})`}
          busy={state.loadingMore}
          onPress={state.loadMore}
        />
      ) : null}

      {first ? (
        <View style={styles.source}>
          <AppText variant="caption" muted>
            Źródło: System Analizy Orzeczeń Sądowych (saos.org.pl). Fragmenty i dane orzeczeń – bez zmian, bez
            komentarzy. Pobrano: {formatDateTimePl(first.fetched_at)}.
          </AppText>
          <ExternalLink url={first.source_url} label="Zapytanie w SAOS" />
        </View>
      ) : null}
    </View>
  );
}

function CaseLawCard({ item }: { item: LawCaseLawItem }) {
  const { colors } = useTheme();
  const cases = item.case_numbers.join(', ');
  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
      <AppText variant="label" muted>
        {courtTypeLabel(item.court_type)}
      </AppText>
      <AppText variant="bodyStrong">{item.court_name}</AppText>
      <AppText variant="caption" muted>
        {[judgmentTypeLabel(item.judgment_type), formatDatePl(item.judgment_date), cases ? `sygn. ${cases}` : null]
          .filter(Boolean)
          .join(' · ')}
      </AppText>
      {item.keywords.length > 0 ? (
        <AppText variant="caption" muted>
          Hasła: {item.keywords.join(', ')}
        </AppText>
      ) : null}
      {item.fragment ? (
        <AppText variant="body" selectable style={[styles.quote, { borderLeftColor: colors.border }]}>
          {item.fragment}
        </AppText>
      ) : null}
      <ExternalLink url={item.url} label="Pełne orzeczenie w SAOS" />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  gap: { gap: spacing.sm },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  quote: { borderLeftWidth: 3, paddingLeft: spacing.sm, fontStyle: 'italic' },
  source: { gap: 2 },
});
