import type { CardReader, HomeTillInfo, PointOfSaleResponse } from '@sudosos/api';
import {
  Badge,
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { CreditCard, LoaderCircle, Nfc } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Unlock } from '../hooks/useUnlock';
import { RefusalNotice } from './RefusalNotice';
import { SwitchTillPicker } from './SwitchTillPicker';
import { UnlockPad } from './UnlockPad';

export interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentTillId: number;
  inOrgan: boolean;
  tills: readonly PointOfSaleResponse[] | undefined;
  isError: boolean;
  onRetry: () => void;
  switchingId: number | null;
  switchFailed: boolean;
  onSwitch: (posId: number) => void;
  canUnpair: boolean;
  confirmingUnpair: boolean;
  onRequestUnpair: () => void;
  onCancelUnpair: () => void;
  onConfirmUnpair: () => void;
  cardReaders?: readonly CardReader[];
  selectedReaderId?: string | null;
  onSelectReader?: (readerId: string) => void;
  homeTill?: HomeTillInfo | null;
  returningHome?: boolean;
  returnHomeFailed?: boolean;
  onReturnToHomeTill?: () => void;
}

export function SettingsDialog({
  open,
  onOpenChange,
  currentTillId,
  inOrgan,
  tills,
  isError,
  onRetry,
  switchingId,
  switchFailed,
  onSwitch,
  canUnpair,
  confirmingUnpair,
  onRequestUnpair,
  onCancelUnpair,
  onConfirmUnpair,
  cardReaders,
  selectedReaderId = null,
  onSelectReader,
  homeTill = null,
  returningHome = false,
  returnHomeFailed = false,
  onReturnToHomeTill,
}: SettingsDialogProps) {
  const { t } = useTranslation();
  const isSwitching = switchingId !== null;
  const isBusy = isSwitching || returningHome;
  const hasMultipleReaders = (cardReaders?.length ?? 0) > 1;
  const showHomeReturn =
    homeTill !== null && !homeTill.isActive && onReturnToHomeTill !== undefined;
  const nothingToManage = !inOrgan && !canUnpair && !hasMultipleReaders && !showHomeReturn;

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        aria-describedby={undefined}
        bodyClassName="gap-6 p-8"
        className="max-w-2xl rounded-xl outline-none"
        closeLabel={t('operator-unlock.settings.close')}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement).focus();
        }}
        tabIndex={-1}
      >
        {confirmingUnpair ? (
          <>
            <DialogHeader className="gap-3">
              <DialogTitle className="text-2xl">
                {t('operator-unlock.settings.unpairConfirmTitle')}
              </DialogTitle>
              <DialogDescription className="text-lg">
                {t('operator-unlock.settings.unpairConfirmBody')}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-3">
              <Button
                className="h-14 px-6 text-lg transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
                onClick={onCancelUnpair}
                variant="secondary"
              >
                {t('operator-unlock.settings.cancel')}
              </Button>
              <Button
                className="h-14 px-6 text-lg transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
                onClick={onConfirmUnpair}
                variant="destructive"
              >
                {t('operator-unlock.settings.unpair')}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="text-2xl">
                {t('operator-unlock.settings.title')}
              </DialogTitle>
            </DialogHeader>
            {nothingToManage ? (
              <p className="py-6 text-lg text-muted-foreground">
                {t('operator-unlock.settings.empty')}
              </p>
            ) : (
              <div className="flex flex-col gap-6">
                {showHomeReturn ? (
                  <div
                    className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted px-4 py-3"
                    data-testid="settings-home-till"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {t('operator-unlock.settings.home.label', { name: homeTill.name })}
                      </p>
                      {returnHomeFailed ? (
                        <p className="text-xs font-medium text-destructive" role="alert">
                          {t('operator-unlock.settings.home.expired')}
                        </p>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          {t('operator-unlock.settings.home.returnsAt')}
                        </p>
                      )}
                    </div>
                    <Button
                      className="h-10 shrink-0 rounded-lg px-3.5 text-sm font-medium"
                      disabled={isBusy}
                      onClick={onReturnToHomeTill}
                      variant="outline"
                    >
                      {returningHome ? (
                        <LoaderCircle
                          aria-hidden="true"
                          className="size-4 motion-safe:animate-spin"
                        />
                      ) : null}
                      {t('operator-unlock.settings.home.returnTo', { name: homeTill.name })}
                    </Button>
                  </div>
                ) : null}
                {inOrgan ? (
                  <SwitchTillPicker
                    currentTillId={currentTillId}
                    disabled={isBusy}
                    isError={isError}
                    onRetry={onRetry}
                    onSwitch={onSwitch}
                    switchFailed={switchFailed}
                    switchingId={switchingId}
                    tills={tills}
                  />
                ) : null}
                {hasMultipleReaders && cardReaders && onSelectReader ? (
                  <div className="flex flex-col gap-3" data-testid="settings-readers-area">
                    <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
                      {t('operator-unlock.settings.cardReaderHeading')}
                    </h2>
                    <div className="flex max-h-56 flex-col gap-2 overflow-y-auto pr-1">
                      {cardReaders.map((reader) => {
                        const isSelected = reader.id === selectedReaderId;
                        return (
                          <Button
                            aria-current={isSelected ? 'true' : undefined}
                            className={cn(
                              'h-16 w-full min-w-0 justify-between gap-3 px-5 text-left text-lg transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100',
                              isSelected &&
                                'border-accent-text bg-primary-soft ring-1 ring-accent-text ring-inset hover:bg-primary-soft',
                            )}
                            disabled={isBusy}
                            key={reader.id}
                            onClick={() => onSelectReader(reader.id)}
                            variant="outline"
                          >
                            <span className="flex min-w-0 flex-1 items-center gap-3">
                              <CreditCard
                                aria-hidden="true"
                                className={cn(
                                  'size-5 shrink-0',
                                  isSelected ? 'text-accent-text' : 'text-muted-foreground',
                                )}
                              />
                              <span className="min-w-0 truncate">{reader.name}</span>
                            </span>
                            {isSelected ? (
                              <Badge className="shrink-0 bg-card" variant="default">
                                {t('operator-unlock.settings.selected')}
                              </Badge>
                            ) : null}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
                {canUnpair ? (
                  <div className="border-t border-border pt-4">
                    <Button
                      className="h-14 w-full text-lg transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
                      disabled={isBusy}
                      onClick={onRequestUnpair}
                      variant="primary"
                    >
                      {t('operator-unlock.settings.unpair')}
                    </Button>
                  </div>
                ) : null}
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

export interface SettingsSignInDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  unlock: Unlock;
}

export function SettingsSignInDialog({ open, onOpenChange, unlock }: SettingsSignInDialogProps) {
  const { t } = useTranslation();
  return (
    <>
      <Dialog onOpenChange={onOpenChange} open={open}>
        <DialogContent
          aria-describedby={undefined}
          bodyClassName="gap-5"
          className="w-[420px] max-w-[calc(100vw-2rem)] rounded-[20px] shadow-2xl outline-none"
          closeLabel={t('operator-unlock.settings.close')}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
          }}
          tabIndex={-1}
        >
          <DialogHeader>
            <DialogTitle className="text-xl font-bold tracking-tight">
              {t('operator-unlock.settings.signInTitle')}
            </DialogTitle>
          </DialogHeader>
          <UnlockPad compact selfService={false} unlock={unlock} />
          <p className="flex items-center justify-center gap-2 text-sm font-medium text-muted-foreground">
            <Nfc aria-hidden="true" className="size-4 shrink-0 text-accent-text" />
            {t('operator-unlock.tapCard')}
          </p>
        </DialogContent>
      </Dialog>
      {unlock.refusal === null ? null : (
        <RefusalNotice onClose={unlock.closeRefusal} refusal={unlock.refusal} />
      )}
    </>
  );
}
