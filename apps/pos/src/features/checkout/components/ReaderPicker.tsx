import type { CardReader } from '@sudosos/api';
import { Badge, Button } from '@sudosos/ui';
import { ChevronLeft, CreditCard } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { focusWhileOpen } from './focus-while-open';

export interface ReaderPickerProps {
  readers: readonly CardReader[];
  onPick: (reader: CardReader) => void;
  onClose: () => void;
}

export function ReaderPicker({ readers, onPick, onClose }: ReaderPickerProps) {
  const { t } = useTranslation();
  return (
    <div
      aria-label={t('checkout.card.chooseReader')}
      className="flex h-full min-h-0 flex-1 flex-col gap-4"
      data-testid="reader-picker"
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
            onClick={onClose}
            ref={focusWhileOpen}
            variant="outline"
          >
            <ChevronLeft aria-hidden="true" className="size-5" />
            <span>{t('checkout.card.back')}</span>
          </Button>
          <h2 className="min-w-0 truncate text-[22px] font-extrabold tracking-tight">
            {t('checkout.card.chooseReader')}
          </h2>
        </div>
        <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain pr-1">
          <ul aria-label={t('checkout.card.chooseReader')} className="flex flex-col gap-2.5">
            {readers.map((reader) => (
              <li key={reader.id}>
                <button
                  className="flex h-[72px] w-full cursor-pointer touch-manipulation items-center gap-4 rounded-xl border border-border bg-card px-5 text-left text-foreground transition-[transform,background-color,border-color] duration-100 select-none hover:bg-muted/60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:scale-[0.98] motion-reduce:active:scale-100"
                  data-testid="card-reader-row"
                  onClick={() => onPick(reader)}
                  type="button"
                >
                  <CreditCard aria-hidden="true" className="size-6 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-base font-bold">{reader.name}</span>
                  <Badge className="shrink-0" variant={reader.available ? 'success' : 'warning'}>
                    {t(reader.available ? 'checkout.card.ready' : 'checkout.card.busy')}
                  </Badge>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
