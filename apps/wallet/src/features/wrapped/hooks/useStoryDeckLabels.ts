import type { StoryDeckLabels } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export function useStoryDeckLabels(): StoryDeckLabels {
  const { t } = useTranslation();
  return {
    previous: t('wrapped.deck.previous'),
    next: t('wrapped.deck.next'),
    pause: t('wrapped.deck.pause'),
    resume: t('wrapped.deck.resume'),
    close: t('wrapped.deck.close'),
    card: (label, position, total) => (total === 1 ? label : t('wrapped.deck.card', { label, position, total })),
  };
}
