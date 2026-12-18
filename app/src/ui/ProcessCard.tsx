import type { Process } from '../data/types';
import { formatDateTimePl } from '../lib/dates';
import { processPath, sejmProcessPageUrl } from '../lib/eli';
import { processDescriptionText } from '../lib/legislative';
import { Card } from './Card';
import { ExternalLink } from './ExternalLink';
import { ProcessStatusBadge, StepBar } from './StepBar';
import { AppText } from './Text';

/** Karta projektu ustawy w „W drodze”: tytuł, pasek etapów, status, skrócony opis projektu z Sejmu. */
export function ProcessCard({ process }: { process: Process }) {
  const description = processDescriptionText(process.description);
  return (
    <Card
      href={processPath(process.term, process.number)}
      accessibilityLabel={`Projekt: ${process.title}`}
      footer={<ExternalLink url={sejmProcessPageUrl(process.term, process.number)} label="Przebieg w Sejmie" />}
    >
      <AppText variant="label" muted>
        {[process.document_type, `druk nr ${process.number}`].filter(Boolean).join(' · ')}
      </AppText>
      <AppText variant="bodyStrong" numberOfLines={4}>
        {process.title}
      </AppText>
      <ProcessStatusBadge process={process} />
      <StepBar process={process} />
      {process.closed_outcome ? (
        <AppText variant="caption" muted>
          Wynik: {process.closed_outcome}
        </AppText>
      ) : null}
      {description ? (
        <AppText variant="caption" numberOfLines={3} accessibilityLabel={`Opis projektu (Sejm): ${description}`}>
          {description}
        </AppText>
      ) : null}
      {process.change_date ? (
        <AppText variant="caption" muted>
          Ostatnia zmiana w Sejmie: {formatDateTimePl(process.change_date)}
        </AppText>
      ) : null}
    </Card>
  );
}
