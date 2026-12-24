import { zodResolver } from '@hookform/resolvers/zod';
import type { TillPairingFailure } from '@sudosos/api';
import { Alert, Button, FormField, Input } from '@sudosos/ui';
import { useId } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { pairFailureKey } from '../hooks/pair-failure.pure';
import { pairFormSchema, type PairFormInput, type PairFormValues } from '../hooks/pair-form.pure';
import { preselectedTillId, type PairableTill } from '../hooks/till-groups.pure';
import { TillChoice } from './TillChoice';

export interface PairFormProps {
  tills: readonly PairableTill[] | null;
  onSubmit: (values: PairFormValues) => Promise<TillPairingFailure | null>;
}

export function PairForm({ tills, onSubmit }: PairFormProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'pair' });
  const id = useId();
  const {
    control,
    register,
    handleSubmit,
    setError,
    setFocus,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<PairFormInput, unknown, PairFormValues>({
    resolver: zodResolver(pairFormSchema((tills ?? []).map((till) => till.id))),
    defaultValues: { tillId: preselectedTillId(tills ?? []), code: '' },
  });

  const submit = handleSubmit(async (values) => {
    const failure = await onSubmit(values);
    if (!failure) return;
    if (failure === 'session-ended') setValue('code', '');
    if (failure === 'session-ended' || failure === 'wrong-code') setFocus('code');
    setError('root', { message: pairFailureKey(failure) });
  });

  return (
    <form className="grid gap-5" noValidate onSubmit={(event) => void submit(event)}>
      <Controller
        control={control}
        name="tillId"
        render={({ field }) => (
          <TillChoice
            error={errors.tillId?.message && t(errors.tillId.message)}
            name={field.name}
            onBlur={field.onBlur}
            onChange={field.onChange}
            tills={tills}
            value={field.value}
          />
        )}
      />
      <div className="grid gap-4 border-t border-border pt-5">
        <Alert role="note" variant="warning">
          {t('warning')}
        </Alert>
        <FormField
          description={t('codeHint')}
          error={errors.code?.message && t(errors.code.message)}
          id={`${id}-code`}
          label={t('code')}
        >
          <Input
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            className="h-12 text-base uppercase tracking-widest"
            disabled={tills === null}
            readOnly={isSubmitting}
            spellCheck={false}
            {...register('code')}
          />
        </FormField>
        {errors.root?.message ? <Alert variant="destructive">{t(errors.root.message)}</Alert> : null}
        <Button
          className="w-full sm:w-auto sm:justify-self-end"
          disabled={tills === null || isSubmitting}
          size="lg"
          type="submit"
        >
          {isSubmitting ? t('submitting') : t('submit')}
        </Button>
      </div>
    </form>
  );
}
