import { useSession } from '@sudosos/api';
import { cn, Collapse } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ArrowRight, X } from 'lucide-react';
import { useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { BottleCap } from './BottleCap';
import { useDismissedWrapped } from './useDismissedWrapped';
import { useWrappedAvailability } from './useWrappedAvailability';
import { showsWrappedAnnouncement, WRAPPED_PATH } from './wrapped-access.pure';
import { ARCHETYPE_ART } from './wrapped-art';

const ART = ARCHETYPE_ART.daytimer;

export function WrappedAnnouncementCard({ onDismiss }: { onDismiss: () => void }) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className="wrapped-tone-tomato relative flex items-center gap-4 overflow-hidden rounded-2xl bg-wrapped-surface py-2 pr-12 pl-4 text-wrapped-ink"
    >
      <BottleCap className="-my-4 -ml-8 w-28 rotate-[-14deg] self-center" shapes={ART.shapes} tone={ART.tone} />
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4">
        <h2 className="pt-2 font-wrapped text-3xl leading-none font-black text-balance" id={titleId}>
          {t('wrapped.announcement.title')}
        </h2>
        <Link
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md font-bold underline decoration-2 underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
          preload={false}
          to={WRAPPED_PATH}
        >
          {t('wrapped.announcement.open')}
          <ArrowRight aria-hidden="true" className="size-5" strokeWidth={2.75} />
        </Link>
      </div>
      <button
        aria-label={t('wrapped.announcement.dismiss')}
        className="absolute top-1 right-1 inline-flex size-11 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current"
        onClick={onDismiss}
        type="button"
      >
        <X aria-hidden="true" className="size-5" strokeWidth={2.75} />
      </button>
    </section>
  );
}

export function WrappedAnnouncement({ userId, className }: { userId: number; className?: string }) {
  const { user } = useSession();
  const { availability, permissions } = useWrappedAvailability();
  const { dismissedYear, dismiss } = useDismissedWrapped(userId);
  const placeRef = useRef<HTMLDivElement>(null);
  const isShown = showsWrappedAnnouncement(availability, permissions, { active: user?.active, dismissedYear });
  return (
    <div className={cn('outline-none empty:hidden', className)} ref={placeRef} tabIndex={-1}>
      <Collapse open={isShown}>
        <WrappedAnnouncementCard
          onDismiss={() => {
            if (availability.year === null) return;
            placeRef.current?.focus({ preventScroll: true });
            dismiss(availability.year);
          }}
        />
      </Collapse>
    </div>
  );
}
