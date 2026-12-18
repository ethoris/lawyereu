// Zmiany kodeksu po tekście jednolitym: ramka nad artykułem („Zmiana w drodze …”) i sekcja w spisie treści
// („Zmiany po tekście jednolitym (N)”). Dane z RPC code_amendments; opisy z lib/amendments.

import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { CodeAmendment } from '../data/types';
import {
  articleAmendmentNotice,
  articleCitation,
  articlePathOfNumber,
  amendedArticlesSummary,
  groupAmendedArticles,
  isLinkableArticle,
  STAGED_ENTRY_NOTE,
  unresolvedAmendmentText,
  type ArticleAmendment,
} from '../lib/amendments';
import { entryCountdown } from '../lib/countdown';
import { formatDateTimePl, type IsoDate } from '../lib/dates';
import { actPath, eliDisplay, isapUrlFromEli } from '../lib/eli';
import { provisionScreenPath } from '../lib/provisions';
import { Button } from './Button';
import { Card } from './Card';
import { ExternalLink } from './ExternalLink';
import { AppText } from './Text';
import { MIN_TOUCH, radius, spacing, useTheme } from './theme';

/** Ile aktów w spisie treści pokazujemy przed „Pokaż wszystkie”. */
const COLLAPSED_COUNT = 3;

/** Link wewnątrz aplikacji (tekst w kolorze linku, obszar dotyku ≥ 44 pt). */
function InternalLink({ href, label, a11yLabel }: { href: Href; label: string; a11yLabel?: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push(href)}
      accessibilityRole="link"
      accessibilityLabel={a11yLabel ?? label}
      hitSlop={4}
      style={({ pressed }) => [styles.link, { opacity: pressed ? 0.6 : 1 }]}
    >
      <AppText variant="bodyStrong" color={colors.primary} style={styles.underline}>
        {label} →
      </AppText>
    </Pressable>
  );
}

// ---------------------------------------------------------------------------
// Ekran artykułu
// ---------------------------------------------------------------------------

