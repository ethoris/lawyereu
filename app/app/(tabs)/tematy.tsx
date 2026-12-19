// Tematy i powiadomienia: wybór tematów (user_topics), obserwowane akty i projekty, przełącznik powiadomień push.

import { Link, type Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { useRepository } from '@/src/data/DataProvider';
import { useAsync } from '@/src/data/hooks';
import { useUserPrefs } from '@/src/data/UserPrefs';
import type { WatchedAct, WatchedProcess } from '@/src/data/types';
import { actPath, eliDisplay, processPath } from '@/src/lib/eli';
import { lawActPath } from '@/src/lib/law';
import { codeByEli, codeScreenPath } from '@/src/lib/provisions';
import { pushStatusMessage } from '@/src/lib/push';
import { usePush } from '@/src/push/PushProvider';
import { Button } from '@/src/ui/Button';
import { Card } from '@/src/ui/Card';
import { Section } from '@/src/ui/Section';
import { MockDataBanner } from '@/src/ui/States';
import { ProcessStatusBadge } from '@/src/ui/StepBar';
import { SwitchRow } from '@/src/ui/SwitchRow';
import { AppText } from '@/src/ui/Text';
import { MIN_TOUCH, radius, spacing, useTheme } from '@/src/ui/theme';

export default function TematyScreen() {
  const repo = useRepository();
  const prefs = useUserPrefs();
  const { colors } = useTheme();
  const topics = useAsync(() => repo.listTopics(), [repo]);

  const refresh = () => {
    topics.refresh();
    prefs.reload();
  };

  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={topics.refreshing} onRefresh={refresh} />}
    >
      <MockDataBanner />

      {prefs.status === 'unavailable' ? (
        <Notice tone="danger">
          Nie udało się połączyć z serwerem, więc nie możemy zapisać Twoich tematów ani obserwowanych. Spróbuj ponownie
          później.
        </Notice>
      ) : null}
      {prefs.status === 'error' && prefs.error ? (
        <Notice tone="danger">
          Nie udało się wczytać ustawień: {prefs.error.message}
          {'\n'}
          <AppText variant="bodyStrong" color={colors.primary} onPress={prefs.reload} accessibilityRole="button">
            Spróbuj ponownie
          </AppText>
        </Notice>
      ) : null}

      <NotificationsSection />

      <Section title="Tematy" subtitle="Nowości z wybranych tematów pokażemy w Moim radarze i w powiadomieniach.">
        {topics.loading || prefs.status === 'loading' ? (
          <ActivityIndicator color={colors.primary} />
        ) : topics.error ? (
          <AppText variant="caption" color={colors.danger}>
            Nie udało się pobrać tematów: {topics.error.message}
          </AppText>
        ) : (
          <View style={[styles.group, { borderColor: colors.border, backgroundColor: colors.surface }]}>
            {(topics.data ?? []).map((t, i) => (
              <View key={t.slug} style={i > 0 ? [styles.divider, { borderTopColor: colors.border }] : undefined}>
                <TopicRow slug={t.slug} name={t.name} description={t.description} />
              </View>
            ))}
          </View>
        )}
      </Section>

      <WatchedSection />

      <Section title="Aplikacja">
        <NavRow href="/powiadomienia" label="Historia powiadomień" />
        <NavRow href="/o-aplikacji" label="O aplikacji, źródła i prywatność" />
      </Section>
    </ScrollView>
  );
}

function TopicRow({ slug, name, description }: { slug: string; name: string; description: string | null }) {
  const prefs = useUserPrefs();
  const { colors } = useTheme();
  const [error, setError] = useState<string | null>(null);
  const followed = prefs.topics.includes(slug);
  return (
    <View>
      <SwitchRow
        label={name}
        description={description}
        value={followed}
        disabled={prefs.status !== 'ready'}
        onValueChange={(on) => {
          setError(null);
          prefs.setTopicFollowed(slug, on).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
        }}
      />
      {error ? (
        <AppText variant="caption" color={colors.danger}>
          Nie udało się zapisać: {error}
        </AppText>
      ) : null}
    </View>
  );
}

function NotificationsSection() {
  const push = usePush();
  const { colors } = useTheme();
  const message = pushStatusMessage(push.status, push.detail);
  const isError = push.status === 'error' || push.status === 'denied' || push.status === 'no-session';
  return (
    <Section title="Powiadomienia">
      <View style={[styles.group, { borderColor: colors.border, backgroundColor: colors.surface }]}>
        <SwitchRow
          label="Powiadomienia push"
          description="O nowych aktach i etapach projektów z Twoich tematów, o obserwowanych pozycjach i dniu przed wejściem przepisów w życie. Najwyżej 3 dziennie, nie w nocy (21:00–7:00)."
          value={push.enabled}
          disabled={!push.supported || push.busy}
          onValueChange={(on) => void (on ? push.enable() : push.disable())}
        />
        {push.busy ? <ActivityIndicator color={colors.primary} /> : null}
        {message ? (
          <AppText variant="caption" color={isError ? colors.danger : colors.textMuted} accessibilityLiveRegion="polite">
            {message}
          </AppText>
        ) : null}
        {push.status === 'denied' ? (
          <Button label="Otwórz ustawienia telefonu" onPress={() => void Linking.openSettings()} />
        ) : null}
      </View>
    </Section>
  );
}

