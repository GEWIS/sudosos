import { zodResolver } from '@hookform/resolvers/zod';
import { useRequestPasswordReset } from '@sudosos/api';
import { Alert, Button, FormField, Input } from '@sudosos/ui';
import { useForm } from 'react-hook-form';
import { passwordResetErrorKey } from '../errors';
import { fieldError, useAuthTranslation } from '../i18n';
import { passwordResetRequestSchema, type PasswordResetRequestInput } from '../schemas';

/** `POST /authentication/local/reset`. The answer never tells whether the account exists. */
export function PasswordResetRequestForm() {
  const t = useAuthTranslation();
  const request = useRequestPasswordReset();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<PasswordResetRequestInput>({
    resolver: zodResolver(passwordResetRequestSchema),
    defaultValues: { accountMail: '' },
  });

  const onSubmit = handleSubmit((body) => request.mutate({ body }));

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
      {request.isSuccess ? <Alert variant="success">{t('resetRequest.sent')}</Alert> : null}
      {request.error ? (
        <Alert variant="destructive">{t(passwordResetErrorKey(request.error))}</Alert>
      ) : null}
      <FormField
        error={fieldError(t, errors.accountMail?.message)}
        id="reset-account-mail"
        label={t('resetRequest.email')}
      >
        <Input autoComplete="email" type="email" {...register('accountMail')} />
      </FormField>
      <Button className="w-full" disabled={request.isPending} type="submit">
        {request.isPending ? t('resetRequest.submitting') : t('resetRequest.submit')}
      </Button>
    </form>
  );
}
