import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  RadioGroup,
} from '@sudosos/ui';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { formatEurosFromCents } from '../../../lib/format.pure';
import {
  mapTransferError,
  parseEurosToCents,
  transferFormDefaults,
  transferFormSchema,
  type TransferDirection,
  type TransferFormValues,
} from '../hooks/transferForm.pure';
import { AccountPicker } from '../../../lib/AccountPicker';

export interface NewTransferDialogProps {
  canListUsers: boolean;
  onClose: () => void;
  onCreate: (values: TransferFormValues) => Promise<void>;
}

export function NewTransferDialog({ canListUsers, onClose, onCreate }: NewTransferDialogProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const [saving, setSaving] = useState(false);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [fromName, setFromName] = useState('');
  const [toName, setToName] = useState('');
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    control,
    formState: { errors },
  } = useForm<TransferFormValues>({
    resolver: zodResolver(transferFormSchema),
    defaultValues: transferFormDefaults(),
  });
  const direction = useWatch({ control, name: 'direction' });
  const fromValue = useWatch({ control, name: 'fromId' });
  const toValue = useWatch({ control, name: 'toId' });
  const amountValue = useWatch({ control, name: 'amount' });
  const fromId = fromValue ? Number.parseInt(fromValue, 10) : undefined;
  const toId = toValue ? Number.parseInt(toValue, 10) : undefined;
  const amountCents = parseEurosToCents(amountValue);
  const allowedTypes = ['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE', 'ORGAN'];

  function changeDirection(next: TransferDirection): void {
    setValue('direction', next, { shouldValidate: true });
    setValue('fromId', undefined);
    setValue('toId', undefined);
    setFromName('');
    setToName('');
    setGeneralError(null);
  }

  const submit = handleSubmit(async (formValues) => {
    setSaving(true);
    setGeneralError(null);
    try {
      await onCreate(formValues);
    } catch (error) {
      const mapped = mapTransferError(error);
      const field =
        mapped.field === 'accounts'
          ? formValues.direction === 'debit'
            ? 'fromId'
            : 'toId'
          : mapped.field === 'general'
            ? null
            : mapped.field;
      if (field) {
        setError(field, { type: 'server', message: mapped.key });
      } else {
        setGeneralError(mapped.key);
      }
    } finally {
      setSaving(false);
    }
  });

  const fieldError = (message: string | undefined) =>
    message ? t(message, { defaultValue: t('transfer.validation.generic') }) : null;

  return (
    <Dialog
      busy={saving}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
      open
    >
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto" closeLabel={t('actions.close')}>
        <DialogHeader>
          <DialogTitle>{t('newTransfer.title')}</DialogTitle>
          <DialogDescription>{t('newTransfer.description')}</DialogDescription>
        </DialogHeader>

        <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
          <RadioGroup
            disabled={saving}
            legend={t('newTransfer.direction')}
            onValueChange={(next) => changeDirection(next)}
            options={[
              {
                value: 'credit',
                label: t('newTransfer.credit'),
              },
              {
                value: 'debit',
                label: t('newTransfer.debit'),
              },
              {
                value: 'between',
                label: t('newTransfer.between'),
              },
            ]}
            value={direction}
          />

          {direction === 'debit' || direction === 'between' ? (
            <div className="flex flex-col gap-1.5">
              <AccountPicker
                keyPrefix="transactions-transfers"
                allowedTypes={allowedTypes}
                enabled={canListUsers}
                excludeIds={toId !== undefined ? [toId] : []}
                key={`new-from-${fromId ?? 'none'}`}
                label={direction === 'between' ? t('newTransfer.fromAccount') : t('newTransfer.account')}
                onChange={(id) => {
                  setValue('fromId', id !== undefined ? String(id) : undefined, {
                    shouldValidate: true,
                  });
                  if (id === undefined) setFromName('');
                }}
                onPickUser={(user) => setFromName(user.label)}
                selectedLabel={fromName}
                value={fromId}
              />
              {fieldError(errors.fromId?.message) ? (
                <p className="text-sm text-destructive" role="alert">
                  {fieldError(errors.fromId?.message)}
                </p>
              ) : null}
            </div>
          ) : null}

          {direction === 'credit' || direction === 'between' ? (
            <div className="flex flex-col gap-1.5">
              <AccountPicker
                keyPrefix="transactions-transfers"
                allowedTypes={allowedTypes}
                enabled={canListUsers}
                excludeIds={fromId !== undefined ? [fromId] : []}
                key={`new-to-${toId ?? 'none'}`}
                label={direction === 'between' ? t('newTransfer.toAccount') : t('newTransfer.account')}
                onChange={(id) => {
                  setValue('toId', id !== undefined ? String(id) : undefined, {
                    shouldValidate: true,
                  });
                  if (id === undefined) setToName('');
                }}
                onPickUser={(user) => setToName(user.label)}
                selectedLabel={toName}
                value={toId}
              />
              {fieldError(errors.toId?.message) ? (
                <p className="text-sm text-destructive" role="alert">
                  {fieldError(errors.toId?.message)}
                </p>
              ) : null}
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-transfer-amount">{t('newTransfer.amount')}</Label>
            <Input id="new-transfer-amount" inputMode="decimal" placeholder="5.00" {...register('amount')} />
            {fieldError(errors.amount?.message) ? (
              <p className="text-sm text-destructive" role="alert">
                {fieldError(errors.amount?.message)}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-transfer-description">{t('newTransfer.descriptionLabel')}</Label>
            <Input
              id="new-transfer-description"
              maxLength={255}
              placeholder={t('newTransfer.descriptionPlaceholder')}
              {...register('description')}
            />
            {fieldError(errors.description?.message) ? (
              <p className="text-sm text-destructive" role="alert">
                {fieldError(errors.description?.message)}
              </p>
            ) : null}
          </div>

          {amountCents !== null && amountCents > 0 ? (
            <p className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground" role="status">
              {direction === 'credit' && toName !== ''
                ? t('newTransfer.confirmCredit', {
                    amount: formatEurosFromCents(amountCents, i18n.language),
                    name: toName,
                  })
                : direction === 'debit' && fromName !== ''
                  ? t('newTransfer.confirmDebit', {
                      amount: formatEurosFromCents(amountCents, i18n.language),
                      name: fromName,
                    })
                  : direction === 'between' && fromName !== '' && toName !== ''
                    ? t('newTransfer.confirmBetween', {
                        amount: formatEurosFromCents(amountCents, i18n.language),
                        from: fromName,
                        to: toName,
                      })
                    : null}
            </p>
          ) : null}

          {generalError ? <Alert variant="destructive">{t(generalError)}</Alert> : null}

          <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
            <Button disabled={saving} onClick={onClose} variant="outline">
              {t('actions.cancel')}
            </Button>
            <Button disabled={saving} type="submit">
              {saving ? t('actions.creating') : t('actions.createTransfer')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
