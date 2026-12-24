import { zodResolver } from '@hookform/resolvers/zod';
import { payoutBankAccountFields } from '@sudosos/api';
import { Alert, Button, DialogClose, FormField, Input, Money } from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';
import { useId } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { payoutMessage, type PayoutConsequence } from './payouts.pure';
import type { PayoutRequestControl } from './usePayoutRequest';

const schema = z.object(payoutBankAccountFields);

export interface PayoutRequestFormProps extends PayoutRequestControl {
  cents: number;
  accountHolder: string;
  consequences: readonly PayoutConsequence[];
}

export function PayoutRequestForm({ cents, accountHolder, consequences, pending, error, send }: PayoutRequestFormProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'payouts' });
  const id = useId();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { bankAccountName: accountHolder, bankAccountNumber: '' },
  });
  const fieldError = (message?: string) => (message ? t(`form.validation.${message}`) : undefined);

  const submit = handleSubmit(async (account) => {
    if ((await send(account)) === 'validation') {
      setError('bankAccountNumber', { message: 'ibanInvalid' }, { shouldFocus: true });
    }
  });

  return (
    <form className="mt-5 grid gap-4" noValidate onSubmit={(event) => void submit(event)}>
      <dl className="flex items-baseline justify-between gap-4 border-y border-border py-3">
        <dt>{t('form.amount')}</dt>
        <dd>
          <Money className="text-xl font-semibold" cents={cents} locale={i18n.language} />
        </dd>
      </dl>
      <FormField error={fieldError(errors.bankAccountName?.message)} id={`${id}-name`} label={t('form.name')}>
        <Input autoComplete="name" className="h-11" {...register('bankAccountName')} />
      </FormField>
      <FormField error={fieldError(errors.bankAccountNumber?.message)} id={`${id}-iban`} label={t('form.iban')}>
        <Input
          autoCapitalize="characters"
          autoComplete="off"
          className="h-11"
          placeholder="NL00 BANK 0123 4567 89"
          spellCheck={false}
          {...register('bankAccountNumber')}
        />
      </FormField>
      <ul className="grid list-disc gap-1.5 pl-5 text-sm leading-6" data-testid="payout-consequences">
        {consequences.map((consequence) => (
          <li key={consequence}>{t(`form.consequences.${consequence}`)}</li>
        ))}
      </ul>
      {error && error !== 'validation' ? (
        <Alert variant="destructive">{t(`errors.${payoutMessage(error)}`)}</Alert>
      ) : null}
      <div className="mt-2 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <DialogClose asChild>
          <Button className="h-11" disabled={pending} type="button" variant="outline">
            {t('form.back')}
          </Button>
        </DialogClose>
        <Button aria-busy={pending || undefined} className="h-11" disabled={pending} type="submit">
          {pending ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : null}
          {t('form.submit')}
        </Button>
      </div>
    </form>
  );
}
