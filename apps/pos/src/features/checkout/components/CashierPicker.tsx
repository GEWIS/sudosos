import { Button, cn, Skeleton } from '@sudosos/ui';
import { LoaderCircle, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { slotBox, type CashierPlace } from '../hooks/cashier-slots.pure';
import { focusWhileOpen } from './focus-while-open';

const SKELETON_SLOTS = 9;
const NAME_HEIGHT = 80;
const origin = slotBox(0);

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

function placeOf(index: number) {
  const { x, y } = slotBox(index);
  return { left: x - origin.x, top: y - origin.y };
}

function CashierButton({
  place: { id, name },
  index,
  recordingAs,
  onPick,
}: Pick<CashierPickerProps, 'recordingAs' | 'onPick'> & { place: CashierPlace; index: number }) {
  const isRecording = recordingAs === id;
  const isWaiting = recordingAs !== null && !isRecording;
  return (
    <Button
      aria-busy={isRecording}
      aria-disabled={recordingAs !== null}
      className={cn(
        'absolute h-20 w-[257px] touch-manipulation px-4 text-lg leading-tight font-normal select-none',
        isWaiting && 'cursor-not-allowed bg-muted text-muted-foreground hover:bg-muted active:bg-muted',
      )}
      data-testid="cashier"
      onClick={() => onPick(id)}
      style={placeOf(index)}
    >
      {isRecording ? (
        <LoaderCircle aria-hidden="true" className="size-6 shrink-0 motion-safe:animate-spin" />
      ) : null}
      <span className="line-clamp-2 wrap-anywhere">{name}</span>
    </Button>
  );
}

function LoadingNames() {
  const { t } = useTranslation();
  return (
    <div role="status">
      <span className="sr-only">{t('checkout.cashiers.loading')}</span>
      {Array.from({ length: SKELETON_SLOTS }, (_, index) => (
        <div className="absolute" data-testid="cashier-skeleton" key={index} style={placeOf(index)}>
          <Skeleton className="h-20 w-[257px]" />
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
        <Button className="h-12 touch-manipulation px-6 text-lg" onClick={reload}>
          {t('checkout.cashiers.retry')}
        </Button>
      </div>
    );
  }
  const members = places.flatMap((place) => (place.slot === null ? [] : { place, slot: place.slot }));
  const others = places.filter(({ slot }) => slot === null);
  const heightOf = (slots: number) => (slots === 0 ? 0 : placeOf(slots - 1).top + NAME_HEIGHT);
  const slotCount = Math.max(0, ...members.map(({ slot }) => slot + 1));
  const button = { recordingAs, onPick };
  return (
    <>
      <div className="relative" style={{ height: heightOf(slotCount) }}>
        {members.map(({ place, slot }) => (
          <CashierButton index={slot} key={place.id} place={place} {...button} />
        ))}
      </div>
      {others.length > 0 ? (
        <>
          <h3 className="h-14 pt-4 text-lg font-semibold">
            {t('checkout.cashiers.others')}
          </h3>
          <div className="relative" style={{ height: heightOf(others.length) }}>
            {others.map((place, index) => (
              <CashierButton index={index} key={place.id} place={place} {...button} />
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}

export function CashierPicker({ refusedFor, onSignIn, onClose, ...names }: CashierPickerProps) {
  const { t } = useTranslation();
  const isRecording = names.recordingAs !== null;
  return (
    <div aria-label={t('checkout.cashiers.label')} data-testid="cashiers" role="dialog">
      <div
        onKeyDown={(event) => {
          if (event.key === 'Escape') onClose();
        }}
        role="presentation"
      >
        <Button
          aria-label={t('checkout.cashiers.close')}
          className="absolute top-[75px] left-[67px] h-12 w-14 touch-manipulation p-0"
          disabled={isRecording}
          onClick={onClose}
          ref={focusWhileOpen}
        >
          <X aria-hidden="true" className="size-8" />
        </Button>
        <div className="absolute top-[75px] right-[419px] left-[139px] flex h-12 items-center gap-4">
          {refusedFor === null ? (
            <h2 className="text-2xl font-semibold">{t('checkout.cashiers.label')}</h2>
          ) : (
            <>
              <p
                className="line-clamp-2 flex-1 text-lg leading-6 font-semibold text-destructive"
                role="alert"
              >
                {t('checkout.sale.notCashier', { cashier: refusedFor })}
              </p>
              <Button
                className="h-12 shrink-0 touch-manipulation px-5 text-lg"
                onClick={onSignIn}
                variant="outline"
              >
                {t('checkout.sale.signIn')}
              </Button>
            </>
          )}
          <p className="text-lg text-muted-foreground" role="status">
            {isRecording ? t('checkout.cashiers.recording') : null}
          </p>
        </div>
        <div
          className="absolute top-[139px] bottom-[116px] left-[59px] w-[824px] overflow-x-hidden overflow-y-auto overscroll-contain p-2 [scrollbar-width:thin]"
          data-testid="cashier-names"
        >
          <div className="relative w-[804px]">
            <Names {...names} />
          </div>
        </div>
      </div>
    </div>
  );
}
