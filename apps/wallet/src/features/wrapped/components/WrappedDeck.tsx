import { StoryDeck, type StoryDeckCard } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ShareFacts, WrappedCard } from '../hooks/wrapped.pure';
import { PurchasesCard, RhythmCard, StreakCard, YearCard } from './ActivityCards';
import { ArchetypeCard, SummaryCard } from './ClosingCards';
import { BiggestRoundCard, SpendingCard, TopUpsAndFinesCard } from './MoneyCards';
import { OrganCard } from './OrganCard';
import { FavouriteProductCard, TopProductsCard } from './ProductCards';
import { WelcomeCard } from './WelcomeCard';
import { ARCHETYPE_ART, TONE_CLASSES, type WrappedColor } from './wrapped-art';

const CARD_TONES: Record<Exclude<WrappedCard['kind'], 'organ' | 'summary'>, WrappedColor> = {
  welcome: 'tomato',
  purchases: 'amber',
  year: 'bottle',
  rhythm: 'cobalt',
  streak: 'pink',
  favouriteProduct: 'mint',
  topProducts: 'plum',
  spending: 'tomato',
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
  onShare: () => void;
  defaultPaused?: boolean;
}

function cardContent(card: WrappedCard, organPosition: number, facts: ShareFacts, onShare: () => void): ReactNode {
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
    case 'spending':
      return <SpendingCard card={card} />;
    case 'biggestRound':
      return <BiggestRoundCard card={card} />;
    case 'topUpsAndFines':
      return <TopUpsAndFinesCard card={card} />;
    case 'organ':
      return <OrganCard card={card} stickerTone={ORGAN_TONES[organPosition % ORGAN_TONES.length]!.sticker} />;
    case 'archetype':
      return <ArchetypeCard archetype={card.archetype} />;
    case 'summary':
      return <SummaryCard facts={facts} onShare={onShare} syncedTo={card.syncedTo} />;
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
  onShare: () => void,
  t: Translate,
): StoryDeckCard[] {
  const organIds = cards.flatMap((card) => (card.kind === 'organ' ? [card.organId] : []));
  return cards.map((card) => {
    const organPosition = card.kind === 'organ' ? organIds.indexOf(card.organId) : 0;
    return {
      id: card.kind === 'organ' ? `organ-${card.organId}` : card.kind,
      label: t(`wrapped.${card.kind}.label`, card.kind === 'organ' ? { organ: card.name } : {}),
      className: `${TONE_CLASSES[cardTone(card, organPosition, facts)]} bg-wrapped-surface text-wrapped-ink`,
      content: cardContent(card, organPosition, facts, onShare),
    };
  });
}

export function WrappedDeck({
  cards,
  facts,
  index,
  onIndexChange,
  onClose,
  onShare,
  defaultPaused,
}: WrappedDeckProps) {
  const { t } = useTranslation();
  return (
    <StoryDeck
      cards={toStoryCards(cards, facts, onShare, t)}
      defaultPaused={defaultPaused}
      index={index}
      label={t('wrapped.deck.label')}
      labels={{
        previous: t('wrapped.deck.previous'),
        next: t('wrapped.deck.next'),
        pause: t('wrapped.deck.pause'),
        resume: t('wrapped.deck.resume'),
        close: t('wrapped.deck.close'),
        card: (label, position, total) => t('wrapped.deck.card', { label, position, total }),
      }}
      onClose={onClose}
      onIndexChange={onIndexChange}
    />
  );
}
