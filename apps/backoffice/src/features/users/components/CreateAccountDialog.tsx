import { zodResolver } from '@hookform/resolvers/zod';
import { useCreateUser, useUpdateUser, type UserResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';
import { useId, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  CREATE_ACCOUNT_TYPES,
  createAccountSchema,
  type CreateAccountFormValues,
} from '../hooks/users.pure';

export interface CreateAccountOutcome {
  activationFailed: boolean;
}

export interface CreateAccountDialogProps {
  open: boolean;
  canActivate: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (userId: number, outcome: CreateAccountOutcome) => void;
}

function defaultCreateValues(canActivate: boolean): CreateAccountFormValues {
  return {
    type: 'LOCAL_USER',
    firstName: '',
    lastName: '',
    nickname: '',
    email: '',
    ofAge: false,
    canGoIntoDebt: false,
    activateImmediately: canActivate,
  };
}

export function CreateAccountDialog({
  open,
  canActivate,
  onOpenChange,
  onCreated,
}: CreateAccountDialogProps) {
  const { t } = useTranslation();
  const id = useId();
  const createUser = useCreateUser();
  const updateUser = useUpdateUser(0);
  const [submitError, setSubmitError] = useState(false);

  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateAccountFormValues>({
    resolver: zodResolver(createAccountSchema),
    defaultValues: defaultCreateValues(canActivate),
  });

  const submitting = createUser.isPending || updateUser.isPending;

  function handleOpenChange(nextOpen: boolean) {
    if (submitting) return;
    if (!nextOpen) {
      reset(defaultCreateValues(canActivate));
      setSubmitError(false);
    }
    onOpenChange(nextOpen);
  }

  async function onSubmit(values: CreateAccountFormValues) {
    setSubmitError(false);
    let created: UserResponse;
    try {
      created = await createUser.mutateAsync({
        body: {
          type: values.type,
          firstName: values.firstName,
          lastName: values.lastName || undefined,
          nickname: values.nickname || undefined,
          email: values.email,
          ofAge: values.ofAge,
          canGoIntoDebt: values.canGoIntoDebt,
        },
      });
    } catch {
      setSubmitError(true);
      return;
    }

    let activationFailed = false;
    if (canActivate && values.activateImmediately) {
      try {
        await updateUser.mutateAsync({
          path: { id: created.id },
          body: { active: true },
        });
      } catch {
        activationFailed = true;
      }
    }

    reset(defaultCreateValues(canActivate));
    onOpenChange(false);
    onCreated(created.id, { activationFailed });
  }

  function validationText(message: string | undefined): string | undefined {
    return message ? t(`users.validation.${message}`) : undefined;
  }

  return (
    <Dialog onOpenChange={handleOpenChange} open={open}>
      <DialogContent closeLabel={t('users.actions.cancel')}>
        <DialogHeader>
          <DialogTitle>{t('users.create.title')}</DialogTitle>
          <DialogDescription>{t('users.create.description')}</DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-5"
          noValidate
          onSubmit={(event) => {
            if (submitting) {
              event.preventDefault();
            } else {
              void handleSubmit(onSubmit)(event);
            }
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-type`} id={`${id}-type-label`}>
              {t('users.create.type')}
            </Label>
            <Controller
              control={control}
              name="type"
              render={({ field }) => (
                <Select
                  disabled={submitting}
                  onValueChange={field.onChange}
                  value={field.value}
                >
                  <SelectTrigger
                    aria-labelledby={`${id}-type-label`}
                    id={`${id}-type`}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CREATE_ACCOUNT_TYPES.map((accountType) => (
                      <SelectItem key={accountType} value={accountType}>
                        {t(`users.types.${accountType}`)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          <div className="flex flex-col gap-4 border-t border-border/70 pt-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                error={validationText(errors.firstName?.message)}
                id={`${id}-first-name`}
                label={t('users.create.firstName')}
              >
                <Input
                  autoComplete="given-name"
                  disabled={submitting}
                  maxLength={64}
                  {...register('firstName')}
                />
              </FormField>

              <FormField
                error={validationText(errors.lastName?.message)}
                id={`${id}-last-name`}
                label={t('users.create.lastName')}
              >
                <Input
                  autoComplete="family-name"
                  disabled={submitting}
                  maxLength={64}
                  {...register('lastName')}
                />
              </FormField>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                error={validationText(errors.nickname?.message)}
                id={`${id}-nickname`}
                label={t('users.create.nickname')}
              >
                <Input
                  autoComplete="nickname"
                  disabled={submitting}
                  maxLength={64}
                  {...register('nickname')}
                />
              </FormField>

              <FormField
                error={validationText(errors.email?.message)}
                id={`${id}-email`}
                label={t('users.create.email')}
              >
                <Input
                  autoComplete="email"
                  disabled={submitting}
                  maxLength={64}
                  type="email"
                  {...register('email')}
                />
              </FormField>
            </div>
          </div>

          <div className="flex flex-col gap-2 border-t border-border/70 pt-4">
            <Controller
              control={control}
              name="ofAge"
              render={({ field }) => (
                <div className="flex items-center justify-between gap-4 rounded-lg border border-border/60 bg-muted/20 px-3.5 py-2.5 transition-colors duration-100 hover:border-border motion-reduce:transition-none">
                  <Label className="flex-1 cursor-pointer font-normal" htmlFor={`${id}-of-age`}>
                    {t('users.create.ofAge')}
                  </Label>
                  <Checkbox
                    checked={field.value}
                    disabled={submitting}
                    id={`${id}-of-age`}
                    onCheckedChange={(checked) => field.onChange(checked === true)}
                  />
                </div>
              )}
            />

            <Controller
              control={control}
              name="canGoIntoDebt"
              render={({ field }) => (
                <div className="flex items-center justify-between gap-4 rounded-lg border border-border/60 bg-muted/20 px-3.5 py-2.5 transition-colors duration-100 hover:border-border motion-reduce:transition-none">
                  <Label
                    className="flex-1 cursor-pointer font-normal"
                    htmlFor={`${id}-can-go-into-debt`}
                  >
                    {t('users.create.canGoIntoDebt')}
                  </Label>
                  <Checkbox
                    checked={field.value}
                    disabled={submitting}
                    id={`${id}-can-go-into-debt`}
                    onCheckedChange={(checked) => field.onChange(checked === true)}
                  />
                </div>
              )}
            />

            {canActivate ? (
              <Controller
                control={control}
                name="activateImmediately"
                render={({ field }) => (
                  <div className="flex items-center justify-between gap-4 rounded-lg border border-border/60 bg-muted/20 px-3.5 py-2.5 transition-colors duration-100 hover:border-border motion-reduce:transition-none">
                    <Label
                      className="flex-1 cursor-pointer font-normal"
                      htmlFor={`${id}-activate-immediately`}
                    >
                      {t('users.create.activateImmediately')}
                    </Label>
                    <Checkbox
                      checked={field.value}
                      disabled={submitting}
                      id={`${id}-activate-immediately`}
                      onCheckedChange={(checked) => field.onChange(checked === true)}
                    />
                  </div>
                )}
              />
            ) : null}
          </div>

          {submitError ? <Alert variant="destructive">{t('users.create.error')}</Alert> : null}

          <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
            <Button
              disabled={submitting}
              onClick={() => handleOpenChange(false)}
              type="button"
              variant="outline"
            >
              {t('users.actions.cancel')}
            </Button>
            <Button aria-busy={submitting || undefined} disabled={submitting} type="submit">
              {submitting ? (
                <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
              ) : null}
              {submitting ? t('users.create.submitting') : t('users.create.submit')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
