// „Obserwuj” na ekranie aktu / projektu → user_watched_acts / user_watched_processes.

import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useUserPrefs } from '../data/UserPrefs';
import { Button } from './Button';
import { AppText } from './Text';
import { spacing, useTheme } from './theme';

type Target = { kind: 'act'; eli: string } | { kind: 'process'; term: number; number: string };

export function WatchButton(target: Target) {
  const prefs = useUserPrefs();
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const watched =
    target.kind === 'act' ? prefs.isActWatched(target.eli) : prefs.isProcessWatched(target.term, target.number);
  const unavailable = prefs.status === 'unavailable';

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      if (target.kind === 'act') await prefs.setActWatched(target.eli, !watched);
      else await prefs.setProcessWatched(target.term, target.number, !watched);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const what = target.kind === 'act' ? 'akt' : 'projekt';
  return (
    <View style={styles.box}>
      <Button
        label={watched ? 'Obserwujesz' : 'Obserwuj'}
        variant={watched ? 'secondary' : 'primary'}
        selected={watched}
        busy={busy}
        disabled={unavailable || prefs.status === 'loading'}
        onPress={() => void toggle()}
        accessibilityHint={
          watched
            ? `Przestaniesz obserwować ten ${what}`
            : `Ten ${what} pojawi się w Moim radarze; przy włączonych powiadomieniach dostaniesz informację o zmianach`
        }
      />
      {unavailable ? (
        <AppText variant="caption" muted>
          Obserwowanie wymaga połączenia z serwerem.
        </AppText>
      ) : null}
      {error ? (
        <AppText variant="caption" color={colors.danger} accessibilityLiveRegion="polite">
          Nie udało się zapisać: {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.xs },
});
