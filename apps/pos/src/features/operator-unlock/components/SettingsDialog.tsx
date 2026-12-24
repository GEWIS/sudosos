import type { PointOfSaleResponse } from '@sudosos/api';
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
import { LoaderCircle, Nfc } from 'lucide-react';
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
}: SettingsDialogProps) {
  const { t } = useTranslation();
  const isSwitching = switchingId !== null;
  const nothingToManage = !inOrgan && !canUnpair;

  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        aria-describedby={undefined}
        className="max-w-xl gap-6 rounded-xl p-8"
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
              <Button className="h-14 px-6 text-lg" onClick={onCancelUnpair} variant="secondary">
                {t('operator-unlock.settings.cancel')}
              </Button>
              <Button className="h-14 px-6 text-lg" onClick={onConfirmUnpair} variant="destructive">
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
                          <Button className="h-12 px-5 text-base" onClick={onRetry} variant="secondary">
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
                              className="h-16 w-full justify-between px-5 text-left text-lg"
                              disabled={isCurrent || isSwitching}
                              key={till.id}
                              onClick={() => onSwitch(till.id)}
                              variant={isCurrent ? 'secondary' : 'outline'}
                            >
                              <span className="truncate">{till.name}</span>
                              {isCurrent ? (
                                <Badge variant="secondary">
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
                {canUnpair ? (
                  <div className="border-t border-border pt-4">
                    <Button
                      className="h-14 w-full text-lg"
                      disabled={isSwitching}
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
