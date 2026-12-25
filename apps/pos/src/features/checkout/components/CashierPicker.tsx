import { Button, cn, Skeleton } from '@sudosos/ui';
import { ChevronLeft, LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CashierPlace } from '../hooks/cashier-slots.pure';
import { focusWhileOpen } from './focus-while-open';

const SKELETON_SLOTS = 9;

export interface CashierPickerProps {
  places: readonly CashierPlace[] | undefined;
  failed: boolean;
  recordingAs: number | null;
  refusedFor: string | null;
  reload: () => void;
  onPick: (cashierId: number) => void;
  onSignIn: () => void;
  onClose: () => void;
}

function CashierName({ place }: { place: CashierPlace }) {
  const { firstName, lastName, nickname, name } = place;
  if (!nickname) return <>{name}</>;
  return (
    <>
      {firstName ? `${firstName} ` : null}
      <span className="font-medium text-muted-foreground">{`"${nickname}"`}</span>
      {lastName ? ` ${lastName}` : null}
    </>
  );
}

function CashierTile({
  place,
  slot,
  recordingAs,
  onPick,
  className,
}: Pick<CashierPickerProps, 'recordingAs' | 'onPick'> & {
  place: CashierPlace;
  slot?: number;
  className: string;
}) {
  const { t } = useTranslation();
  const isRecording = recordingAs === place.id;
  const isWaiting = recordingAs !== null && !isRecording;
  return (
    <button
      aria-busy={isRecording}
      aria-disabled={recordingAs !== null}
      className={cn(
        'flex w-full min-w-0 cursor-pointer touch-manipulation flex-col justify-center overflow-hidden rounded-xl border border-border bg-card px-4 text-left text-foreground transition-[transform,background-color,border-color] duration-100 select-none hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-[0.98] motion-reduce:active:scale-100',
        className,
        isRecording && 'border-2 border-primary bg-primary/8 hover:bg-primary/8 active:scale-100',
        isWaiting &&
          'cursor-not-allowed bg-muted text-muted-foreground opacity-60 hover:bg-muted active:scale-100',
      )}
      data-slot={slot}
      data-testid="cashier"
      onClick={() => onPick(place.id)}
      type="button"
    >
      <span
        className={cn(
          'text-[15px] leading-tight font-bold wrap-anywhere',
          isRecording ? 'line-clamp-1' : 'line-clamp-2',
        )}
      >
        <CashierName place={place} />
      </span>
      {isRecording ? (
        <span
          className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-accent-text"
          role="status"
        >
          <LoaderCircle
            aria-hidden="true"
            className="size-3.5 shrink-0 motion-safe:animate-spin"
          />
          <span className="truncate">{t('checkout.cashiers.recording')}</span>
        </span>
      ) : null}
    </button>
  );
}

function LoadingNames() {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-3 gap-3.5" role="status">
      <span className="sr-only">{t('checkout.cashiers.loading')}</span>
      {Array.from({ length: SKELETON_SLOTS }, (_, index) => (
        <div data-testid="cashier-skeleton" key={index}>
          <Skeleton className="h-[76px] w-full rounded-xl" />
        </div>
      ))}
    </div>
  );
}

function Names({
  places,
  failed,
  reload,
  recordingAs,
  onPick,
}: Omit<CashierPickerProps, 'refusedFor' | 'onSignIn' | 'onClose'>) {
  const { t } = useTranslation();
  if (!places && !failed) return <LoadingNames />;
  if (!places || places.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 pt-20 text-xl text-muted-foreground">
        <p role="alert">{t(places ? 'checkout.cashiers.none' : 'checkout.cashiers.failed')}</p>
        <Button
          className="h-12 touch-manipulation px-6 text-lg transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
          onClick={reload}
        >
          {t('checkout.cashiers.retry')}
        </Button>
      </div>
    );
  }
  const memberBySlot = new Map<number, CashierPlace>();
  for (const place of places) {
    if (place.slot !== null) memberBySlot.set(place.slot, place);
  }
  const others = places.filter(({ slot }) => slot === null);
  const slotCount = memberBySlot.size === 0 ? 0 : Math.max(...memberBySlot.keys()) + 1;
  return (
    <>
      {slotCount > 0 ? (
        <div className="grid grid-cols-3 gap-3.5">
          {Array.from({ length: slotCount }, (_, slot) => {
            const place = memberBySlot.get(slot);
            if (!place) {
              return <div aria-hidden="true" className="h-[76px]" key={`gap-${slot}`} />;
            }
            return (
              <CashierTile
                className="h-[76px]"
                key={place.id}
                onPick={onPick}
                place={place}
                recordingAs={recordingAs}
                slot={slot}
              />
            );
          })}
        </div>
      ) : null}
      {others.length > 0 ? (
        <div className={cn(slotCount > 0 && 'mt-5 border-t border-border pt-4')}>
          <h3 className="mb-3 text-xs font-extrabold tracking-wider text-muted-foreground uppercase">
            {t('checkout.cashiers.others')}
          </h3>
          <div className="grid grid-cols-3 gap-3.5">
            {others.map((place) => (
              <CashierTile
                className="h-[70px]"
                key={place.id}
                onPick={onPick}
                place={place}
                recordingAs={recordingAs}
              />
            ))}
          </div>
        </div>
      ) : null}
    </>
  );
}

export function CashierPicker({ refusedFor, onSignIn, onClose, ...names }: CashierPickerProps) {
  const { t } = useTranslation();
  const isRecording = names.recordingAs !== null;
  return (
    <div
      aria-label={t('checkout.cashiers.label')}
      className="flex h-full min-h-0 flex-1 flex-col gap-4"
      data-testid="cashiers"
      role="dialog"
    >
      <div
        className="flex h-full min-h-0 flex-1 flex-col gap-4"
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
        }}
        role="presentation"
      >
        <div className="flex h-12 shrink-0 items-center gap-3.5 pr-14">
          <Button
            className="h-12 shrink-0 touch-manipulation gap-1.5 rounded-xl border-2 px-4 text-base font-bold transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
            disabled={isRecording}
            onClick={onClose}
            ref={focusWhileOpen}
            variant="outline"
          >
            <ChevronLeft aria-hidden="true" className="size-5" />
            <span>{t('checkout.cashiers.back')}</span>
          </Button>
          {refusedFor === null ? (
            <h2 className="min-w-0 truncate text-[22px] font-extrabold tracking-tight">
              {t('checkout.cashiers.label')}
            </h2>
          ) : (
            <>
              <p
                className="line-clamp-2 min-w-0 flex-1 text-base leading-5 font-semibold text-destructive"
                role="alert"
              >
                {t('checkout.sale.notCashier', { cashier: refusedFor })}
              </p>
              <Button
                className="h-12 shrink-0 touch-manipulation rounded-[10px] px-5 text-base font-semibold transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
                onClick={onSignIn}
                variant="outline"
              >
                {t('checkout.sale.signIn')}
              </Button>
            </>
          )}
        </div>
        <div
          className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain pr-1"
          data-testid="cashier-names"
        >
          <Names {...names} />
        </div>
      </div>
    </div>
  );
}
