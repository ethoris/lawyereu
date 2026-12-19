// „O aplikacji”: zastrzeżenia, źródła danych, prywatność, „Usuń moje dane”, wersja.
// Brzmienie zastrzeżeń – stałe z src/lib/aboutTexts.ts (dosłownie z docs/teksty-zastrzezen.md, pilnuje tego test).

import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { useDataSource, useRepository, useSession } from '@/src/data/DataProvider';
import { ABOUT_CASE_LAW, ABOUT_DISCLAIMER, ABOUT_DISCLAIMER_TITLE, ABOUT_NEUTRALITY } from '@/src/lib/aboutTexts';
import { EU_TEXT_NOTE } from '@/src/lib/euLaw';
import { resolveAppInfo } from '@/src/lib/appInfo';
import { usePush } from '@/src/push/PushProvider';
import { Button } from '@/src/ui/Button';
import { confirmAsync } from '@/src/ui/confirm';
import { ExternalLink } from '@/src/ui/ExternalLink';
import { Section } from '@/src/ui/Section';
import { AppText } from '@/src/ui/Text';
import { radius, spacing, useTheme } from '@/src/ui/theme';

export default function AboutScreen() {
  const { colors } = useTheme();
  const { config } = useDataSource();
  const info = useMemo(
    () =>
      resolveAppInfo({
        extra: Constants.expoConfig?.extra as { privacyPolicyUrl?: unknown; contactEmail?: unknown } | undefined,
        env: {
          EXPO_PUBLIC_PRIVACY_POLICY_URL: process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL,
          EXPO_PUBLIC_CONTACT_EMAIL: process.env.EXPO_PUBLIC_CONTACT_EMAIL,
        },
        version: Constants.expoConfig?.version,
      }),
    [],
  );

  return (
    <ScrollView style={{ backgroundColor: colors.background }} contentContainerStyle={styles.content}>
      <View style={styles.block}>
        <AppText variant="title">Radar Przepisów</AppText>
        <AppText variant="body">
          <AppText variant="bodyStrong">Radar Przepisów</AppText> pokazuje, co zmienia się w polskim prawie: projekty
          ustaw w Sejmie, nowe akty w Dzienniku Ustaw oraz teksty obowiązujących aktów i kodeksów. Obejmuje też
          rozporządzenia i dyrektywy Unii Europejskiej.
        </AppText>
      </View>

      <View style={[styles.disclaimer, { backgroundColor: colors.noticeBg, borderColor: colors.noticeBorder }]}>
        <AppText variant="bodyStrong" color={colors.noticeText}>
          {ABOUT_DISCLAIMER_TITLE}
        </AppText>
        <AppText variant="body">{ABOUT_DISCLAIMER}</AppText>
      </View>

      <Section title="Źródła danych">
        <Bullet>Projekty ustaw i Dziennik Ustaw – API Sejmu RP (api.sejm.gov.pl), dane publiczne.</Bullet>
        <Bullet>Teksty aktów – Internetowy System Aktów Prawnych (isap.sejm.gov.pl).</Bullet>
        <Bullet>Orzeczenia – System Analizy Orzeczeń Sądowych (saos.org.pl).</Bullet>
        <Bullet>
          Prawo UE i orzeczenia Trybunału Sprawiedliwości UE – EUR-Lex, Urząd Publikacji Unii Europejskiej (© Unia Europejska).
        </Bullet>
        <AppText variant="body">
          Przy każdej informacji podajemy źródło i datę pobrania. Dane odświeżamy codziennie rano.
        </AppText>
        <View>
          <ExternalLink url="https://api.sejm.gov.pl" label="API Sejmu RP" />
          <ExternalLink url="https://isap.sejm.gov.pl" label="ISAP" />
          <ExternalLink url="https://www.saos.org.pl" label="SAOS" />
          <ExternalLink url="https://eur-lex.europa.eu/homepage.html?locale=pl" label="EUR-Lex" />
        </View>
      </Section>

      <Section title="Teksty prawa UE">
        <AppText variant="body">{EU_TEXT_NOTE}</AppText>
      </Section>

      <Section title="Neutralność">
        <AppText variant="body">{ABOUT_NEUTRALITY}</AppText>
      </Section>

      <Section title="Orzecznictwo">
        <AppText variant="body">{ABOUT_CASE_LAW}</AppText>
      </Section>

      <Section title="Prywatność">
        <AppText variant="body">Aplikacja nie wymaga konta.</AppText>
        {info.privacyPolicyUrl ? (
          <View>
            <ExternalLink url={info.privacyPolicyUrl} label="Polityka prywatności" />
            {info.privacyPolicyIsPlaceholder ? <PlaceholderNote /> : null}
          </View>
        ) : (
          <AppText variant="caption" muted>
            Polityka prywatności: adres zostanie podany przed publikacją aplikacji.
          </AppText>
        )}
        <DeleteMyData isMock={config.kind === 'mock'} />
      </Section>

      <Section title="Kontakt">
        {info.contactEmail ? (
          <View>
            <ExternalLink url={`mailto:${info.contactEmail}`} label={info.contactEmail} hint="Otwiera program pocztowy" />
            {info.contactIsPlaceholder ? <PlaceholderNote /> : null}
          </View>
        ) : (
          <AppText variant="caption" muted>
            Adres kontaktowy zostanie podany przed publikacją aplikacji.
          </AppText>
        )}
      </Section>

      <AppText variant="caption" muted>
        Wersja {info.version}
        {config.kind === 'mock' ? ' · dane przykładowe (bez serwera)' : ''}
      </AppText>
    </ScrollView>
  );
}

