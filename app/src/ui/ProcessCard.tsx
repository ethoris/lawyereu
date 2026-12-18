import type { Process } from '../data/types';
import { formatDateTimePl } from '../lib/dates';
import { processPath, sejmProcessPageUrl } from '../lib/eli';
import { AiSummaryPreview } from './AiSummary';
import { Card } from './Card';
import { ExternalLink } from './ExternalLink';
import { ProcessStatusBadge, StepBar } from './StepBar';
import { AppText } from './Text';

/** Karta projektu ustawy w „W drodze”: tytuł, pasek etapów, status, streszczenie AI. */
export function ProcessCard({ process }: { process: Process }) {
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
      <AiSummaryPreview summary={process.summary_ai} subject="bill" />
      {process.change_date ? (
        <AppText variant="caption" muted>
          Ostatnia zmiana w Sejmie: {formatDateTimePl(process.change_date)}
        </AppText>
      ) : null}
    </Card>
  );
}
