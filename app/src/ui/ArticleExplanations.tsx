// Warstwy objaśnień z bazy: „Oficjalne objaśnienia” (link + tytuł + jedno zdanie) i „Orzecznictwo” (SAOS).
// Orzeczeń nie chroni prawo autorskie (art. 4 pr. aut.) – pokazujemy krótki fragment z odwołaniem do przepisu.

import { StyleSheet, View } from 'react-native';

import type { CodeExplanation } from '../data/types';
import { formatDatePl, formatDateTimePl } from '../lib/dates';
import { pathToCitation } from '../lib/provisions';
import { ExternalLink } from './ExternalLink';
import { AppText } from './Text';
import { radius, spacing, useTheme } from './theme';

const JUDGMENT_TYPES: Record<string, string> = {
  SENTENCE: 'Wyrok',
  DECISION: 'Postanowienie',
  RESOLUTION: 'Uchwała',
  REASONS: 'Uzasadnienie',
  REGULATION: 'Zarządzenie',
};

export function CaseLawList({ items }: { items: readonly CodeExplanation[] }) {
  const { colors } = useTheme();
  if (items.length === 0) {
    return (
      <AppText variant="body" muted>
        Nie mamy jeszcze orzeczeń powołujących ten artykuł. Orzeczenia pobieramy z SAOS dla wybranych artykułów.
      </AppText>
    );
  }
  const fetched = items.map((i) => i.generated_at).sort().pop() ?? null;
  return (
    <View style={styles.list}>
      {items.map((item) => {
        const d = item.details ?? {};
        const type = (d.judgment_type && JUDGMENT_TYPES[d.judgment_type]) || item.title?.split(' – ')[0] || 'Orzeczenie';
        const cases = d.case_numbers?.join(', ');
        const refs = (d.referenced_paths ?? []).map(pathToCitation);
        return (
          <View key={item.id} style={[styles.item, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            <AppText variant="bodyStrong">
              {type}
              {d.court ? ` – ${d.court}` : ''}
            </AppText>
            <AppText variant="caption" muted>
              {[d.judgment_date ? formatDatePl(d.judgment_date) : null, cases ? `sygn. ${cases}` : null]
                .filter(Boolean)
                .join(' · ') || item.title}
            </AppText>
            {refs.length > 0 ? (
              <AppText variant="caption" muted>
                Powołuje: {refs.join(', ')}
              </AppText>
            ) : null}
            {item.content ? (
              <AppText variant="body" selectable style={[styles.quote, { borderLeftColor: colors.border }]}>
                {item.content}
              </AppText>
            ) : null}
            {item.source_url ? <ExternalLink url={item.source_url} label="Orzeczenie w SAOS" /> : null}
          </View>
        );
      })}
      <AppText variant="caption" muted>
        Źródło: System Analizy Orzeczeń Sądowych (saos.org.pl). Orzeczenia dobrane automatycznie – przywołują ten
        artykuł. Pobrano: {formatDateTimePl(fetched)}.
      </AppText>
    </View>
  );
}

export function OfficialExplanationsList({ items }: { items: readonly CodeExplanation[] }) {
  const { colors } = useTheme();
  if (items.length === 0) {
    return (
      <AppText variant="body" muted>
        Brak oficjalnych objaśnień do tego artykułu. Gdy urzędy (np. Państwowa Inspekcja Pracy, ministerstwa, Rzecznik
        Praw Obywatelskich) opublikują materiały na jego temat, pokażemy tu link do nich.
      </AppText>
    );
  }
  return (
    <View style={styles.list}>
      {items.map((item) => (
        <View key={item.id} style={[styles.item, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          {item.details?.publisher ? (
            <AppText variant="label" muted>
              {item.details.publisher}
            </AppText>
          ) : null}
          {item.title ? <AppText variant="bodyStrong">{item.title}</AppText> : null}
          {item.content ? <AppText variant="body">„{item.content}”</AppText> : null}
          <AppText variant="caption" muted>
            Dotyczy: {pathToCitation(item.path)} · link sprawdzony{' '}
            {formatDatePl((item.details?.checked_at ?? item.generated_at).slice(0, 10))}
          </AppText>
          {item.source_url ? <ExternalLink url={item.source_url} label="Otwórz materiał urzędowy" /> : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.md },
  item: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  quote: { borderLeftWidth: 3, paddingLeft: spacing.sm, fontStyle: 'italic' },
});