/** Ramki nad tekstem artykułu – po jednej na każdy akt, który go zmienia (kolejność: wg daty wejścia w życie). */
export function ArticleAmendmentNotices({
  items,
  today,
  tjAddress,
}: {
  items: readonly ArticleAmendment[];
  today: IsoDate;
  /** Adres tekstu jednolitego, z którego jest tekst artykułu („Dz.U. 2026 poz. 1245”). */
  tjAddress: string | null;
}) {
  const { colors } = useTheme();
  if (items.length === 0) return null;
  return (
    <View style={styles.notices}>
      {items.map((item) => {
        const notice = articleAmendmentNotice(item, today, tjAddress);
        const eli = item.amendment.act_eli;
        const isap = isapUrlFromEli(eli);
        return (
          <View
            key={`${eli}:${item.op}`}
            style={[styles.notice, { backgroundColor: colors.noticeBg, borderColor: colors.noticeBorder }]}
          >
            <View accessible accessibilityLabel={`${notice.title}. ${notice.text}`}>
              <AppText variant="bodyStrong" color={colors.noticeText}>
                {notice.title}
              </AppText>
              <AppText variant="body">{notice.text}</AppText>
            </View>
            <View style={styles.links}>
              <InternalLink
                href={actPath(eli)}
                label={`Akt zmieniający: ${eliDisplay(eli)}`}
                a11yLabel={`Otwórz akt zmieniający ${eliDisplay(eli)}`}
              />
              {isap ? <ExternalLink url={isap} label="Akt w ISAP" /> : null}
            </View>
          </View>
        );
      })}
      <AppText variant="caption" muted>
        {STAGED_ENTRY_NOTE}
      </AppText>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Spis treści kodeksu
// ---------------------------------------------------------------------------

/**
 * Sekcja „Zmiany po tekście jednolitym (N)” nad spisem treści. articleExists – czy artykuł jest w spisie
 * (linki tylko do istniejących). error – nie udało się pobrać listy (spis treści działa dalej).
 */
export function CodeAmendmentsSection({
  slug,
  amendments,
  loading,
  error,
  onRetry,
  articleExists,
  today,
}: {
  slug: string;
  amendments: readonly CodeAmendment[] | null;
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
  articleExists: (articlePath: string) => boolean;
  today: IsoDate;
}) {
  const { colors } = useTheme();
  const [showAll, setShowAll] = useState(false);

  if (loading) {
    return (
      <AppText variant="caption" muted>
        Sprawdzam zmiany po tekście jednolitym…
      </AppText>
    );
  }
  if (error) {
    return (
      <View style={styles.section}>
        <AppText variant="caption" muted>
          Nie udało się sprawdzić zmian po tekście jednolitym ({error.message}).
        </AppText>
        <Button label="Spróbuj ponownie" onPress={onRetry} />
      </View>
    );
  }
  const list = amendments ?? [];
  if (list.length === 0) return null;

  const visible = showAll ? list : list.slice(0, COLLAPSED_COUNT);
  const fetchedAt = list.map((a) => a.fetched_at).sort().at(-1) ?? null;

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <AppText variant="heading">Zmiany po tekście jednolitym ({list.length})</AppText>
        <AppText variant="caption" muted>
          Akty ogłoszone po tekście jednolitym, których zmian nie ma jeszcze w tekście poniżej – część może już
          obowiązywać. Artykuły objęte zmianą są oznaczone w spisie treści.
        </AppText>
      </View>
      {visible.map((a) => (
        <AmendmentCard key={a.act_eli} slug={slug} amendment={a} articleExists={articleExists} today={today} />
      ))}
      {list.length > COLLAPSED_COUNT ? (
        <Button
          label={showAll ? 'Pokaż mniej' : `Pokaż wszystkie (${list.length})`}
          onPress={() => setShowAll((v) => !v)}
          accessibilityHint={showAll ? 'Zwija listę zmian' : 'Rozwija pełną listę zmian'}
        />
      ) : null}
      <AppText variant="caption" muted>
        Źródło listy: ISAP – nowelizacje po tekście jednolitym. Zmieniane artykuły rozpoznano automatycznie z tekstu
        aktu zmieniającego – w razie wątpliwości sprawdź akt.
        {fetchedAt ? ` Pobrano: ${formatDateTimePl(fetchedAt)}.` : ''}
      </AppText>
      <View style={[styles.divider, { backgroundColor: colors.border }]} />
    </View>
  );
}

function AmendmentCard({
  slug,
  amendment,
  articleExists,
  today,
}: {
  slug: string;
  amendment: CodeAmendment;
  articleExists: (articlePath: string) => boolean;
  today: IsoDate;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const entry = entryCountdown(amendment.entry_into_force, today);
  const unresolved = unresolvedAmendmentText(amendment);
  const summary = amendedArticlesSummary(amendment.articles);
  const address = eliDisplay(amendment.act_eli);
  const isap = isapUrlFromEli(amendment.act_eli);

  return (
    <Card
      href={actPath(amendment.act_eli)}
      accessibilityLabel={`${address}. ${amendment.act_title}. ${entry.sentence}.${summary ? ` Artykuły: ${summary}.` : ''}`}
      footer={
        <View style={styles.footer}>
          {unresolved ? (
            <AppText variant="caption" color={colors.warning}>
              {unresolved}
            </AppText>
          ) : (
            groupAmendedArticles(amendment.articles).map((g) => (
              <View key={g.op} style={styles.group}>
                <AppText variant="label" muted style={styles.verb}>
                  {g.verb}
                </AppText>
                {g.articles.map((a) => {
                  const label = articleCitation(a.article);
                  return isLinkableArticle(a, articleExists) ? (
                    <Pressable
                      key={a.article}
                      onPress={() => router.push(provisionScreenPath(slug, articlePathOfNumber(a.article)))}
                      accessibilityRole="link"
                      accessibilityLabel={`${label} – ${g.verb}`}
                      accessibilityHint="Otwiera artykuł w obecnym brzmieniu"
                      style={({ pressed }) => [
                        styles.chip,
                        { borderColor: colors.primary, backgroundColor: pressed ? colors.surfaceAlt : colors.background },
                      ]}
                    >
                      <AppText variant="label" color={colors.primary}>
                        {label}
                      </AppText>
                    </Pressable>
                  ) : (
                    <View
                      key={a.article}
                      style={[styles.chip, { borderColor: colors.border }]}
                      accessible
                      accessibilityLabel={`${label} – ${g.verb}${a.op === 'add' ? ' (nowy artykuł)' : ''}`}
                    >
                      <AppText variant="label">{label}</AppText>
                    </View>
                  );
                })}
              </View>
            ))
          )}
          {isap ? <ExternalLink url={isap} label="Akt w ISAP" /> : null}
        </View>
      }
    >
      <AppText variant="label" muted>
        {address}
      </AppText>
      <AppText variant="bodyStrong">{amendment.act_title}</AppText>
      <AppText variant="caption" color={entry.state === 'future' || entry.state === 'today' ? colors.warning : colors.textMuted}>
        {entry.sentence}
      </AppText>
    </Card>
  );
}

const styles = StyleSheet.create({
  notices: { gap: spacing.md },
  notice: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md, gap: spacing.sm },
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg },
  link: { minHeight: MIN_TOUCH, justifyContent: 'center', paddingVertical: spacing.xs },
  underline: { textDecorationLine: 'underline' },
  section: { gap: spacing.md, paddingTop: spacing.sm },
  sectionHeader: { gap: 2 },
  footer: { gap: spacing.sm },
  group: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  verb: { minWidth: 56 },
  chip: {
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderRadius: radius.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  divider: { height: StyleSheet.hairlineWidth, marginTop: spacing.sm },
});
