import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BottleCap } from '../../../components/wrapped/BottleCap';
import {
  ALERT_ART,
  EMPTY_GLASS_ART,
  GLASS_ART,
  LOCK_ART,
  PAUSED_ART,
  SWITCHED_OFF_ART,
  type CapArt,
  type WrappedColor,
} from '../../../components/wrapped/wrapped-art';
import type { WrappedPageState } from '../hooks/page-state.pure';
import { CardFrame, Display } from './CardParts';

export type MessageKind = Exclude<WrappedPageState['kind'], 'deck'>;

export const STATE_LOOKS: Record<MessageKind, { tone: WrappedColor; art: CapArt }> = {
  checking: { tone: 'plum', art: GLASS_ART },
  preparing: { tone: 'plum', art: GLASS_ART },
  off: { tone: 'foam', art: SWITCHED_OFF_ART },
  quiet: { tone: 'mint', art: EMPTY_GLASS_ART },
  inactive: { tone: 'bottle', art: PAUSED_ART },
  needsConsent: { tone: 'cobalt', art: LOCK_ART },
  failed: { tone: 'tomato', art: ALERT_ART },
};

const ACTION_CLASS =
  'inline-flex min-h-13 w-full cursor-pointer items-center justify-center rounded-full bg-wrapped-pop px-6 text-xl font-bold text-wrapped-pop-ink transition-transform active:scale-97 focus-visible:outline-3 focus-visible:outline-offset-3 focus-visible:outline-current aria-disabled:cursor-default motion-reduce:active:scale-100';

function StateFrame({ kind, children }: { kind: MessageKind; children: ReactNode }) {
  const { art } = STATE_LOOKS[kind];
  const isLoading = kind === 'checking' || kind === 'preparing';
  return (
    <CardFrame>
      <div className="flex flex-1 items-center justify-center">
        <BottleCap
          className={isLoading ? 'w-[min(60cqi,34cqb)] animate-spin [animation-duration:4s]' : 'w-[min(72cqi,36cqb)] rotate-[-6deg]'}
          shapes={art.shapes}
          tone={art.tone}
        />
      </div>
      {children}
    </CardFrame>
  );
}

export function LoadingCard({ kind }: { kind: 'checking' | 'preparing' }) {
  const { t } = useTranslation();
  const title = t(`wrapped.states.${kind}.title`);
  return (
    <StateFrame kind={kind}>
      <div className="min-h-[42cqb]" role="status">
        {kind === 'checking' ? <span className="sr-only">{title}</span> : <Display maxHeight={11} text={title} />}
      </div>
    </StateFrame>
  );
}

export interface MessageCardProps {
  kind: Exclude<MessageKind, 'checking' | 'preparing'>;
  year?: number;
  retrying: boolean;
  onRetry: () => void;
}

export function MessageCard({ kind, year, retrying, onRetry }: MessageCardProps) {
  const { t } = useTranslation();
  return (
    <StateFrame kind={kind}>
      <div role={kind === 'failed' ? 'alert' : undefined}>
        <Display maxHeight={12} text={t(`wrapped.states.${kind}.title`)} />
        <p className="mt-3">{t(`wrapped.states.${kind}.body`, { year })}</p>
      </div>
      {kind === 'needsConsent' ? (
        <Link className={ACTION_CLASS} to="/profile">
          {t('wrapped.states.needsConsent.action')}
        </Link>
      ) : null}
      {kind === 'failed' ? (
        <button
          aria-busy={retrying}
          aria-disabled={retrying}
          className={ACTION_CLASS}
          onClick={() => {
            if (!retrying) onRetry();
          }}
          type="button"
        >
          {t('wrapped.states.failed.action')}
        </button>
      ) : null}
    </StateFrame>
  );
}
