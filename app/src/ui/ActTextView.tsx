// „Tekst aktu” w szczegółach aktu: tekst odczytany z PDF (RPC act_text) – nagłówki i oznaczenia (Art., §, pkt)
// wyróżnione, przepisy nowelizowane w cudzysłowie z kreską z lewej, przypisy pod tekstem, długie teksty zwinięte.
// Brak tekstu w bazie → „Tekst aktu jest w przygotowaniu” + linki do ISAP i PDF. Działa też dla aktów spoza tabeli
// acts (np. akty zmieniające kodeksy) – RPC act_text szuka po samym ELI.

import { useMemo, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { useRepository } from '../data/DataProvider';
import { useAsync } from '../data/hooks';
import type { Act, ActText } from '../data/types';
import { actTextLines, collapsedLineCount, footnoteMark, pagesLabel, type ActLine } from '../lib/actText';
import { formatDateTimePl } from '../lib/dates';
import { eliPdfUrl, isapUrlFromEli } from '../lib/eli';
import { Button } from './Button';
import { ExternalLink } from './ExternalLink';
import { Section } from './Section';
import { AppText } from './Text';
import { radius, spacing, useTheme } from './theme';

/** Ile wierszy dokładamy po każdym „Pokaż dalej” (bardzo długie akty – setki stron). */
const STEP_LINES = 400;
const INDENT = 18;

/** Akt do pokazania tekstu: z tabeli acts albo sam ELI (isap_url = null – link do ISAP liczony z ELI). */
type ActRef = Pick<Act, 'eli' | 'isap_url'>;

export function ActTextSection({ act, outsideList = false }: { act: ActRef; outsideList?: boolean }) {
  const repo = useRepository();
  const state = useAsync(() => repo.getActText(act.eli), [repo, act.eli]);

  return (
    <Section title="Tekst aktu">
      {state.loading ? (
        <View style={styles.row}>
          <ActivityIndicator />
          <AppText variant="caption" muted>
            Wczytywanie tekstu aktu…
          </AppText>
        </View>
      ) : state.error ? (
        <View style={styles.gap}>
          <AppText variant="body" muted>
            Nie udało się wczytać tekstu aktu.
          </AppText>
          <Button label="Spróbuj ponownie" onPress={state.refresh} />
          <FallbackLinks act={act} />
        </View>
      ) : state.data ? (
        <ActTextBody text={state.data} />
      ) : (
        <Pending act={act} outsideList={outsideList} />
      )}
    </Section>
  );
}

function Pending({ act, outsideList }: { act: ActRef; outsideList: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <AppText variant="bodyStrong">{outsideList ? 'Nie mamy tekstu tego aktu' : 'Tekst aktu jest w przygotowaniu'}</AppText>
      <AppText variant="caption" muted>
        {outsideList
          ? 'Przeczytasz go w ISAP albo w pliku PDF z Dziennika Ustaw.'
          : 'Tekst pobieramy z Dziennika Ustaw zwykle w ciągu doby od ogłoszenia. Do tego czasu możesz go przeczytać w ISAP albo w pliku PDF.'}
      </AppText>
      <FallbackLinks act={act} />
    </View>
  );
}

function FallbackLinks({ act }: { act: ActRef }) {
  const isap = act.isap_url ?? isapUrlFromEli(act.eli);
  const pdf = eliPdfUrl(act.eli);
  return (
    <View>
      {isap ? <ExternalLink url={isap} label="Tekst aktu w ISAP" /> : null}
      {pdf ? <ExternalLink url={pdf} label="Plik PDF (API Sejmu, ELI)" /> : null}
    </View>
  );
}

/** Kolejne wiersze w cudzysłowie (brzmienie przepisu nowelizowanego) – jedna grupa z kreską z lewej. */
function groupLines(lines: readonly ActLine[]): { quoted: boolean; lines: ActLine[]; start: number }[] {
  const groups: { quoted: boolean; lines: ActLine[]; start: number }[] = [];
  lines.forEach((line, i) => {
    const last = groups[groups.length - 1];
    if (last && last.quoted === line.quoted) last.lines.push(line);
    else groups.push({ quoted: line.quoted, lines: [line], start: i });
  });
  return groups;
}

function ActTextBody({ text }: { text: ActText }) {
  const { colors } = useTheme();
  const lines = useMemo(() => actTextLines(text.clean_text), [text.clean_text]);
  const collapsed = useMemo(() => collapsedLineCount(lines), [lines]);
  const [shown, setShown] = useState(collapsed);
  const visible = Math.min(shown, lines.length);
  const groups = useMemo(() => groupLines(lines.slice(0, visible)), [lines, visible]);
  const remaining = lines.length - visible;
  const canCollapse = collapsed < lines.length && visible > collapsed;

  if (lines.length === 0) {
    return (
      <AppText variant="body" muted>
        Plik aktu nie zawiera tekstu do odczytania (np. sam skan). Skorzystaj z pliku PDF poniżej.
      </AppText>
    );
  }

  return (
    <View style={styles.gap}>
      <View style={styles.text}>
        {groups.map((g) =>
          g.quoted ? (
            <View key={g.start} style={[styles.quote, { borderLeftColor: colors.border }]}>
              {g.lines.map((line, j) => (
                <Line key={g.start + j} line={line} />
              ))}
            </View>
          ) : (
            g.lines.map((line, j) => <Line key={g.start + j} line={line} />)
          ),
        )}
      </View>

      {remaining > 0 ? (
        <View style={styles.gap}>
          {visible === collapsed ? (
            <AppText variant="caption" muted>
              Pokazano początek tekstu{text.page_count ? ` (cały akt ma ${pagesLabel(text.page_count)})` : ''}.
            </AppText>
          ) : null}
          <Button
            label={visible === collapsed ? 'Pokaż cały tekst' : `Pokaż dalej (pozostało ${remaining} akapitów)`}
            onPress={() => setShown((n) => (n === collapsed ? Math.max(n, STEP_LINES) : n + STEP_LINES))}
          />
        </View>
      ) : null}
      {canCollapse && remaining === 0 ? <Button label="Zwiń tekst" onPress={() => setShown(collapsed)} /> : null}

      {text.footnotes.length > 0 ? (
        <View style={[styles.footnotes, { borderTopColor: colors.border }]}>
          <AppText variant="label" muted>
            Przypisy
          </AppText>
          {text.footnotes.map((f) => (
            <View key={`${f.label}:${f.page}`} style={styles.footnote}>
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
        <ExternalLink url={text.source_url} label={`Plik PDF ${text.file_name} (API Sejmu, ELI)`} />
        <AppText variant="caption" muted>
          Plik pobrano: {formatDateTimePl(text.fetched_at)}
          {text.page_count ? ` · ${pagesLabel(text.page_count)}` : ''}
        </AppText>
        <AppText variant="caption" muted>
          Tekst odczytany automatycznie z pliku PDF. Tabele, wzory i grafiki mogą wyglądać inaczej niż w oryginale –
          wiążący jest tekst ogłoszony w Dzienniku Ustaw.
        </AppText>
      </View>
    </View>
  );
}

function Line({ line }: { line: ActLine }) {
  switch (line.kind) {
    case 'masthead':
      return (
        <AppText variant="caption" muted selectable style={styles.center}>
          {line.text}
        </AppText>
      );
    case 'heading':
      return (
        <AppText variant="bodyStrong" selectable accessibilityRole="header" style={[styles.center, styles.heading]}>
          {line.text}
        </AppText>
      );
    case 'title':
      return (
        <AppText variant="body" selectable style={styles.center}>
          {line.text}
        </AppText>
      );
    case 'signature':
      return (
        <AppText variant="caption" muted selectable style={styles.signature}>
          {line.text}
        </AppText>
      );
    default:
      return (
        <AppText
          variant="body"
          selectable
          style={[styles.line, line.kind === 'article' && styles.article, { paddingLeft: line.indent * INDENT }]}
        >
          {line.lead ? <AppText variant="bodyStrong">{`${line.lead} `}</AppText> : null}
          {line.text}
        </AppText>
      );
  }
}

const styles = StyleSheet.create({
  gap: { gap: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  box: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm },
  text: { gap: spacing.sm },
  quote: { borderLeftWidth: 3, paddingLeft: spacing.md, gap: spacing.sm },
  line: { lineHeight: 25 },
  article: { marginTop: spacing.sm },
  center: { textAlign: 'center' },
  heading: { marginTop: spacing.sm, letterSpacing: 0.5 },
  signature: { textAlign: 'right', fontStyle: 'italic', marginTop: spacing.sm },
  footnotes: { borderTopWidth: 1, paddingTop: spacing.md, gap: spacing.xs },
  footnote: { flexDirection: 'row', gap: spacing.xs },
  footnoteMark: { minWidth: 24 },
  flex: { flex: 1 },
  source: { gap: 2 },
});
