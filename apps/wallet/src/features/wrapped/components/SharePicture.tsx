import { cn } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { useShareLines } from '../hooks/useShareLines';
import type { ShareFacts } from '../hooks/wrapped.pure';
import { paintSharePicture, PICTURE_HEIGHT, PICTURE_WIDTH } from './share-picture';
import { ARCHETYPE_ART, TONE_CLASSES } from './wrapped-art';

export function SharePicture({ facts, className }: { facts: ShareFacts; className?: string }) {
  const { t } = useTranslation();
  const lines = useShareLines(facts);
  return (
    <canvas
      aria-label={t('wrapped.picture.label', { year: facts.year })}
      className={cn(TONE_CLASSES[ARCHETYPE_ART[facts.archetype].tone], className)}
      height={PICTURE_HEIGHT}
      ref={(canvas) => {
        if (!canvas) return;
        void paintSharePicture(canvas, {
          firstName: facts.firstName,
          year: facts.year,
          archetype: facts.archetype,
          archetypeName: t(`wrapped.archetype.names.${facts.archetype}`),
          lines,
          signature: t('wrapped.picture.signature'),
        });
      }}
      role="img"
      width={PICTURE_WIDTH}
    />
  );
}
