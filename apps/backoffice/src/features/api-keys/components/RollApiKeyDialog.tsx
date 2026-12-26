import { zodResolver } from '@hookform/resolvers/zod';
import type { ApiKeyErrorKind, ApiKeyResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { formatDateTime } from '../../../lib/format.pure';
import { AMSTERDAM_TIME_ZONE } from '../../../lib/period.pure';
import {
  currentExpiry,
  expiryDay,
  expirySchema,
  wasUsedRecently,
  type ExpiryValue,
} from '../hooks/expiry.pure';
import { closesKey, rollErrorKey } from '../hooks/key-form.pure';
import { ExpiryField } from './ExpiryField';
import { ReloadNotice } from './ReloadNotice';
import { SecretStep } from './SecretStep';
import { SubmitButton } from './SubmitButton';

export interface RollApiKeyDialogProps {
  apiKey: ApiKeyResponse;
  secret: string | undefined;
  today: string;
  pending: boolean;
  error: ApiKeyErrorKind | null;
  notReloaded: boolean;
  onReload: () => void;
  onSubmit: (expiresOn: string | null) => void;
  onClose: () => void;
  onCloseAutoFocus?: (event: Event) => void;
}

const rollSchema = z.object({ expiry: expirySchema });

export function RollApiKeyDialog({
  apiKey,
  secret,
  today,
  pending,
  error,
  notReloaded,
  onReload,
  onSubmit,
  onClose,
  onCloseAutoFocus,
}: RollApiKeyDialogProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'api-keys' });
  const {
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<{ expiry: ExpiryValue }>({
    resolver: zodResolver(rollSchema),
    defaultValues: { expiry: currentExpiry(apiKey) },
  });
  const blocked = notReloaded || closesKey(error);
  const dateError = errors.expiry?.date?.message;
  const showsSecret = secret !== undefined;

  return (
    <Dialog busy={pending || showsSecret} onOpenChange={onClose} open>
      <DialogContent
        closeClassName={showsSecret ? 'hidden' : undefined}
        closeLabel={t('close')}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {showsSecret ? (
          <SecretStep onDone={onClose} secret={secret} />
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="wrap-anywhere">
                {t('roll.title', { name: apiKey.name })}
              </DialogTitle>
              <DialogDescription>
                {t('roll.body')}
                {wasUsedRecently(apiKey.lastUsedAt, today)
                  ? ` ${t('roll.lastUsed', {
                      date: formatDateTime(apiKey.lastUsedAt, i18n.language, AMSTERDAM_TIME_ZONE),
                    })}`
                  : null}
              </DialogDescription>
            </DialogHeader>
            <form
              className="flex flex-col gap-4"
              noValidate
              onSubmit={(event) => {
                if (pending || blocked) event.preventDefault();
                else void handleSubmit(({ expiry }) => onSubmit(expiryDay(expiry, today)))(event);
              }}
            >
              <Controller
                control={control}
                name="expiry"
                render={({ field }) => (
                  <ExpiryField
                    disabled={pending}
                    error={dateError ? t(`validation.${dateError}`) : undefined}
                    onChange={field.onChange}
                    today={today}
                    value={field.value}
                  />
                )}
              />
              {error ? <Alert variant="destructive">{t(rollErrorKey(error))}</Alert> : null}
              {notReloaded ? <ReloadNotice onReload={onReload} /> : null}
              <DialogFooter>
                <Button disabled={pending} onClick={onClose} type="button" variant="outline">
                  {t('actions.cancel')}
                </Button>
                <SubmitButton disabled={blocked} label={t('roll.submit')} pending={pending} />
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
