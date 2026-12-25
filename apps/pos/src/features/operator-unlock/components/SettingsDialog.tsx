import type { CardReader, HomeTillInfo, PointOfSaleResponse } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Skeleton,
} from '@sudosos/ui';
import { CreditCard, LoaderCircle, Nfc } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Unlock } from '../hooks/useUnlock';
import { RefusalNotice } from './RefusalNotice';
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
        className="max-h-[90dvh] max-w-xl gap-6 overflow-y-auto rounded-xl p-8"
        closeLabel={t('operator-unlock.settings.close')}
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
            <div className="flex justify-end gap-3 pt-2">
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
            </div>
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
                  <div className="flex flex-col gap-3">
                    <h2 className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">
                      {t('operator-unlock.settings.switchHeading')}
                    </h2>
                    {switchFailed ? (
                      <Alert variant="destructive">
                        {t('operator-unlock.settings.switchFailed')}
                      </Alert>
                    ) : null}
                    <div
                      className="flex h-72 flex-col gap-2 overflow-y-auto pr-1"
                      data-testid="settings-tills-area"
                    >
                      {isError ? (
                        <div className="flex flex-col items-start gap-4 rounded-lg border border-destructive/30 bg-destructive-bg p-5">
                          <p className="text-lg font-medium text-foreground">
                            {t('operator-unlock.settings.loadFailed')}
                          </p>
                          <Button
                            className="h-12 px-5 text-base transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
                            onClick={onRetry}
                            variant="secondary"
                          >
                            {t('operator-unlock.settings.retry')}
                          </Button>
                        </div>
                      ) : tills === undefined ? (
                        <div className="flex flex-col gap-2" role="status">
                          <span className="sr-only">{t('operator-unlock.settings.loading')}</span>
                          {[0, 1, 2, 3].map((row) => (
                            <Skeleton className="h-16 w-full rounded-lg" key={row} />
                          ))}
                        </div>
                      ) : tills.length === 0 ? (
                        <p className="py-4 text-lg text-muted-foreground">
                          {t('operator-unlock.settings.empty')}
                        </p>
                      ) : (
                        tills.map((till) => {
                          const isCurrent = till.id === currentTillId;
                          const isPending = switchingId === till.id;
                          return (
                            <Button
                              aria-current={isCurrent ? 'true' : undefined}
                              className="h-16 w-full min-w-0 justify-between gap-3 px-5 text-left text-lg transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
                              disabled={isCurrent || isBusy}
                              key={till.id}
                              onClick={() => onSwitch(till.id)}
                              variant={isCurrent ? 'secondary' : 'outline'}
                            >
                              <span className="min-w-0 truncate">{till.name}</span>
                              {isCurrent ? (
                                <Badge className="shrink-0" variant="secondary">
                                  {t('operator-unlock.settings.current')}
                                </Badge>
                              ) : isPending ? (
                                <LoaderCircle
                                  aria-hidden="true"
                                  className="size-5 shrink-0 motion-safe:animate-spin"
                                />
                              ) : null}
                            </Button>
                          );
                        })
                      )}
                    </div>
                  </div>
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
                            className="h-16 w-full min-w-0 justify-between gap-3 px-5 text-left text-lg transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
                            disabled={isBusy}
                            key={reader.id}
                            onClick={() => onSelectReader(reader.id)}
                            variant={isSelected ? 'secondary' : 'outline'}
                          >
                            <span className="flex min-w-0 flex-1 items-center gap-3">
                              <CreditCard
                                aria-hidden="true"
                                className="size-5 shrink-0 text-muted-foreground"
                              />
                              <span className="min-w-0 truncate">{reader.name}</span>
                            </span>
                            {isSelected ? (
                              <Badge className="shrink-0" variant="default">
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
                      variant="destructive"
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
          className="w-[420px] max-w-[calc(100vw-2rem)] gap-5 rounded-[20px] p-6 shadow-2xl outline-none"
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
