import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Label,
  RadioGroup,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  type RadioGroupOption,
} from '@sudosos/ui';
import { LoaderCircle } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  hasPermission,
  type PermissionKey,
  type PermissionRow,
} from '../hooks/permission-rows.pure';
import type { AddPermissionError } from '../hooks/role-form.pure';
import {
  chooseAction,
  chooseEntity,
  chooseScope,
  draftOptions,
  EMPTY_PERMISSION_DRAFT,
  permissionToAdd,
  type PermissionChoice,
} from '../hooks/vocabulary.pure';

export interface AddPermissionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  state: 'loading' | 'error' | 'ready';
  onRetry: () => void;
  choices: readonly PermissionChoice[];
  existing: readonly PermissionKey[];
  pending: boolean;
  error: AddPermissionError | null;
  onSubmit: (permission: PermissionRow) => void;
}

interface ChoiceSelectProps {
  label: string;
  placeholder: string;
  options: readonly { value: string; label: string }[];
  value: string;
  loading: boolean;
  disabled: boolean;
  onValueChange: (value: string) => void;
}

function ChoiceSelect({
  label,
  placeholder,
  options,
  value,
  loading,
  disabled,
  onValueChange,
}: ChoiceSelectProps) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {loading ? (
        <Skeleton className="h-10 w-full rounded-lg" />
      ) : (
        <Select disabled={disabled} onValueChange={onValueChange} value={value}>
          <SelectTrigger id={id}>
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  );
}

const GROUP_LABEL = 'text-sm font-medium leading-none text-foreground';

type FieldsMode = 'all' | 'named';

interface AddPermissionFormProps
  extends Pick<AddPermissionDialogProps, 'choices' | 'existing' | 'pending' | 'error' | 'onSubmit'> {
  loading: boolean;
  onCancel: () => void;
}

