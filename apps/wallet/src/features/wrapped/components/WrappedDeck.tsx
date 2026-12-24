import { StoryDeck, type StoryDeckCard } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useStoryDeckLabels } from '../hooks/useStoryDeckLabels';
import type { ShareFacts, WrappedCard } from '../hooks/wrapped.pure';
import { PurchasesCard, RhythmCard, StreakCard, YearCard } from './ActivityCards';
import { ArchetypeCard, SummaryCard } from './ClosingCards';
import { BiggestRoundCard, SpendingCard, TopUpsAndFinesCard, TotalSpentCard } from './MoneyCards';
import { OrganCard } from './OrganCard';
import { FavouriteProductCard, TopProductsCard } from './ProductCards';
import { WelcomeCard } from './WelcomeCard';
import { ARCHETYPE_ART, TONE_CLASSES, type WrappedColor } from '../../../components/wrapped/wrapped-art';

const CARD_TONES: Record<Exclude<WrappedCard['kind'], 'organ' | 'summary'>, WrappedColor> = {
  welcome: 'tomato',
  purchases: 'amber',
  year: 'bottle',
  rhythm: 'cobalt',
  streak: 'pink',
  favouriteProduct: 'mint',
  topProducts: 'plum',
  totalSpent: 'tomato',
  spending: 'mint',
  biggestRound: 'amber',
  topUpsAndFines: 'cobalt',
  archetype: 'foam',
};

const ORGAN_TONES: readonly { surface: WrappedColor; sticker: WrappedColor }[] = [
  { surface: 'bottle', sticker: 'amber' },
  { surface: 'pink', sticker: 'cobalt' },
  { surface: 'mint', sticker: 'tomato' },
];

type Translate = ReturnType<typeof useTranslation>['t'];

export interface WrappedDeckProps {
  cards: readonly WrappedCard[];
  facts: ShareFacts;
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  defaultPaused?: boolean;
}

function cardContent(card: WrappedCard, organPosition: number, facts: ShareFacts): ReactNode {
  switch (card.kind) {
    case 'welcome':
      return <WelcomeCard firstName={facts.firstName} year={card.year} />;
    case 'purchases':
      return <PurchasesCard card={card} />;
    case 'year':
      return <YearCard card={card} />;
    case 'rhythm':
      return <RhythmCard card={card} />;
    case 'streak':
      return <StreakCard card={card} />;
    case 'favouriteProduct':
      return <FavouriteProductCard card={card} />;
    case 'topProducts':
      return <TopProductsCard card={card} />;
    case 'totalSpent':
      return <TotalSpentCard card={card} />;
    case 'spending':
      return <SpendingCard card={card} />;
    case 'biggestRound':
      return <BiggestRoundCard card={card} />;
    case 'topUpsAndFines':
      return <TopUpsAndFinesCard card={card} />;
    case 'organ':
      return <OrganCard card={card} stickerTone={ORGAN_TONES[organPosition % ORGAN_TONES.length]!.sticker} />;
    case 'archetype':
      return <ArchetypeCard card={card} />;
    case 'summary':
      return <SummaryCard facts={facts} syncedTo={card.syncedTo} />;
  }
}

function cardTone(card: WrappedCard, organPosition: number, facts: ShareFacts): WrappedColor {
  if (card.kind === 'organ') return ORGAN_TONES[organPosition % ORGAN_TONES.length]!.surface;
  if (card.kind === 'summary') return ARCHETYPE_ART[facts.archetype].tone;
  return CARD_TONES[card.kind];
}

function toStoryCards(
  cards: readonly WrappedCard[],
  facts: ShareFacts,
  t: Translate,
): StoryDeckCard[] {
  const organIds = cards.flatMap((card) => (card.kind === 'organ' ? [card.organId] : []));
  return cards.map((card) => {
    const organPosition = card.kind === 'organ' ? organIds.indexOf(card.organId) : 0;
    return {
      id: card.kind === 'organ' ? `organ-${card.organId}` : card.kind,
      label: t(`wrapped.${card.kind}.label`, card.kind === 'organ' ? { organ: card.name } : {}),
      className: `${TONE_CLASSES[cardTone(card, organPosition, facts)]} bg-wrapped-surface text-wrapped-ink`,
      content: cardContent(card, organPosition, facts),
    };
  });
}

export function WrappedDeck({
  cards,
  facts,
  index,
  onIndexChange,
  onClose,
  defaultPaused,
}: WrappedDeckProps) {
  const { t } = useTranslation();
  const labels = useStoryDeckLabels();
  return (
    <StoryDeck
      cards={toStoryCards(cards, facts, t)}
      defaultPaused={defaultPaused}
      index={index}
      label={t('wrapped.deck.label')}
      labels={labels}
      onClose={onClose}
      onIndexChange={onIndexChange}
    />
  );
}
