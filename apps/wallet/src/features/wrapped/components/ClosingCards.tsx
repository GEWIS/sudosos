import { Share } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatSyncedTo } from '../hooks/format.pure';
import { useShareLines } from '../hooks/useShareLines';
import { useSharePicture } from '../hooks/useSharePicture';
import type { ArchetypeCard as ArchetypeModel, ShareFacts } from '../hooks/wrapped.pure';
import { BottleCap } from '../../../components/wrapped/BottleCap';
import { CardFrame, Display, Rise, storyDelay } from './CardParts';
import { SharePicture } from './SharePicture';

import { ARCHETYPE_ART } from '../../../components/wrapped/wrapped-art';

export function ArchetypeCard({ card: { archetype, before } }: { card: ArchetypeModel }) {
  const { t } = useTranslation();
  const art = ARCHETYPE_ART[archetype];
  return (
    <CardFrame>
      <Rise className="text-[1.11em] font-semibold">{t('wrapped.archetype.intro')}</Rise>
      <div className="flex flex-1 items-center justify-center">
        <span className="sudosos-story-drop block" style={storyDelay(200)}>
          <BottleCap className="w-[min(84cqi,52cqb)] rotate-[-6deg]" shapes={art.shapes} tone={art.tone} />
        </span>
      </div>
      <Rise order={5}>
        <Display maxHeight={16} text={t(`wrapped.archetype.names.${archetype}`)} />
        <p className="mt-2 text-[1.11em] font-semibold">{t(`wrapped.archetype.reasons.${archetype}`)}</p>
        {before ? (
          <p className="font-semibold">
            {before.value === archetype
              ? t('wrapped.compared.sameAs', { year: before.year })
              : t('wrapped.archetype.before', { year: before.year, name: t(`wrapped.archetype.names.${before.value}`) })}
          </p>
        ) : null}
      </Rise>
    </CardFrame>
  );
}

export function SummaryCard({ facts, syncedTo }: { facts: ShareFacts; syncedTo: string }) {
  const { t, i18n } = useTranslation();
  const lines = useShareLines(facts);
  const { ready, onPicture, onShare } = useSharePicture();
  const art = ARCHETYPE_ART[facts.archetype];
  return (
    <CardFrame>
      <div className="flex items-start justify-between gap-3">
        <Rise className="min-w-0 flex-1">
          <p className="text-[1.11em] font-semibold wrap-anywhere">{facts.firstName}</p>
          <p className="font-wrapped text-[min(24cqi,16cqb)] leading-[0.9] font-black">{facts.year}</p>
        </Rise>
        <span className="sudosos-story-drop block" style={storyDelay(150)}>
          <BottleCap className="w-[min(36cqi,24cqb)] rotate-[8deg]" shapes={art.shapes} tone={art.tone} />
        </span>
      </div>
      <Rise order={1}>
        <Display className="text-wrapped-pop" maxHeight={13} text={t(`wrapped.archetype.names.${facts.archetype}`)} />
      </Rise>
      <dl className="flex flex-1 flex-col justify-center">
        {lines.map((line, index) => (
          <Rise
            className="flex items-baseline justify-between gap-4 border-t-3 border-current py-[1.2cqb]"
            key={line.label}
            order={2 + index}
          >
            <dt className="shrink-0 font-semibold">{line.label}</dt>
            <dd className="min-w-0 text-right">
              <Display maxHeight={5} maxWidth={52} text={line.value} />
            </dd>
          </Rise>
        ))}
      </dl>
      <SharePicture className="hidden" facts={facts} lines={lines} onPicture={onPicture} />
      <button
        aria-busy={!ready}
        aria-disabled={!ready}
        className="flex min-h-13 cursor-pointer items-center justify-center gap-2.5 rounded-full bg-wrapped-pop px-6 text-xl font-bold text-wrapped-pop-ink transition-transform active:scale-97 focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-current motion-reduce:active:scale-100"
        onClick={onShare}
        type="button"
      >
        <Share aria-hidden="true" className="size-5" strokeWidth={2.75} />
        {t('wrapped.summary.share')}
      </button>
      <p className="text-center text-sm" data-proof-mask="">
        {t('wrapped.summary.syncedTo', { date: formatSyncedTo(syncedTo, i18n.language) })}
      </p>
    </CardFrame>
  );
}