function AddPermissionForm({
  loading,
  choices,
  existing,
  pending,
  error,
  onSubmit,
  onCancel,
}: AddPermissionFormProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });
  const id = useId();
  const [draft, setDraft] = useState(EMPTY_PERMISSION_DRAFT);
  const [progress, setProgress] = useState<'untouched' | 'changed' | 'submitted'>('untouched');

  const { actions, scopes, scope } = draftOptions(choices, draft);
  const permission = permissionToAdd(choices, draft);
  const shownError = progress === 'changed' ? null : error;
  const isOwnAddition = progress === 'submitted' && error === null;
  const duplicate =
    shownError === 'duplicate-permission' || (!isOwnAddition && hasPermission(existing, draft));

  const fieldsMode: FieldsMode = draft.attributes.includes('*') ? 'all' : 'named';
  const fieldsOptions: RadioGroupOption<FieldsMode>[] = [];
  if (scope?.allFields) fieldsOptions.push({ value: 'all', label: t('permissions.allFields') });
  if (scope && scope.attributes.length > 0) {
    fieldsOptions.push({ value: 'named', label: t('addPermission.onlyTheseFields') });
  }

  function change(next: PermissionRow) {
    setDraft(next);
    setProgress('changed');
  }

  function toggleField(field: string, checked: boolean) {
    const others = draft.attributes.filter((attribute) => attribute !== field);
    change({ ...draft, attributes: checked ? [...others, field] : others });
  }

  return (
    <div aria-busy={loading || undefined} className="flex min-w-0 flex-col gap-5">
      {loading ? (
        <p className="sr-only" role="status">
          {t('addPermission.loading')}
        </p>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <ChoiceSelect
          disabled={pending}
          label={t('addPermission.resource')}
          loading={loading}
          onValueChange={(entity) => change(chooseEntity(choices, entity))}
          options={choices.map(({ entity }) => ({ value: entity, label: entity }))}
          placeholder={t('addPermission.resourcePlaceholder')}
          value={draft.entity}
        />
        <ChoiceSelect
          disabled={pending || actions.length === 0}
          label={t('addPermission.action')}
          loading={loading}
          onValueChange={(action) => change(chooseAction(choices, draft, action))}
          options={actions.map(({ action }) => ({
            value: action,
            label: t(`actionNames.${action}`),
          }))}
          placeholder={t('addPermission.actionPlaceholder')}
          value={draft.action}
        />
      </div>

      {scopes.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <span className={GROUP_LABEL} id={`${id}-scope`}>
            {t('addPermission.scope')}
          </span>
          <RadioGroup
            className="-mx-3 text-sm"
            labelledBy={`${id}-scope`}
            onValueChange={(relation) => change(chooseScope(choices, draft, relation))}
            options={scopes.map(({ relation }) => ({
              value: relation,
              label: t(`scopes.${relation}`),
            }))}
            pending={pending}
            value={scope?.relation ?? null}
          />
        </div>
      ) : null}

      {scope ? (
        <div className="flex flex-col gap-1.5">
          <span className={GROUP_LABEL} id={`${id}-fields`}>
            {t('addPermission.fields')}
          </span>
          <RadioGroup
            className="-mx-3 text-sm sm:grid-cols-2"
            labelledBy={`${id}-fields`}
            onValueChange={(mode) =>
              change({ ...draft, attributes: mode === 'all' ? ['*'] : [] })
            }
            options={fieldsOptions}
            pending={pending}
            value={fieldsMode}
          />
          {fieldsMode === 'named' ? (
            <div
              aria-label={t('addPermission.onlyTheseFields')}
              className="grid gap-x-4 gap-y-3 py-1 sm:grid-cols-2"
              role="group"
            >
              {scope.attributes.map((attribute) => (
                <div className="flex min-w-0 items-center gap-3" key={attribute}>
                  <Checkbox
                    checked={draft.attributes.includes(attribute)}
                    disabled={pending}
                    id={`${id}-field-${attribute}`}
                    onCheckedChange={(checked) => toggleField(attribute, checked === true)}
                  />
                  <Label
                    className="min-w-0 cursor-pointer font-normal break-words"
                    htmlFor={`${id}-field-${attribute}`}
                  >
                    {attribute}
                  </Label>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {duplicate ? <Alert variant="warning">{t('errors.duplicatePermission')}</Alert> : null}
      {shownError === 'escalation' ? (
        <Alert variant="destructive">{t('errors.escalation')}</Alert>
      ) : null}
      {shownError === 'changed-concurrently' ? (
        <Alert variant="warning">{t('errors.changedConcurrently')}</Alert>
      ) : null}
      {shownError === 'failed' ? (
        <Alert variant="destructive">{t('errors.saveFailed')}</Alert>
      ) : null}

      <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
        <Button disabled={pending} onClick={onCancel} type="button" variant="outline">
          {t('actions.cancel')}
        </Button>
        <Button
          aria-busy={pending || undefined}
          aria-disabled={pending || undefined}
          className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
          disabled={permission === null || duplicate}
          onClick={() => {
            if (pending || !permission) return;
            setProgress('submitted');
            onSubmit(permission);
          }}
          type="button"
        >
          {pending ? (
            <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          ) : null}
          {t('addPermission.submit')}
        </Button>
      </div>
    </div>
  );
}

export function AddPermissionDialog({
  open,
  onOpenChange,
  state,
  onRetry,
  choices,
  existing,
  pending,
  error,
  onSubmit,
}: AddPermissionDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'access-control' });

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (!pending) onOpenChange(nextOpen);
      }}
      open={open}
    >
      <DialogContent
        aria-describedby={undefined}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        closeLabel={t('close')}
      >
        <DialogHeader>
          <DialogTitle>{t('addPermission.title')}</DialogTitle>
        </DialogHeader>
        {state === 'error' ? (
          <Alert variant="destructive">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>{t('addPermission.loadError')}</span>
              <Button onClick={onRetry} size="sm" type="button" variant="outline">
                {t('actions.retry')}
              </Button>
            </div>
          </Alert>
        ) : state === 'ready' && choices.length === 0 ? (
          <Alert>{t('errors.escalation')}</Alert>
        ) : (
          <AddPermissionForm
            choices={choices}
            error={error}
            existing={existing}
            loading={state === 'loading'}
            onCancel={() => onOpenChange(false)}
            onSubmit={onSubmit}
            pending={pending}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