function Bullet({ children }: { children: string }) {
  return (
    <View style={styles.bullet}>
      <AppText variant="body" accessibilityElementsHidden importantForAccessibility="no">
        •
      </AppText>
      <AppText variant="body" style={styles.bulletText}>
        {children}
      </AppText>
    </View>
  );
}

function PlaceholderNote() {
  return (
    <AppText variant="caption" muted>
      Adres tymczasowy – do uzupełnienia przed publikacją.
    </AppText>
  );
}

/** „Usuń moje dane”: RPC delete_my_data → wylogowanie → nowa sesja anonimowa. */
function DeleteMyData({ isMock }: { isMock: boolean }) {
  const repo = useRepository();
  const { auth, resetSession } = useSession();
  const push = usePush();
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const run = async () => {
    const confirmed = await confirmAsync(
      'Usunąć Twoje dane?',
      'Usuniemy wybrane tematy, obserwowane akty i projekty, historię powiadomień i rejestrację powiadomień na tym urządzeniu. Tego nie da się cofnąć.',
      'Usuń',
    );
    if (!confirmed) return;
    setBusy(true);
    setResult(null);
    try {
      await repo.deleteMyData();
      await push.forgetLocal();
      await resetSession();
      setResult({ ok: true, text: 'Dane usunięte. Aplikacja działa dalej z nowym, pustym profilem.' });
    } catch (e) {
      setResult({ ok: false, text: `Nie udało się usunąć danych: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.delete}>
      <AppText variant="caption" muted>
        Zapisujemy tylko anonimowy identyfikator, wybrane tematy, obserwowane pozycje, historię powiadomień i token
        powiadomień tego urządzenia.{isMock ? ' W trybie danych przykładowych wszystko jest tylko w pamięci telefonu.' : ''}
      </AppText>
      <Button
        label="Usuń moje dane"
        variant="danger"
        busy={busy}
        disabled={auth !== 'signed-in'}
        onPress={() => void run()}
        accessibilityHint="Po potwierdzeniu usuwa wszystkie Twoje ustawienia z serwera"
      />
      {result ? (
        <AppText variant="caption" color={result.ok ? colors.success : colors.danger} accessibilityLiveRegion="polite">
          {result.text}
        </AppText>
      ) : null}
      {result?.ok ? <Button label="Wróć do Mojego radaru" onPress={() => router.replace('/')} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, gap: spacing.xl, paddingBottom: spacing.xl * 2 },
  block: { gap: spacing.sm },
  disclaimer: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  bullet: { flexDirection: 'row', gap: spacing.sm },
  bulletText: { flex: 1 },
  delete: { gap: spacing.sm },
});
