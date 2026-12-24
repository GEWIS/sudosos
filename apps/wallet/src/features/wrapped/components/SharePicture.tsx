import { cn } from '@sudosos/ui';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ARCHETYPE_ART, TONE_CLASSES } from '../../../components/wrapped/wrapped-art';
import type { ShareLine } from '../hooks/useShareLines';
import type { ShareFacts } from '../hooks/wrapped.pure';
import { paintSharePicture, PICTURE_HEIGHT, PICTURE_WIDTH, type SharePictureContent } from './share-picture';

export interface SharePictureProps {
  facts: ShareFacts;
  lines: readonly ShareLine[];
  onPicture?: (picture: File) => void;
  className?: string;
}

export function SharePicture({ facts, lines, onPicture, className }: SharePictureProps) {
  const { t } = useTranslation();
  const { firstName, year, archetype } = facts;
  const content = useMemo<SharePictureContent>(
    () => ({
      firstName,
      year,
      archetype,
      archetypeName: t(`wrapped.archetype.names.${archetype}`),
      lines,
      signature: t('wrapped.picture.signature'),
    }),
    [firstName, year, archetype, lines, t],
  );
  const paint = useCallback(
    (canvas: HTMLCanvasElement) => {
      let isCurrent = true;
      void paintSharePicture(canvas, content).then(() => {
        if (!onPicture || !isCurrent) return;
        canvas.toBlob((blob) => {
          if (blob && isCurrent) onPicture(new File([blob], `sudosos-wrapped-${year}.png`, { type: blob.type }));
        }, 'image/png');
      });
      return () => {
        isCurrent = false;
      };
    },
    [content, onPicture, year],
  );
  return (
    <canvas
      aria-label={t('wrapped.picture.label', { year })}
      className={cn(TONE_CLASSES[ARCHETYPE_ART[archetype].tone], className)}
      height={PICTURE_HEIGHT}
      ref={paint}
      role="img"
      width={PICTURE_WIDTH}
    />
  );
}
