import type { WrappedResponse } from '@sudosos/api';
import { StoryDeck } from '@sudosos/ui';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { TONE_CLASSES } from '../../../components/wrapped/wrapped-art';
import { cardIndex } from '../hooks/card-search.pure';
import { useStoryDeckLabels } from '../hooks/useStoryDeckLabels';
import type { WrappedPageData } from '../hooks/useWrappedPage';
import { buildDeck, shareFacts } from '../hooks/wrapped.pure';
import { LoadingCard, MessageCard, STATE_LOOKS, type MessageKind } from './StateCard';
import { WrappedDeck } from './WrappedDeck';
import { WrappedStage } from './WrappedStage';

interface LoadedDeckProps {
  wrapped: WrappedResponse;
  yearBefore: WrappedResponse | null;
  firstName: string;
  card: number | undefined;
  onCardChange: (card: number) => void;
  onClose: () => void;
}

function LoadedDeck({ wrapped, yearBefore, firstName, card, onCardChange, onClose }: LoadedDeckProps) {
  const cards = useMemo(() => buildDeck(wrapped, yearBefore), [wrapped, yearBefore]);
  const facts = useMemo(() => shareFacts(wrapped, firstName), [wrapped, firstName]);
  return (
    <WrappedDeck
      cards={cards}
      facts={facts}
      index={cardIndex(card, cards.length)}
      onClose={onClose}
      onIndexChange={(index) => onCardChange(index + 1)}
    />
  );
}

interface MessageDeckProps {
  kind: MessageKind;
  year?: number;
  retrying: boolean;
  onRetry: () => void;
  onClose: () => void;
}

function MessageDeck({ kind, year, retrying, onRetry, onClose }: MessageDeckProps) {
  const { t } = useTranslation();
  const labels = useStoryDeckLabels();
  const isLoading = kind === 'checking' || kind === 'preparing';
  return (
    <StoryDeck
      cards={[
        {
          id: isLoading ? 'loading' : kind,
          label: t(`wrapped.states.${kind}.title`),
          className: `${TONE_CLASSES[STATE_LOOKS[kind].tone]} bg-wrapped-surface text-wrapped-ink`,
          content: isLoading ? (
            <LoadingCard kind={kind} />
          ) : (
            <MessageCard kind={kind} onRetry={onRetry} retrying={retrying} year={year} />
          ),
        },
      ]}
      index={0}
      label={t('wrapped.deck.label')}
      labels={labels}
      onClose={onClose}
      onIndexChange={() => {}}
    />
  );
}

export interface WrappedPageProps extends WrappedPageData {
  firstName: string;
  card: number | undefined;
  onCardChange: (card: number) => void;
  onClose: () => void;
}

export function WrappedPage({ state, retrying, onRetry, firstName, card, onCardChange, onClose }: WrappedPageProps) {
  return (
    <WrappedStage>
      {state.kind === 'deck' ? (
        <LoadedDeck
          card={card}
          firstName={firstName}
          onCardChange={onCardChange}
          onClose={onClose}
          wrapped={state.wrapped}
          yearBefore={state.yearBefore}
        />
      ) : (
        <MessageDeck
          kind={state.kind}
          onClose={onClose}
          onRetry={onRetry}
          retrying={retrying}
          year={state.kind === 'quiet' ? state.wrapped.year : undefined}
        />
      )}
    </WrappedStage>
  );
}