function WatchedSection() {
  const prefs = useUserPrefs();
  const { acts, processes } = prefs.watched;
  const empty = acts.length === 0 && processes.length === 0;
  return (
    <Section title="Obserwowane" subtitle="Akty i projekty, o których zmianach chcesz wiedzieć.">
      {prefs.status === 'loading' ? null : empty ? (
        <AppText variant="body" muted>
          Nic nie obserwujesz. Na ekranie aktu lub projektu ustawy użyj przycisku „Obserwuj”.
        </AppText>
      ) : (
        <View style={styles.items}>
          {processes.map((w) => (
            <WatchedProcessRow key={`p:${w.term}/${w.number}`} item={w} />
          ))}
          {acts.map((w) => (
            <WatchedActRow key={`a:${w.eli}`} item={w} />
          ))}
        </View>
      )}
    </Section>
  );
}

function WatchedActRow({ item }: { item: WatchedAct }) {
  const prefs = useUserPrefs();
  // Obserwowany kodeks (akt bazowy, którego zwykle nie ma w tabeli acts) → ekran kodeksu.
  const code = codeByEli(item.eli);
  const title = item.act?.title ?? code?.name ?? item.law?.subject;
  return (
    <Card
      href={code ? codeScreenPath(code.slug) : !item.act && item.law ? lawActPath(item.eli) : actPath(item.eli)}
      accessibilityLabel={`Obserwowany akt: ${title ?? eliDisplay(item.eli)}`}
      footer={
        <UnwatchButton label={`Przestań obserwować ${eliDisplay(item.eli)}`} onPress={() => prefs.setActWatched(item.eli, false)} />
      }
    >
      <AppText variant="label" muted>
        {[item.act?.type ?? item.law?.type, item.act?.display_address ?? item.law?.display_address ?? eliDisplay(item.eli)]
          .filter(Boolean)
          .join(' · ')}
      </AppText>
      <AppText variant="bodyStrong" numberOfLines={3}>
        {title ?? 'Akt jeszcze nie pobrany – szczegóły po odświeżeniu danych'}
      </AppText>
    </Card>
  );
}

function WatchedProcessRow({ item }: { item: WatchedProcess }) {
  const prefs = useUserPrefs();
  return (
    <Card
      href={processPath(item.term, item.number)}
      accessibilityLabel={`Obserwowany projekt: ${item.process?.title ?? `druk nr ${item.number}`}`}
      footer={
        <UnwatchButton
          label={`Przestań obserwować druk nr ${item.number}`}
          onPress={() => prefs.setProcessWatched(item.term, item.number, false)}
        />
      }
    >
      <AppText variant="label" muted>
        Projekt ustawy · druk nr {item.number}
      </AppText>
      <AppText variant="bodyStrong" numberOfLines={3}>
        {item.process?.title ?? `Druk nr ${item.number}`}
      </AppText>
      {item.process ? <ProcessStatusBadge process={item.process} /> : null}
    </Card>
  );
}

function UnwatchButton({ label, onPress }: { label: string; onPress: () => Promise<void> }) {
  const { colors } = useTheme();
  const [error, setError] = useState<string | null>(null);
  return (
    <View>
      <Pressable
        onPress={() => {
          setError(null);
          onPress().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
        }}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={({ pressed }) => [styles.unwatch, { opacity: pressed ? 0.6 : 1 }]}
      >
        <AppText variant="bodyStrong" color={colors.danger}>
          Przestań obserwować
        </AppText>
      </Pressable>
      {error ? (
        <AppText variant="caption" color={colors.danger}>
          Nie udało się: {error}
        </AppText>
      ) : null}
    </View>
  );
}

function NavRow({ href, label }: { href: Href; label: string }) {
  const { colors } = useTheme();
  // Link asChild (Slot) przyjmuje tylko spłaszczony obiekt stylu – funkcja ginie, tablica w dev rzuca błąd.
  return (
    <Link href={href} asChild>
      <Pressable
        accessibilityRole="link"
        style={StyleSheet.flatten([styles.navRow, { borderColor: colors.border, backgroundColor: colors.surface }])}
      >
        <AppText variant="bodyStrong" style={styles.navLabel}>
          {label}
        </AppText>
        <AppText variant="bodyStrong" color={colors.primary}>
          →
        </AppText>
      </Pressable>
    </Link>
  );
}

function Notice({ tone, children }: { tone: 'danger'; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.notice, { backgroundColor: colors.dangerBg, borderColor: colors.danger }]}>
      <AppText variant="caption" color={tone === 'danger' ? colors.text : undefined}>
        {children}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.xl * 2 },
  group: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, paddingHorizontal: spacing.lg, paddingVertical: spacing.xs, gap: spacing.xs },
  divider: { borderTopWidth: StyleSheet.hairlineWidth },
  items: { gap: spacing.md },
  unwatch: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  navRow: {
    minHeight: MIN_TOUCH + 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  navLabel: { flex: 1 },
  notice: { borderWidth: 1, borderRadius: radius.md, padding: spacing.md },
});
