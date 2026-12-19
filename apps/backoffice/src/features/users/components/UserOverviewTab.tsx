import {
  useDeleteUser,
  usePatchUserType,
  useUpdateUser,
  type BalanceResponse,
  type UserResponse,
} from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Label,
  Switch,
} from '@sudosos/ui';
import { ArrowLeftRight, CheckCircle2, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  buildUpdateUserDiff,
  formatUserFullName,
  getApiErrorCode,
  isExpiryDateWithinLimit,
  isLocalUserType,
  isValidEmailFormat,
  maxExpiryDateValue,
  userToFormValues,
  type EditableUserFormValues,
} from '../hooks/users.pure';

export interface UserOverviewTabProps {
  user: UserResponse;
  relation: 'organ' | 'own' | 'all';
  balance?: BalanceResponse;
  canReadBalance: boolean;
  isSelf: boolean;
  canUpdateField: (field: keyof EditableUserFormValues) => boolean;
  canConvertType: boolean;
  canDelete: boolean;
  onDeleted: () => void;
}

type FieldErrors = Partial<Record<keyof EditableUserFormValues, string>>;

interface ProfileFormProps {
  user: UserResponse;
  canUpdateField: (field: keyof EditableUserFormValues) => boolean;
  saved: boolean;
  onSavedChange: (saved: boolean) => void;
}

const OPTIONAL_EMAIL_TYPES = new Set(['ORGAN', 'INTEGRATION', 'VOUCHER']);

function ReadOnlyTextField({
  label,
  value,
  fieldKey,
}: {
  label: string;
  value: string;
  fieldKey: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium text-foreground">{label}</span>
      <p
        className="flex min-h-9 items-center text-sm text-muted-foreground"
        data-testid={`readonly-${fieldKey}`}
      >
        {value || '-'}
      </p>
    </div>
  );
}

