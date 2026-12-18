import { StyleSheet, View } from 'react-native';

import { useTopicNames } from '../data/topicNames';
import type { Act } from '../data/types';
import { formatDatePl, type IsoDate } from '../lib/dates';
import { actPath, eliDisplay } from '../lib/eli';
import { nextEntryEvent } from '../lib/entries';
import { cardTags } from '../lib/tags';
import { Card } from './Card';
import { EntryLine } from './Countdown';
import { ExternalLink } from './ExternalLink';
import { TagRow } from './Tags';
import { AppText } from './Text';
import { spacing } from './theme';

/** Karta aktu w „Weszło”: typ, tytuł, wejście w życie z licznikiem, tematy i słowa kluczowe ISAP, link do ISAP. */
export function ActCard({ act, today }: { act: Act; today: IsoDate }) {
  const topicNames = useTopicNames();
  const tags = cardTags(act.topics, act.keywords, topicNames);
  const address = act.display_address ?? eliDisplay(act.eli);
  const next = nextEntryEvent(act, today);
  // Akt już obowiązuje, ale ma etap w przyszłości → pokazujemy też ten etap.
  const stagedAhead = next && next.provisions !== null && act.entry_into_force !== next.date ? next : null;
  return (
    <Card
      href={actPath(act.eli)}
      accessibilityLabel={`${act.type ?? 'Akt'}: ${act.title}`}
      footer={act.isap_url ? <ExternalLink url={act.isap_url} label="Tekst w ISAP" /> : null}
    >
      <AppText variant="label" muted>
        {[act.type, address, act.promulgation_date ? `ogłoszono ${formatDatePl(act.promulgation_date)}` : null]
          .filter(Boolean)
          .join(' · ')}
      </AppText>
      <AppText variant="bodyStrong" numberOfLines={4}>
        {act.title}
      </AppText>
      <View style={styles.entries}>
        <EntryLine date={act.entry_into_force} today={today} emptyText="Brak daty wejścia w życie w ISAP" />
        {stagedAhead ? <EntryLine date={stagedAhead.date} today={today} provisions={stagedAhead.provisions} /> : null}
      </View>
      <TagRow tags={tags} />
    </Card>
  );
}

const styles = StyleSheet.create({
  entries: { gap: spacing.xs },
});
