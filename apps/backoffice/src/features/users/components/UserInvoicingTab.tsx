import { zodResolver } from '@hookform/resolvers/zod';
import {
  useDeleteInvoiceUserDefaults,
  useInvoiceUserDefaults,
  useSession,
  useUpsertInvoiceUserDefaults,
  type InvoiceUserResponse,
  type UserResponse,
} from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  FormField,
  Input,
  Label,
  Skeleton,
} from '@sudosos/ui';
import { Trash2 } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { UnsavedChangesGuard } from '../../../layouts/UnsavedChangesGuard';
import { getApiErrorCode } from '../../../lib/api-error.pure';
import {
  invoiceDefaultsSchema,
  toInvoiceDefaultsValues,
  type InvoiceDefaultsFormValues,
} from '../hooks/users.pure';

const ADDRESS_FIELDS = [
  { name: 'street', wide: true },
  { name: 'postalCode', wide: false },
  { name: 'city', wide: false },
  { name: 'country', wide: false },
] as const;

const FIELD_NAMES = [...ADDRESS_FIELDS.map((field) => field.name), 'automatic'] as const;

const REPLACE_EDITS = { keepDirtyValues: false, keepFieldsRef: true };

interface ReadyProps {
  defaults: InvoiceUserResponse | null;
  canUpdate: boolean;
  canDelete: boolean;
  deleted: boolean;
  onSave: (values: InvoiceDefaultsFormValues) => Promise<void>;
  onClear: () => Promise<void>;
}

export type UserInvoicingFrameProps =
  | ({ state: 'ready' } & ReadyProps)
  | { state: 'loading'; canUpdate: boolean; deleted: boolean }
  | { state: 'failed'; onRetry: () => void };

function InvoicingCard({ children }: { children: ReactNode }) {
  const { t } = useTranslation();

  return (
    <Card data-testid="user-invoicing-card">
      <CardHeader className="pb-3">
        <CardTitle>{t('users.invoicing.title')}</CardTitle>
      </CardHeader>
      <CardContent className="pb-5">{children}</CardContent>
    </Card>
  );
}

function PermissionNotice() {
  const { t } = useTranslation();
  return <Alert variant="info">{t('users.invoicing.readOnly')}</Alert>;
}

