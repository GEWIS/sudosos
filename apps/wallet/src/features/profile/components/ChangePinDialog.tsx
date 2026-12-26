import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  FormField,
  Input,
} from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';
import { useId } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { pinFormSchema, type PinFormInput } from '../hooks/pin-form.pure';
import type { PinControl } from '../hooks/useTillActions';

export type ChangePinDialogProps = PinControl;

export function ChangePinDialog({ open, onOpenChange, pending, failed, onSubmit }: ChangePinDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  return (
    <Dialog busy={pending} open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button className="h-11">{t('till.changePin')}</Button>
      </DialogTrigger>
      <DialogContent layout="sheet" aria-describedby={undefined} closeLabel={t('close')}>
        <DialogTitle className="pr-10">{t('till.changePin')}</DialogTitle>
        <PinForm pending={pending} failed={failed} onSubmit={onSubmit} />
      </DialogContent>
    </Dialog>
  );
}

function PinForm({ pending, failed, onSubmit }: Pick<PinControl, 'pending' | 'failed' | 'onSubmit'>) {
  const { t } = useTranslation(undefined, { keyPrefix: 'profile' });
  const id = useId();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<PinFormInput>({ resolver: zodResolver(pinFormSchema), defaultValues: { pin: '', repeat: '' } });
  const field = {
    type: 'password',
    inputMode: 'numeric',
    autoComplete: 'new-password',
    className: 'h-11 text-base tracking-widest',
  } as const;

  return (
    <form
      className="mt-5 grid gap-4"
      noValidate
      onSubmit={(event) => {
        if (pending) event.preventDefault();
        else void handleSubmit(({ pin }) => onSubmit(pin))(event);
      }}
    >
      <FormField id={`${id}-pin`} label={t('till.newPin')} error={errors.pin?.message && t(errors.pin.message)}>
        <Input {...field} readOnly={pending} {...register('pin')} />
      </FormField>
      <FormField id={`${id}-repeat`} label={t('till.repeatPin')} error={errors.repeat?.message && t(errors.repeat.message)}>
        <Input {...field} readOnly={pending} {...register('repeat')} />
      </FormField>
      {failed ? <Alert variant="destructive">{t('saveFailed')}</Alert> : null}
      <Button
        aria-busy={pending || undefined}
        aria-disabled={pending || undefined}
        className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
        size="lg"
        type="submit"
      >
        {pending ? <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" /> : null}
        {t('till.changePin')}
      </Button>
    </form>
  );
}