function SwitchSettingRow({
  id,
  label,
  hint,
  checked,
  disabled,
  fullWidth = false,
  onCheckedChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  disabled: boolean;
  fullWidth?: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const alignmentClass = fullWidth ? 'items-start sm:col-span-2' : 'items-center';
  const interactiveClass = disabled ? 'opacity-70' : '';

  return (
    <div className={`flex justify-between gap-4 py-1.5 ${alignmentClass} ${interactiveClass}`}>
      <div className="space-y-0.5">
        <Label className={disabled ? 'cursor-not-allowed' : 'cursor-pointer'} htmlFor={id}>
          {label}
        </Label>
        {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
      </div>
      <Switch
        checked={checked}
        disabled={disabled}
        id={id}
        onCheckedChange={onCheckedChange}
      />
    </div>
  );
}

function ProfileSettingsForm({
  user,
  canUpdateField,
  saved,
  onSavedChange,
}: ProfileFormProps) {
  const { t } = useTranslation();
  const baseId = useId();
  const [values, setValues] = useState<EditableUserFormValues>(() => userToFormValues(user));
  const [errors, setErrors] = useState<FieldErrors>({});
  const updateUser = useUpdateUser(user.id);

  const isLocal = isLocalUserType(user.type);
  const isOrgan = user.type === 'ORGAN';
  const visibleFields: (keyof EditableUserFormValues)[] = [
    'firstName',
    'lastName',
    'nickname',
    'email',
    'active',
    'ofAge',
    'canGoIntoDebt',
    'extensiveDataProcessing',
    ...(isLocal ? (['expiryDate'] as const) : []),
    ...(isOrgan ? (['productSelfService'] as const) : []),
  ];
  const hasAnyEditableField = visibleFields.some((field) => canUpdateField(field));
  const diff = buildUpdateUserDiff(user, values, canUpdateField);
  const showConsentWarning =
    Boolean(user.extensiveDataProcessing) && !values.extensiveDataProcessing;

  function setField<K extends keyof EditableUserFormValues>(
    field: K,
    nextValue: EditableUserFormValues[K],
  ) {
    setValues((current) => ({ ...current, [field]: nextValue }));
    onSavedChange(false);
    if (errors[field]) {
      setErrors((current) => {
        const next = { ...current };
        delete next[field];
        return next;
      });
    }
    if (updateUser.isError) {
      updateUser.reset();
    }
  }

  function validate(): FieldErrors {
    const nextErrors: FieldErrors = {};

    if (canUpdateField('firstName')) {
      if (values.firstName.trim().length === 0) {
        nextErrors.firstName = t('users.validation.firstNameRequired');
      } else if (values.firstName.length > 64) {
        nextErrors.firstName = t('users.validation.firstNameTooLong');
      }
    }

    if (canUpdateField('lastName') && values.lastName.length > 64) {
      nextErrors.lastName = t('users.validation.lastNameTooLong');
    }

    if (canUpdateField('nickname') && values.nickname.length > 64) {
      nextErrors.nickname = t('users.validation.nicknameTooLong');
    }

    if (canUpdateField('email')) {
      const trimmedEmail = values.email.trim();
      if (trimmedEmail.length === 0) {
        if (isLocal || (!OPTIONAL_EMAIL_TYPES.has(user.type) && values.email !== (user.email ?? ''))) {
          nextErrors.email = t('users.validation.emailRequired');
        }
      } else if (trimmedEmail.length > 64) {
        nextErrors.email = t('users.validation.emailTooLong');
      } else if (!isValidEmailFormat(trimmedEmail)) {
        nextErrors.email = t('users.validation.emailInvalid');
      }
    }

    if (isLocal && canUpdateField('expiryDate') && !isExpiryDateWithinLimit(values.expiryDate)) {
      nextErrors.expiryDate = t('users.validation.expiryTooFar');
    }

    return nextErrors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (updateUser.isPending) return;

    onSavedChange(false);
    const nextErrors = validate();
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const patch = buildUpdateUserDiff(user, values, canUpdateField);
    if (patch === null) return;

    setErrors({});
    try {
      await updateUser.mutateAsync({
        path: { id: user.id },
        body: patch,
      });
      onSavedChange(true);
    } catch {
      return;
    }
  }

  return (
    <form className="space-y-4" noValidate onSubmit={(event) => void handleSubmit(event)}>
      <div
        className={
          isLocal ? 'grid gap-3 sm:grid-cols-2 xl:grid-cols-3' : 'grid gap-3 sm:grid-cols-2'
        }
      >
        {canUpdateField('firstName') ? (
          <FormField
            className="gap-1"
            error={errors.firstName}
            id={`${baseId}-firstName`}
            label={t('users.overview.firstName')}
          >
            <Input
              className="h-9"
              disabled={updateUser.isPending}
              onChange={(event) => setField('firstName', event.target.value)}
              value={values.firstName}
            />
          </FormField>
        ) : (
          <ReadOnlyTextField
            fieldKey="firstName"
            label={t('users.overview.firstName')}
            value={values.firstName}
          />
        )}

        {canUpdateField('lastName') ? (
          <FormField
            className="gap-1"
            error={errors.lastName}
            id={`${baseId}-lastName`}
            label={t('users.overview.lastName')}
          >
            <Input
              className="h-9"
              disabled={updateUser.isPending}
              onChange={(event) => setField('lastName', event.target.value)}
              value={values.lastName}
            />
          </FormField>
        ) : (
          <ReadOnlyTextField
            fieldKey="lastName"
            label={t('users.overview.lastName')}
            value={values.lastName}
          />
        )}

        {canUpdateField('nickname') ? (
          <FormField
            className="gap-1"
            error={errors.nickname}
            id={`${baseId}-nickname`}
            label={t('users.overview.nickname')}
          >
            <Input
              className="h-9"
              disabled={updateUser.isPending}
              onChange={(event) => setField('nickname', event.target.value)}
              value={values.nickname}
            />
          </FormField>
        ) : (
          <ReadOnlyTextField
            fieldKey="nickname"
            label={t('users.overview.nickname')}
            value={values.nickname}
          />
        )}

        {canUpdateField('email') ? (
          <FormField
            className="gap-1"
            error={errors.email}
            id={`${baseId}-email`}
            label={t('users.overview.email')}
          >
            <Input
              className="h-9"
              disabled={updateUser.isPending}
              onChange={(event) => setField('email', event.target.value)}
              type="email"
              value={values.email}
            />
          </FormField>
        ) : (
          <ReadOnlyTextField
            fieldKey="email"
            label={t('users.overview.email')}
            value={values.email}
          />
        )}

        {isLocal ? (
          canUpdateField('expiryDate') ? (
            <FormField
              className="gap-1"
              description={t('users.overview.expiryHint')}
              error={errors.expiryDate}
              id={`${baseId}-expiryDate`}
              label={t('users.overview.expiryDate')}
            >
              <Input
                className="h-9"
                disabled={updateUser.isPending}
                max={maxExpiryDateValue()}
                onChange={(event) => setField('expiryDate', event.target.value)}
                type="date"
                value={values.expiryDate}
              />
            </FormField>
          ) : (
            <ReadOnlyTextField
              fieldKey="expiryDate"
              label={t('users.overview.expiryDate')}
              value={values.expiryDate}
            />
          )
        ) : null}
      </div>

      <div className="grid gap-x-8 gap-y-1 border-t border-border pt-3 sm:grid-cols-2">
        <SwitchSettingRow
          checked={values.active}
          disabled={!canUpdateField('active') || updateUser.isPending}
          id={`${baseId}-active`}
          label={t('users.overview.active')}
          onCheckedChange={(checked) => setField('active', checked)}
        />
        <SwitchSettingRow
          checked={values.ofAge}
          disabled={!canUpdateField('ofAge') || updateUser.isPending}
          id={`${baseId}-ofAge`}
          label={t('users.overview.ofAge')}
          onCheckedChange={(checked) => setField('ofAge', checked)}
        />
        <SwitchSettingRow
          checked={values.canGoIntoDebt}
          disabled={!canUpdateField('canGoIntoDebt') || updateUser.isPending}
          id={`${baseId}-canGoIntoDebt`}
          label={t('users.overview.canGoIntoDebt')}
          onCheckedChange={(checked) => setField('canGoIntoDebt', checked)}
        />
        <SwitchSettingRow
          checked={values.extensiveDataProcessing}
          disabled={!canUpdateField('extensiveDataProcessing') || updateUser.isPending}
          id={`${baseId}-extensiveDataProcessing`}
          label={t('users.overview.extensiveDataProcessing')}
          onCheckedChange={(checked) => setField('extensiveDataProcessing', checked)}
        />
        {isOrgan ? (
          <SwitchSettingRow
            checked={values.productSelfService}
            disabled={!canUpdateField('productSelfService') || updateUser.isPending}
            fullWidth
            hint={t('users.overview.productSelfServiceHint')}
            id={`${baseId}-productSelfService`}
            label={t('users.overview.productSelfService')}
            onCheckedChange={(checked) => setField('productSelfService', checked)}
          />
        ) : null}
      </div>

      {showConsentWarning ? (
        <Alert variant="warning">{t('users.overview.consentWarning')}</Alert>
      ) : null}

      {updateUser.isError ? (
        <Alert variant="destructive">
          {getApiErrorCode(updateUser.error) === 'EMAIL_ALREADY_IN_USE'
            ? t('users.overview.emailInUseError')
            : t('users.overview.saveError')}
        </Alert>
      ) : null}

      {hasAnyEditableField ? (
        <div className="flex flex-wrap items-center gap-3 border-t border-border/70 pt-3">
          <Button className="h-9" disabled={diff === null || updateUser.isPending} type="submit">
            {updateUser.isPending ? t('users.actions.saving') : t('users.actions.save')}
          </Button>
          {saved ? (
            <p
              className="inline-flex items-center gap-1.5 text-sm font-medium text-success"
              role="status"
            >
              <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
              {t('users.overview.saved')}
            </p>
          ) : null}
        </div>
      ) : null}
    </form>
  );
}

export function UserOverviewTab({
  user,
  balance,
  canReadBalance,
  isSelf,
  canUpdateField,
  canConvertType,
  canDelete,
  onDeleted,
}: UserOverviewTabProps) {
  const { t } = useTranslation();
  const [profileSaved, setProfileSaved] = useState(false);
  const [convertDialogOpen, setConvertDialogOpen] = useState(false);
  const [convertSucceeded, setConvertSucceeded] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const patchUserType = usePatchUserType(user.id);
  const deleteUser = useDeleteUser();

  const fullName = formatUserFullName(user);
  const isConvertibleType = user.type === 'MEMBER' || user.type === 'LOCAL_USER';
  const showConvertAction = canConvertType && isConvertibleType;
  const showActionsCard = showConvertAction || canDelete;

  const targetType = user.type === 'MEMBER' ? 'LOCAL_USER' : 'MEMBER';
  const convertButtonLabel =
    user.type === 'MEMBER'
      ? t('users.overview.convertToLocal')
      : t('users.overview.convertToMember');
  const convertConfirmBody =
    user.type === 'MEMBER'
      ? t('users.overview.convertToLocalConfirm', { name: fullName })
      : t('users.overview.convertToMemberConfirm', { name: fullName });

  const hasEmail = Boolean(user.email && user.email.trim().length > 0);
  const convertBlockReason = !hasEmail
    ? t('users.overview.convertMissingEmail')
    : user.type === 'LOCAL_USER' && user.memberId == null
      ? t('users.overview.convertMissingMemberId')
      : null;

  const deleteBlockReason = isSelf
    ? t('users.overview.deleteSelfBlocked')
    : !canReadBalance || balance === undefined
      ? t('users.overview.deleteBalanceUnknown')
      : balance.amount.amount !== 0
        ? t('users.overview.deleteNonZeroBlocked')
        : null;

  const formKey = `${user.id}:${user.updatedAt ?? ''}:${user.firstName}:${user.lastName}:${user.email ?? ''}:${user.active}:${user.type}:${String(user.productSelfService)}:${user.expiryDate ?? ''}:${user.nickname ?? ''}:${user.canGoIntoDebt}:${user.ofAge}:${user.extensiveDataProcessing}`;

  function handleConvertDialogChange(nextOpen: boolean) {
    if (!nextOpen) {
      patchUserType.reset();
    }
    setConvertDialogOpen(nextOpen);
  }

  async function handleConfirmConvert() {
    if (patchUserType.isPending) return;
    try {
      await patchUserType.mutateAsync({
        path: { id: user.id },
        body: { userType: targetType },
      });
      setConvertSucceeded(true);
      handleConvertDialogChange(false);
    } catch {
      return;
    }
  }

  function handleDeleteDialogChange(nextOpen: boolean) {
    if (!nextOpen) {
      deleteUser.reset();
    }
    setDeleteDialogOpen(nextOpen);
  }

  async function handleConfirmDelete() {
    if (deleteUser.isPending) return;
    try {
      await deleteUser.mutateAsync({
        path: { id: user.id },
      });
      handleDeleteDialogChange(false);
      onDeleted();
    } catch {
      return;
    }
  }

  const showBothActions = showConvertAction && canDelete;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pt-4 pb-3">
          <CardTitle>{t('users.overview.profileTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="pb-4">
          <ProfileSettingsForm
            canUpdateField={canUpdateField}
            key={formKey}
            onSavedChange={setProfileSaved}
            saved={profileSaved}
            user={user}
          />
        </CardContent>
      </Card>

      {showActionsCard ? (
        <Card>
          <CardHeader className="pt-4 pb-3">
            <CardTitle>{t('users.overview.actionsTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="pb-4">
            <div
              className={
                showBothActions
                  ? 'grid gap-4 md:grid-cols-2 md:gap-0 md:divide-x md:divide-border/70'
                  : 'grid gap-4'
              }
            >
              {showConvertAction ? (
                <div className={showBothActions ? 'flex flex-col gap-1.5 md:pr-5' : 'flex flex-col gap-1.5'}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="inline-flex items-center gap-2 text-sm font-medium text-foreground">
                      <ArrowLeftRight
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground"
                      />
                      {t('users.actions.convertType')}
                    </p>
                    <Button
                      disabled={convertBlockReason !== null || patchUserType.isPending}
                      onClick={() => {
                        setConvertSucceeded(false);
                        setConvertDialogOpen(true);
                      }}
                      size="sm"
                      variant="outline"
                    >
                      {convertButtonLabel}
                    </Button>
                  </div>
                  {convertBlockReason ? (
                    <p className="text-xs text-muted-foreground">{convertBlockReason}</p>
                  ) : null}
                  {convertSucceeded ? (
                    <p
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-success"
                      role="status"
                    >
                      <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
                      {t('users.overview.convertSuccess')}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {canDelete ? (
                <div className={showBothActions ? 'flex flex-col gap-1.5 md:pl-5' : 'flex flex-col gap-1.5'}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="inline-flex items-center gap-2 text-sm font-semibold text-destructive">
                      <Trash2 aria-hidden="true" className="size-4 shrink-0" />
                      {t('users.actions.deleteAccount')}
                    </p>
                    <Button
                      disabled={deleteBlockReason !== null || deleteUser.isPending}
                      onClick={() => setDeleteDialogOpen(true)}
                      size="sm"
                      variant="destructive"
                    >
                      {t('users.actions.deleteAccount')}
                    </Button>
                  </div>
                  {deleteBlockReason ? (
                    <p className="text-xs text-muted-foreground">{deleteBlockReason}</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {showConvertAction ? (
        <Dialog onOpenChange={handleConvertDialogChange} open={convertDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{convertButtonLabel}</DialogTitle>
              <DialogDescription>{convertConfirmBody}</DialogDescription>
            </DialogHeader>
            {patchUserType.isError ? (
              <Alert variant="destructive">
                {getApiErrorCode(patchUserType.error) === 'EMAIL_ALREADY_IN_USE'
                  ? t('users.overview.emailInUseError')
                  : t('users.overview.convertError')}
              </Alert>
            ) : null}
            <div className="flex flex-col-reverse gap-2 border-t border-border/70 pt-4 sm:flex-row sm:justify-end">
              <Button
                disabled={patchUserType.isPending}
                onClick={() => handleConvertDialogChange(false)}
                variant="outline"
              >
                {t('users.actions.cancel')}
              </Button>
              <Button
                disabled={patchUserType.isPending}
                onClick={() => void handleConfirmConvert()}
              >
                {convertButtonLabel}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}

      {canDelete ? (
        <Dialog onOpenChange={handleDeleteDialogChange} open={deleteDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                {t('users.overview.deleteConfirmTitle', { name: fullName })}
              </DialogTitle>
              <DialogDescription>{t('users.overview.deleteConfirmBody')}</DialogDescription>
            </DialogHeader>
            {deleteUser.isError ? (
              <Alert variant="destructive">
                {getApiErrorCode(deleteUser.error) === 'DEPOSIT_PENDING'
                  ? t('users.overview.deleteDepositPendingError')
                  : t('users.overview.deleteError')}
              </Alert>
            ) : null}
            <div className="flex flex-col-reverse gap-2 border-t border-border/70 pt-4 sm:flex-row sm:justify-end">
              <Button
                disabled={deleteUser.isPending}
                onClick={() => handleDeleteDialogChange(false)}
                variant="outline"
              >
                {t('users.actions.cancel')}
              </Button>
              <Button
                disabled={deleteUser.isPending}
                onClick={() => void handleConfirmDelete()}
                variant="destructive"
              >
                {t('users.actions.deleteAccount')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}