function InvoicingSkeleton({ canUpdate, deleted }: { canUpdate: boolean; deleted: boolean }) {
  const { t } = useTranslation();

  return (
    <div aria-busy="true" className="space-y-4">
      {!deleted && !canUpdate ? <PermissionNotice /> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        {ADDRESS_FIELDS.map(({ name, wide }) => (
          <div
            className={wide ? 'flex flex-col gap-1 sm:col-span-2' : 'flex flex-col gap-1'}
            key={name}
          >
            <span className="text-sm font-medium leading-none">
              {t(`users.invoicing.${name}`)}
            </span>
            <Skeleton className="h-9 w-full" />
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Skeleton className="size-5 rounded" />
        <span className="text-sm font-medium leading-none">{t('users.invoicing.automatic')}</span>
      </div>
      {!deleted && canUpdate ? (
        <div className="flex justify-end border-t border-border/70 pt-3">
          <Skeleton className="h-8 w-28" />
        </div>
      ) : null}
    </div>
  );
}

interface ClearDetailsDialogProps {
  clearable: boolean;
  disabled: boolean;
  pending: boolean;
  onConfirm: () => Promise<boolean>;
  onCleared: () => void;
}

function ClearDetailsDialog({
  clearable,
  disabled,
  pending,
  onConfirm,
  onCleared,
}: ClearDetailsDialogProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const clearedRef = useRef(false);

  async function confirm() {
    clearedRef.current = await onConfirm();
    setOpen(false);
  }

  return (
    <Dialog onOpenChange={(next) => (pending ? undefined : setOpen(next))} open={open}>
      {clearable ? (
        <DialogTrigger asChild>
          <Button className="mr-auto" disabled={disabled} size="sm" type="button" variant="outline">
            <Trash2 aria-hidden="true" className="size-4 text-destructive" />
            {t('users.invoicing.clear')}
          </Button>
        </DialogTrigger>
      ) : null}
      <DialogContent
        closeLabel={t('users.actions.close')}
        onCloseAutoFocus={(event) => {
          if (!clearedRef.current) return;
          clearedRef.current = false;
          event.preventDefault();
          onCleared();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('users.invoicing.clearDialog.title')}</DialogTitle>
          <DialogDescription>{t('users.invoicing.clearDialog.description')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap justify-end gap-2 border-t border-border/70 pt-4">
          <Button disabled={pending} onClick={() => setOpen(false)} size="sm" variant="outline">
            {t('users.invoicing.clearDialog.keep')}
          </Button>
          <Button disabled={pending} onClick={() => void confirm()} size="sm" variant="destructive">
            {t('users.invoicing.clearDialog.confirm')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function InvoicingForm({ defaults, canUpdate, canDelete, deleted, onSave, onClear }: ReadyProps) {
  const { t } = useTranslation();
  const id = useId();
  const initial = toInvoiceDefaultsValues(defaults);
  const form = useForm<InvoiceDefaultsFormValues>({
    resolver: zodResolver(invoiceDefaultsSchema),
    defaultValues: initial,
    values: initial,
    resetOptions: { keepDirtyValues: true },
  });
  const { errors, isDirty } = form.formState;
  const [busy, setBusy] = useState<'save' | 'clear' | null>(null);
  const [failed, setFailed] = useState<'save' | 'clear' | null>(null);
  const busyRef = useRef(false);

  const editable = canUpdate && !deleted;
  const clearable = canDelete && !deleted && defaults !== null;

  async function run(action: 'save' | 'clear', mutate: () => Promise<void>): Promise<boolean> {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(action);
    setFailed(null);
    try {
      await mutate();
      return true;
    } catch {
      setFailed(action);
      return false;
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  async function save(values: InvoiceDefaultsFormValues) {
    if (!(await run('save', () => onSave(values)))) return;
    for (const name of FIELD_NAMES) form.resetField(name, { defaultValue: values[name] });
  }

  async function clear() {
    const cleared = await run('clear', onClear);
    if (cleared) form.reset(toInvoiceDefaultsValues(null), REPLACE_EDITS);
    return cleared;
  }

  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={(event) => void form.handleSubmit(save)(event)}
    >
      <UnsavedChangesGuard dirty={editable && isDirty} />
      {!deleted && !canUpdate ? <PermissionNotice /> : null}
      {failed ? <Alert variant="destructive">{t(`users.invoicing.${failed}Error`)}</Alert> : null}
      <fieldset className="space-y-4" disabled={!editable || busy !== null}>
        <div className="grid gap-3 sm:grid-cols-2">
          {ADDRESS_FIELDS.map(({ name, wide }) => {
            const code = errors[name]?.message;
            return (
              <FormField
                className={wide ? 'gap-1 sm:col-span-2' : 'gap-1'}
                error={code ? t(`users.validation.${code}`) : undefined}
                id={`${id}-${name}`}
                key={name}
                label={t(`users.invoicing.${name}`)}
              >
                <Input className="h-9" maxLength={255} {...form.register(name)} />
              </FormField>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <Controller
            control={form.control}
            name="automatic"
            render={({ field }) => (
              <Checkbox
                checked={field.value}
                id={`${id}-automatic`}
                onCheckedChange={(checked) => field.onChange(checked === true)}
                ref={field.ref}
              />
            )}
          />
          <Label htmlFor={`${id}-automatic`}>{t('users.invoicing.automatic')}</Label>
        </div>
      </fieldset>
      {editable || clearable ? (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-3">
          <ClearDetailsDialog
            clearable={clearable}
            disabled={busy !== null}
            onCleared={() => form.setFocus('street')}
            onConfirm={clear}
            pending={busy === 'clear'}
          />
          {editable ? (
            <Button disabled={!isDirty || busy !== null} size="sm" type="submit">
              {t('users.actions.save')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

export function UserInvoicingFrame(props: UserInvoicingFrameProps) {
  const { t } = useTranslation();

  return (
    <InvoicingCard>
      {props.state === 'loading' ? (
        <InvoicingSkeleton canUpdate={props.canUpdate} deleted={props.deleted} />
      ) : props.state === 'failed' ? (
        <Alert variant="destructive">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{t('users.invoicing.loadError')}</span>
            <Button onClick={props.onRetry} size="sm" variant="outline">
              {t('users.actions.retry')}
            </Button>
          </div>
        </Alert>
      ) : (
        <InvoicingForm {...props} />
      )}
    </InvoicingCard>
  );
}

export function UserInvoicingTab({ user }: { user: UserResponse }) {
  const { can } = useSession();
  const query = useInvoiceUserDefaults(user.id);
  const upsert = useUpsertInvoiceUserDefaults(user.id);
  const remove = useDeleteInvoiceUserDefaults(user.id);
  const canUpdate = can('update', 'all', 'Invoice', '*');
  const deleted = Boolean(user.deleted);

  if (query.data === undefined) {
    return query.isError ? (
      <UserInvoicingFrame onRetry={() => void query.refetch()} state="failed" />
    ) : (
      <UserInvoicingFrame canUpdate={canUpdate} deleted={deleted} state="loading" />
    );
  }

  return (
    <UserInvoicingFrame
      canDelete={can('delete', 'all', 'Invoice', '*')}
      canUpdate={canUpdate}
      defaults={query.data}
      deleted={deleted}
      key={user.id}
      onClear={async () => {
        try {
          await remove.mutateAsync({ path: { id: user.id } });
        } catch (error) {
          if (getApiErrorCode(error) !== 'INVOICE_USER_NOT_FOUND') throw error;
          void query.refetch();
        }
      }}
      onSave={async (body) => {
        await upsert.mutateAsync({ path: { id: user.id }, body });
      }}
      state="ready"
    />
  );
}
