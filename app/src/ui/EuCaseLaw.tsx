// Orzeczenia Trybunału Sprawiedliwości UE i Sądu UE do aktu (RPC eu_case_law; dane z EUR-Lex / CELLAR, katalog
// odświeżany codziennie). Pokazujemy urzędowy nagłówek, strony i hasła oraz link do pełnego tekstu – bez komentarzy.

import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useDebouncedValue, usePagedList, type PagedState } from '../data/hooks';
import { EU_CASES_PAGE_SIZE, type Repository } from '../data/repository';
import type { EuCase } from '../data/types';
import { formatDatePl, formatDateTimePl } from '../lib/dates';
import { judgmentTypeLabel, judgmentsCountLabel } from '../lib/law';
import { Button } from './Button';
import { ExternalLink } from './ExternalLink';
import { SearchField } from './FilterChips';
import { AppText } from './Text';
import { radius, spacing, useTheme } from './theme';

export interface EuCasesState {
  phrase: string;
  setPhrase: (q: string) => void;
  total: number;
  list: PagedState<EuCase>;
}

/** Stan na poziomie ekranu (przełączanie zakładek nie gubi wyników); pobieramy dopiero po pierwszym otwarciu. */
export function useEuCases(repo: Repository, eli: string | null, open: boolean): EuCasesState {
  const [opened, setOpened] = useState(open);
  useEffect(() => {
    if (open) setOpened(true);
  }, [open]);
  const [phrase, setPhrase] = useState('');
  const [total, setTotal] = useState(0);
  const q = useDebouncedValue(phrase.replace(/\s+/g, ' ').trim(), 400);
  const list = usePagedList<EuCase>(
    async (page) => {
      if (!eli || !opened) return [];
      const r = await repo.listEuCases(eli, { q: q || null, ...page });
      setTotal(r.total);
      return r.items;
    },
    [repo, eli, opened, q],
    EU_CASES_PAGE_SIZE,
  );
  return { phrase, setPhrase, total, list };
}

export function EuCasesPanel({ state }: { state: EuCasesState }) {
  const { colors } = useTheme();
  const { list, total, phrase } = state;
  const fetchedAt = list.items[0]?.fetched_at ?? null;
  return (
    <View style={styles.panel}>
      <AppText variant="heading">Trybunał Sprawiedliwości UE</AppText>
      <AppText variant="caption" muted>
        Orzeczenia Trybunału Sprawiedliwości i Sądu UE, które według EUR-Lex dotyczą tego aktu – od najnowszych. Nagłówki
        i hasła są urzędowe.
      </AppText>
      <SearchField
        value={phrase}
        onChangeText={state.setPhrase}
        placeholder="Szukaj w hasłach, np. odpoczynek"
        accessibilityLabel="Szukaj w hasłach orzeczeń TSUE"
      />
      {list.loading ? (
        <View style={styles.row}>
          <ActivityIndicator color={colors.primary} />
          <AppText variant="caption" muted>
            Wczytywanie orzeczeń…
          </AppText>
        </View>
      ) : !list.error ? (
        <AppText variant="bodyStrong" accessibilityLiveRegion="polite">
          {list.items.length > 0
            ? `Znaleziono: ${judgmentsCountLabel(total)}`
            : phrase.trim()
              ? 'Brak orzeczeń TSUE z tymi słowami.'
              : 'W EUR-Lex nie ma orzeczeń TSUE po polsku dotyczących tego aktu.'}
        </AppText>
      ) : null}

      {list.items.map((c) => (
        <EuCaseCard key={c.celex} item={c} />
      ))}

      {list.error ? (
        <View style={styles.gap}>
          <AppText variant="body" muted>
            Nie udało się pobrać orzeczeń: {list.error.message}
          </AppText>
          <Button label="Spróbuj ponownie" onPress={list.refresh} />
        </View>
      ) : null}
      {!list.loading && !list.error && list.items.length < total ? (
        <Button
          label={list.loadingMore ? 'Wczytywanie…' : `Pokaż więcej (pokazano ${list.items.length})`}
          busy={list.loadingMore}
          onPress={list.loadMore}
        />
      ) : null}
      {fetchedAt ? (
        <AppText variant="caption" muted>
          Źródło: EUR-Lex, © Unia Europejska. Pobrano: {formatDateTimePl(fetchedAt)}.
        </AppText>
      ) : null}
    </View>
  );
}

function EuCaseCard({ item }: { item: EuCase }) {
  const { colors } = useTheme();
  const [all, setAll] = useState(false);
  return (
    <View style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }]}>
      <AppText variant="label" muted>
        {item.court}
      </AppText>
      <AppText variant="bodyStrong">
        {[item.case_number, item.parties?.replace(/\.$/, '')].filter(Boolean).join(' – ') || item.celex}
      </AppText>
      <AppText variant="caption" muted>
        {item.heading?.replace(/(?<! r)\.$/, '') ??
          [judgmentTypeLabel(item.judgment_type), formatDatePl(item.judgment_date)].filter(Boolean).join(' · ')}
      </AppText>
      {item.request ? (
        <AppText variant="caption" muted>
          {item.request}
        </AppText>
      ) : null}
      {item.keywords ? (
        <AppText
          variant="body"
          numberOfLines={all ? undefined : 6}
          onPress={() => setAll((v) => !v)}
          accessibilityHint={all ? 'Zwija hasła' : 'Pokazuje całość haseł'}
          style={[styles.quote, { borderLeftColor: colors.border }]}
        >
          {item.keywords}
        </AppText>
      ) : null}
      <ExternalLink url={item.source_url} label="Pełne orzeczenie w EUR-Lex" />
      {item.ecli ? (
        <AppText variant="caption" muted selectable>
          {item.ecli}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  gap: { gap: spacing.sm },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  quote: { borderLeftWidth: 3, paddingLeft: spacing.sm },
});
