import { zodResolver } from '@hookform/resolvers/zod';
import { useCreatePointOfSale, type RoleResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Collapse,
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
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  attachableTo,
  createPosSchema,
  posErrorKey,
  toggleContainer,
  toggleId,
  type AttachedContainer,
  type CreatePosValues,
  type OrganOption,
  type PosListState,
} from '../hooks/pos.pure';
import { CashierRoleOptions } from './CashierRoleOptions';
import { ContainerPicker } from './ContainerPicker';
import { ModeCheckbox } from './ModeCheckbox';

export interface CreatePointOfSaleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  organs: readonly OrganOption[];
  canPickContainers: boolean;
  canPickRoles: boolean;
  rolesState: PosListState;
  roles: readonly RoleResponse[];
  onCreated: (posId: number) => void;
}

type CreateFormProps = Omit<CreatePointOfSaleDialogProps, 'open' | 'onOpenChange'> & {
  onBusyChange: (busy: boolean) => void;
  onCancel: () => void;
};

function CreatePointOfSaleForm({
  organs,
  canPickContainers,
  canPickRoles,
  rolesState,
  roles,
  onCreated,
  onBusyChange,
  onCancel,
}: CreateFormProps) {
  const { t } = useTranslation();
  const id = useId();
  const createPointOfSale = useCreatePointOfSale();
  const [containers, setContainers] = useState<readonly AttachedContainer[]>([]);
  const [cashierRoleIds, setCashierRoleIds] = useState<readonly number[]>([]);
  const onlyOrgan = organs.length === 1 ? organs[0] : undefined;
  const form = useForm<CreatePosValues>({
    resolver: zodResolver(createPosSchema),
    defaultValues: {
      ownerId: onlyOrgan ? String(onlyOrgan.id) : '',
      name: '',
      useAuthentication: false,
    },
  });
  const [ownerId, useAuthentication] = useWatch({
    control: form.control,
    name: ['ownerId', 'useAuthentication'],
  });
  const { errors } = form.formState;
  const submitting = createPointOfSale.isPending;

  function errorText(code: string | undefined): string | undefined {
    return code ? t(`points-of-sale.validation.${code}`) : undefined;
  }

  async function submit(values: CreatePosValues) {
    onBusyChange(true);
    const created = await createPointOfSale
      .mutateAsync({
        body: {
          ownerId: Number(values.ownerId),
          name: values.name,
          useAuthentication: values.useAuthentication,
          containers: containers.map((container) => container.id),
          cashierRoleIds: values.useAuthentication ? [] : [...cashierRoleIds],
        },
      })
      .catch(() => undefined);
    onBusyChange(false);
    if (created) onCreated(created.id);
  }

  return (
    <form
      className="flex flex-col gap-5"
      noValidate
      onSubmit={(event) => void form.handleSubmit(submit)(event)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Controller
          control={form.control}
          name="ownerId"
          render={({ field }) => (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-owner`} id={`${id}-owner-label`}>
                {t('points-of-sale.form.owner')}
              </Label>
              <Select
                onValueChange={(value) => {
                  field.onChange(value);
                  setContainers((current) => attachableTo(current, Number(value)));
                }}
                value={field.value}
              >
                <SelectTrigger
                  aria-describedby={errors.ownerId ? `${id}-owner-error` : undefined}
                  aria-invalid={errors.ownerId ? true : undefined}
                  aria-labelledby={`${id}-owner-label`}
                  id={`${id}-owner`}
                  ref={field.ref}
                >
                  <SelectValue placeholder={t('points-of-sale.form.ownerPlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {organs.map((organ) => (
                    <SelectItem key={organ.id} value={String(organ.id)}>
                      {organ.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {errors.ownerId ? (
                <p className="text-xs text-destructive" id={`${id}-owner-error`}>
                  {errorText(errors.ownerId.message)}
                </p>
              ) : null}
            </div>
          )}
        />
        <FormField
          error={errorText(errors.name?.message)}
          id={`${id}-name`}
          label={t('points-of-sale.form.name')}
        >
          <Input
            autoComplete="off"
            maxLength={64}
            placeholder={t('points-of-sale.form.namePlaceholder')}
            {...form.register('name')}
          />
        </FormField>
      </div>

      {canPickContainers ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium text-foreground">
            {t('points-of-sale.containers.title')}
          </legend>
          {ownerId ? (
            <ContainerPicker
              onToggle={(container) =>
                setContainers((current) => toggleContainer(current, container))
              }
              ownerId={Number(ownerId)}
              selected={containers}
            />
          ) : (
            <p className="text-sm text-muted-foreground">
              {t('points-of-sale.create.chooseOwnerFirst')}
            </p>
          )}
        </fieldset>
      ) : null}

      <Controller
        control={form.control}
        name="useAuthentication"
        render={({ field }) => (
          <div className="border-t border-border/70 pt-4">
            <ModeCheckbox checked={field.value} onChange={field.onChange} />
          </div>
        )}
      />

      {canPickRoles ? (
        <Collapse className="flex flex-col gap-1.5" open={!useAuthentication}>
          <p className="text-sm font-medium text-foreground">{t('points-of-sale.roles.title')}</p>
          <p className="text-xs text-muted-foreground">{t('points-of-sale.roles.hint')}</p>
          <div className="px-2">
            <CashierRoleOptions
              onToggle={(roleId) => setCashierRoleIds((current) => toggleId(current, roleId))}
              roles={roles}
              selectedIds={cashierRoleIds}
              state={rolesState}
            />
          </div>
        </Collapse>
      ) : null}

      {createPointOfSale.isError ? (
        <Alert variant="destructive">
          {t(`points-of-sale.errors.${posErrorKey(createPointOfSale.error)}`)}
        </Alert>
      ) : null}

      <div className="sticky bottom-0 -mx-5 flex justify-end gap-2 border-t border-border/70 bg-card px-5 py-4 sm:-mx-8 sm:px-8">
        <Button disabled={submitting} onClick={onCancel} variant="outline">
          {t('points-of-sale.actions.cancel')}
        </Button>
        <Button aria-busy={submitting || undefined} disabled={submitting} type="submit">
          {submitting ? (
            <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          ) : null}
          {submitting
            ? t('points-of-sale.actions.creating')
            : t('points-of-sale.actions.create')}
        </Button>
      </div>
    </form>
  );
}

export function CreatePointOfSaleDialog({
  open,
  onOpenChange,
  ...formProps
}: CreatePointOfSaleDialogProps) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);

  return (
    <Dialog onOpenChange={(next) => (busy ? undefined : onOpenChange(next))} open={open}>
      <DialogContent
        bodyClassName="pb-0 sm:pb-0"
        className="sm:max-w-xl"
        closeLabel={t('app.close')}
        layout="sheet"
      >
        <DialogHeader className="mb-5 pr-10">
          <DialogTitle>{t('points-of-sale.create.title')}</DialogTitle>
          <DialogDescription>{t('points-of-sale.create.description')}</DialogDescription>
        </DialogHeader>
        <CreatePointOfSaleForm
          {...formProps}
          onBusyChange={setBusy}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
