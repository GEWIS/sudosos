import { zodResolver } from '@hookform/resolvers/zod';
import {
  canOpenAccessControl,
  useGenerateUserApiKey,
  useLinkUserNfc,
  useRevokeUserApiKey,
  useSession,
  useSetUserLocalPassword,
  useSetUserPin,
  useUnlinkUserNfc,
  useUserRoles,
  useUserTos,
  type CanCheck,
  type RoleWithPermissionsResponse,
  type TermsOfServiceStatus,
  type UserResponse,
} from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  Skeleton,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { ArrowUpRight, Check, Copy } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { getApiErrorCode } from '../../../lib/api-error.pure';
import {
  isDirectoryType,
  isLocalUserType,
  localPasswordFormSchema,
  nfcFormSchema,
  pinFormSchema,
} from '../hooks/users.pure';

export interface UserAccessTabProps {
  user: UserResponse;
  relation: 'organ' | 'own' | 'all';
}

export function canAccessUserAccessTab(
  user: Pick<UserResponse, 'type' | 'tosRequired' | 'deleted'>,
  relation: 'organ' | 'own' | 'all',
  canCheck: CanCheck,
): boolean {
  const isDeleted = Boolean(user.deleted);
  return (
    (Boolean(user.tosRequired) && canCheck('get', relation, 'User', '*')) ||
    canCheck('get', relation, 'Roles', '*') ||
    (!isDeleted &&
      (canCheck('update', relation, 'Authenticator', 'pin') ||
        canCheck('update', relation, 'Authenticator', 'nfcCode') ||
        canCheck('delete', relation, 'Authenticator', 'nfcCode') ||
        (isLocalUserType(user.type) && canCheck('update', relation, 'Authenticator', 'password')) ||
        canCheck('update', relation, 'Authenticator', 'key')))
  );
}

interface InlineFeedback {
  tone: 'success' | 'info' | 'destructive';
  message: string;
}

function tosStatusBadge(status: TermsOfServiceStatus, t: (key: string) => string) {
  if (status === 'ACCEPTED') {
    return <Badge variant="success">{t('users.status.tosAccepted')}</Badge>;
  }
  if (status === 'NOT_ACCEPTED') {
    return <Badge variant="warning">{t('users.status.tosNotAccepted')}</Badge>;
  }
  return <Badge variant="neutral">{t('users.status.tosNotRequired')}</Badge>;
}

function formatDateTime(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function SetPinDialog({
  open,
  onOpenChange,
  userId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: number;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const mutation = useSetUserPin(userId);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<{ pin: string }>({
    resolver: zodResolver(pinFormSchema),
    defaultValues: { pin: '' },
  });

  function close() {
    reset();
    mutation.reset();
    onOpenChange(false);
  }

  return (
    <Dialog
      onOpenChange={(next) => {
        if (mutation.isPending) return;
        if (!next) close();
        else onOpenChange(true);
      }}
      open={open}
    >
      <DialogContent aria-describedby={undefined} closeLabel={t('users.actions.close')}>
        <DialogHeader>
          <DialogTitle>{t('users.access.pinTitle')}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            if (mutation.isPending) {
              event.preventDefault();
              return;
            }
            void handleSubmit(async ({ pin }) => {
              try {
                await mutation.mutateAsync({ path: { id: userId }, body: { pin } });
                reset();
                onOpenChange(false);
                onSaved();
              } catch {
                return;
              }
            })(event);
          }}
        >
          <FormField
            error={errors.pin?.message ? t(`users.validation.${errors.pin.message}`) : undefined}
            id={`${id}-pin`}
            label={t('users.access.pinLabel')}
          >
            <Input
              autoComplete="off"
              inputMode="numeric"
              maxLength={4}
              readOnly={mutation.isPending}
              type="password"
              {...register('pin')}
            />
          </FormField>
          {mutation.isError ? (
            <Alert variant="destructive">{t('users.access.pinError')}</Alert>
          ) : null}
          <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
            <Button disabled={mutation.isPending} onClick={close} variant="outline">
              {t('users.actions.cancel')}
            </Button>
            <Button disabled={mutation.isPending} type="submit">
              {mutation.isPending ? t('users.actions.saving') : t('users.actions.save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function LinkNfcDialog({
  open,
  onOpenChange,
  userId,
  onLinked,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: number;
  onLinked: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const mutation = useLinkUserNfc(userId);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<{ nfcCode: string }>({
    resolver: zodResolver(nfcFormSchema),
    defaultValues: { nfcCode: '' },
  });

  function close() {
    reset();
    mutation.reset();
    onOpenChange(false);
  }

  const errorMessage = getApiErrorCode(mutation.error) === 'NFC_ALREADY_IN_USE'
    ? t('users.access.nfcDuplicate')
    : t('users.access.nfcError');

  return (
    <Dialog
      onOpenChange={(next) => {
        if (mutation.isPending) return;
        if (!next) close();
        else onOpenChange(true);
      }}
      open={open}
    >
      <DialogContent aria-describedby={undefined} closeLabel={t('users.actions.close')}>
        <DialogHeader>
          <DialogTitle>{t('users.access.nfcTitle')}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            if (mutation.isPending) {
              event.preventDefault();
              return;
            }
            void handleSubmit(async ({ nfcCode }) => {
              try {
                await mutation.mutateAsync({ path: { id: userId }, body: { nfcCode } });
                reset();
                onOpenChange(false);
                onLinked();
              } catch {
                return;
              }
            })(event);
          }}
        >
          <FormField
            error={
              errors.nfcCode?.message ? t(`users.validation.${errors.nfcCode.message}`) : undefined
            }
            id={`${id}-nfc`}
            label={t('users.access.nfcCode')}
          >
            <Input autoComplete="off" readOnly={mutation.isPending} {...register('nfcCode')} />
          </FormField>
          {mutation.isError ? <Alert variant="destructive">{errorMessage}</Alert> : null}
          <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
            <Button disabled={mutation.isPending} onClick={close} variant="outline">
              {t('users.actions.cancel')}
            </Button>
            <Button disabled={mutation.isPending} type="submit">
              {mutation.isPending ? t('users.actions.saving') : t('users.access.nfcLink')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SetLocalPasswordDialog({
  open,
  onOpenChange,
  userId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: number;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const mutation = useSetUserLocalPassword(userId);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<{ password: string }>({
    resolver: zodResolver(localPasswordFormSchema),
    defaultValues: { password: '' },
  });

  function close() {
    reset();
    mutation.reset();
    onOpenChange(false);
  }

  return (
    <Dialog
      onOpenChange={(next) => {
        if (mutation.isPending) return;
        if (!next) close();
        else onOpenChange(true);
      }}
      open={open}
    >
      <DialogContent aria-describedby={undefined} closeLabel={t('users.actions.close')}>
        <DialogHeader>
          <DialogTitle>{t('users.access.passwordTitle')}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            if (mutation.isPending) {
              event.preventDefault();
              return;
            }
            void handleSubmit(async ({ password }) => {
              try {
                await mutation.mutateAsync({ path: { id: userId }, body: { password } });
                reset();
                onOpenChange(false);
                onSaved();
              } catch {
                return;
              }
            })(event);
          }}
        >
          <FormField
            error={
              errors.password?.message ? t(`users.validation.${errors.password.message}`) : undefined
            }
            id={`${id}-password`}
            label={t('users.access.passwordField')}
          >
            <Input
              autoComplete="new-password"
              readOnly={mutation.isPending}
              type="password"
              {...register('password')}
            />
          </FormField>
          {mutation.isError ? (
            <Alert variant="destructive">{t('users.access.passwordError')}</Alert>
          ) : null}
          <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
            <Button disabled={mutation.isPending} onClick={close} variant="outline">
              {t('users.actions.cancel')}
            </Button>
            <Button disabled={mutation.isPending} type="submit">
              {mutation.isPending ? t('users.actions.saving') : t('users.actions.save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function GenerateApiKeyDialog({
  open,
  onOpenChange,
  userId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: number;
}) {
  const { t } = useTranslation();
  const mutation = useGenerateUserApiKey(userId);
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  function close() {
    setGeneratedKey(null);
    setCopied(false);
    mutation.reset();
    onOpenChange(false);
  }

  async function handleGenerate() {
    try {
      const response = await mutation.mutateAsync({ path: { id: userId } });
      setGeneratedKey(response.key);
      setCopied(false);
    } catch {
      return;
    }
  }

  async function handleCopy() {
    if (!generatedKey) return;
    try {
      await navigator.clipboard?.writeText(generatedKey);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Dialog
      onOpenChange={(next) => {
        if (mutation.isPending) return;
        if (!next) close();
        else onOpenChange(true);
      }}
      open={open}
    >
      <DialogContent closeLabel={t('users.actions.close')}>
        {generatedKey === null ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('users.access.apiKeyConfirmTitle')}</DialogTitle>
              <DialogDescription>{t('users.access.apiKeyConfirmBody')}</DialogDescription>
            </DialogHeader>
            {mutation.isError ? (
              <Alert variant="destructive">{t('users.access.apiKeyError')}</Alert>
            ) : null}
            <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
              <Button disabled={mutation.isPending} onClick={close} variant="outline">
                {t('users.actions.cancel')}
              </Button>
              <Button disabled={mutation.isPending} onClick={() => void handleGenerate()}>
                {mutation.isPending ? t('users.actions.saving') : t('users.access.apiKeyGenerate')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>{t('users.access.apiKeyGeneratedTitle')}</DialogTitle>
              <DialogDescription>{t('users.access.apiKeyGeneratedBody')}</DialogDescription>
            </DialogHeader>
            <div className="flex items-center gap-2">
              <Input
                aria-label={t('users.access.apiKeyLabel')}
                className="font-mono text-xs"
                readOnly
                value={generatedKey}
              />
              <Button onClick={() => void handleCopy()} variant="outline">
                {copied ? (
                  <>
                    <Check aria-hidden="true" className="size-4" />
                    {t('users.access.apiKeyCopied')}
                  </>
                ) : (
                  <>
                    <Copy aria-hidden="true" className="size-4" />
                    {t('users.access.apiKeyCopy')}
                  </>
                )}
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function RevokeApiKeyDialog({
  open,
  onOpenChange,
  userId,
  onRevoked,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: number;
  onRevoked: () => void;
}) {
  const { t } = useTranslation();
  const mutation = useRevokeUserApiKey(userId);

  function close() {
    mutation.reset();
    onOpenChange(false);
  }

  async function handleRevoke() {
    try {
      await mutation.mutateAsync({ path: { id: userId } });
      onOpenChange(false);
      onRevoked();
    } catch {
      return;
    }
  }

  return (
    <Dialog
      onOpenChange={(next) => {
        if (mutation.isPending) return;
        if (!next) close();
        else onOpenChange(true);
      }}
      open={open}
    >
      <DialogContent closeLabel={t('users.actions.close')}>
        <DialogHeader>
          <DialogTitle>{t('users.access.apiKeyRevokeConfirmTitle')}</DialogTitle>
          <DialogDescription>{t('users.access.apiKeyRevokeConfirmBody')}</DialogDescription>
        </DialogHeader>
        {mutation.isError ? (
          <Alert variant="destructive">{t('users.access.apiKeyError')}</Alert>
        ) : null}
        <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
          <Button disabled={mutation.isPending} onClick={close} variant="outline">
            {t('users.actions.cancel')}
          </Button>
          <Button
            disabled={mutation.isPending}
            onClick={() => void handleRevoke()}
            variant="destructive"
          >
            {mutation.isPending ? t('users.actions.saving') : t('users.access.apiKeyRevoke')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function UserAccessTab({ user, relation }: UserAccessTabProps) {
  const { t, i18n } = useTranslation();
  const { can } = useSession();

  const isDeleted = Boolean(user.deleted);
  const canReadTos = Boolean(user.tosRequired) && can('get', relation, 'User', '*');
  const canReadRoles = can('get', relation, 'Roles', '*');
  const canSetPin = !isDeleted && can('update', relation, 'Authenticator', 'pin');
  const canLinkNfc = !isDeleted && can('update', relation, 'Authenticator', 'nfcCode');
  const canUnlinkNfc = !isDeleted && can('delete', relation, 'Authenticator', 'nfcCode');
  const canSetLocalPassword =
    !isDeleted && isLocalUserType(user.type) && can('update', relation, 'Authenticator', 'password');
  const canManageApiKey = !isDeleted && can('update', relation, 'Authenticator', 'key');
  const canShowCredentials =
    canSetPin || canLinkNfc || canUnlinkNfc || canSetLocalPassword || canManageApiKey;

  const tosQuery = useUserTos(user.id, canReadTos);
  const rolesQuery = useUserRoles(user.id, canReadRoles);
  const unlinkNfcMutation = useUnlinkUserNfc(user.id);

  const [pinDialogOpen, setPinDialogOpen] = useState(false);
  const [nfcDialogOpen, setNfcDialogOpen] = useState(false);
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [generateKeyDialogOpen, setGenerateKeyDialogOpen] = useState(false);
  const [revokeKeyDialogOpen, setRevokeKeyDialogOpen] = useState(false);

  const [pinFeedback, setPinFeedback] = useState<InlineFeedback | null>(null);
  const [nfcFeedback, setNfcFeedback] = useState<InlineFeedback | null>(null);
  const [passwordFeedback, setPasswordFeedback] = useState<InlineFeedback | null>(null);
  const [apiKeyFeedback, setApiKeyFeedback] = useState<InlineFeedback | null>(null);

  async function handleUnlinkNfc() {
    setNfcFeedback(null);
    try {
      await unlinkNfcMutation.mutateAsync({ path: { id: user.id } });
      setNfcFeedback({ tone: 'success', message: t('users.access.nfcUnlinked') });
    } catch (error) {
      if (getApiErrorCode(error) === 'NO_SAVED_NFC') {
        setNfcFeedback({ tone: 'info', message: t('users.access.nfcNoneLinked') });
      } else {
        setNfcFeedback({ tone: 'destructive', message: t('users.access.nfcError') });
      }
    }
  }

  function formatRoleSource(role: RoleWithPermissionsResponse): string {
    if (!role.systemDefault) {
      return t('users.access.rolesSourceAssigned');
    }
    const types = role.userTypes ?? [];
    if (types.length === 0) {
      return t('users.access.rolesSourceDefault');
    }
    const formattedTypes = types
      .map((type) => (isDirectoryType(type) ? t(`users.types.${type}`) : type))
      .join(', ');
    return t('users.access.rolesSourceDefaultFor', { types: formattedTypes });
  }

  return (
    <div className="flex flex-col gap-4">
      {canReadTos || canReadRoles ? (
        <div
          className={
            canReadTos && canReadRoles
              ? 'grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)] lg:items-start'
              : 'flex flex-col gap-4'
          }
        >
          {canReadTos ? (
            <Card>
              <CardHeader className="pb-3">
                <div className="flex min-h-8 items-center">
                  <CardTitle>{t('users.access.tosTitle')}</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="grid gap-3">
                {tosQuery.isPending ? (
                  <div aria-busy="true" className="grid gap-3">
                    <Skeleton className="h-5 w-40" />
                    <Skeleton className="h-4 w-32" />
                    <Skeleton className="h-4 w-56" />
                  </div>
                ) : tosQuery.isError ? (
                  <Alert variant="destructive">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <span>{t('users.access.tosLoadError')}</span>
                      <Button onClick={() => void tosQuery.refetch()} size="sm" variant="outline">
                        {t('users.actions.retry')}
                      </Button>
                    </div>
                  </Alert>
                ) : tosQuery.data ? (
                  <>
                    <dl className="grid gap-3 sm:grid-cols-2">
                      <div className="grid gap-1">
                        <dt className="text-xs font-medium tracking-[0.02em] text-muted-foreground">
                          {t('users.access.tosStatus')}
                        </dt>
                        <dd>{tosStatusBadge(tosQuery.data.status, t)}</dd>
                      </div>
                      <div className="grid gap-1">
                        <dt className="text-xs font-medium tracking-[0.02em] text-muted-foreground">
                          {t('users.access.tosCurrentVersion')}
                        </dt>
                        <dd className="text-sm font-medium tabular-nums text-foreground">
                          {tosQuery.data.currentVersion}
                        </dd>
                      </div>
                    </dl>
                    <div className="grid gap-2 border-t border-border/70 pt-3">
                      <h3 className="text-xs font-semibold tracking-[0.02em] text-muted-foreground">
                        {t('users.access.tosHistory')}
                      </h3>
                      {tosQuery.data.acceptances.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                          {t('users.access.tosNoHistory')}
                        </p>
                      ) : (
                        <ul className="divide-y divide-border/70">
                          {tosQuery.data.acceptances.map((item) => (
                            <li
                              className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm first:pt-0 last:pb-0"
                              key={`${item.versionNumber}-${item.acceptedAt}`}
                            >
                              <span className="font-medium tabular-nums text-foreground">
                                {item.versionNumber}
                              </span>
                              <time
                                className="tabular-nums text-muted-foreground"
                                dateTime={item.acceptedAt}
                              >
                                {formatDateTime(item.acceptedAt, i18n.language)}
                              </time>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {canReadRoles ? (
            <Card className="overflow-hidden">
              <CardHeader className="flex flex-col gap-1.5 border-b border-border/60 pb-3">
                <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
                  <CardTitle>{t('users.access.rolesTitle')}</CardTitle>
                  {canOpenAccessControl(can) ? (
                    <Button asChild className="group shrink-0" size="sm" variant="outline">
                      <Link to="/access-control">
                        {t('users.actions.manageInAccessControl')}
                        <ArrowUpRight
                          aria-hidden="true"
                          className="size-3.5 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground motion-reduce:transition-none motion-reduce:transform-none"
                        />
                      </Link>
                    </Button>
                  ) : null}
                </div>
                <CardDescription>{t('users.access.rolesHint')}</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {rolesQuery.isPending ? (
                  <div aria-busy="true" className="grid gap-3 p-6">
                    <div className="flex items-center justify-between gap-4 py-1">
                      <Skeleton className="h-4 w-32" />
                      <Skeleton className="h-4 w-20" />
                    </div>
                    <div className="flex items-center justify-between gap-4 py-1">
                      <Skeleton className="h-4 w-40" />
                      <Skeleton className="h-4 w-16" />
                    </div>
                    <div className="flex items-center justify-between gap-4 py-1">
                      <Skeleton className="h-4 w-28" />
                      <Skeleton className="h-4 w-20" />
                    </div>
                  </div>
                ) : rolesQuery.isError ? (
                  <div className="p-6">
                    <Alert variant="destructive">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span>{t('users.access.rolesLoadError')}</span>
                        <Button onClick={() => void rolesQuery.refetch()} size="sm" variant="outline">
                          {t('users.actions.retry')}
                        </Button>
                      </div>
                    </Alert>
                  </div>
                ) : rolesQuery.data && rolesQuery.data.length > 0 ? (
                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 z-10 border-b border-border/60 bg-card/95 backdrop-blur-xs">
                        <tr>
                          <th
                            className="h-9 px-6 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground"
                            scope="col"
                          >
                            {t('users.access.rolesColumnName')}
                          </th>
                          <th
                            className="h-9 px-6 text-right align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground"
                            scope="col"
                          >
                            {t('users.access.rolesColumnSource')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/60">
                        {rolesQuery.data.map((role) => (
                          <tr
                            className="transition-colors hover:bg-muted/40 motion-reduce:transition-none"
                            key={role.id}
                          >
                            <td className="px-6 py-2.5 align-middle font-medium text-foreground">
                              {role.name}
                            </td>
                            <td className="px-6 py-2.5 text-right align-middle text-muted-foreground">
                              {formatRoleSource(role)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="px-6 py-4 text-sm text-muted-foreground">
                    {t('users.access.rolesEmpty')}
                  </p>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {canShowCredentials ? (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle>{t('users.access.credentialsTitle')}</CardTitle>
            <CardDescription role="status">{t('users.access.credentialsNotice')}</CardDescription>
          </CardHeader>
          <CardContent className="border-t border-border/70 pt-4">
            <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
              {canSetPin ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium text-foreground">
                    {t('users.access.pinLabel')}
                  </p>
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        onClick={() => {
                          setPinFeedback(null);
                          setPinDialogOpen(true);
                        }}
                        size="sm"
                        variant="outline"
                      >
                        {t('users.access.pinSet')}
                      </Button>
                    </div>
                    {pinFeedback ? (
                      <Alert className="py-2 text-xs" variant={pinFeedback.tone}>
                        {pinFeedback.message}
                      </Alert>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {canLinkNfc || canUnlinkNfc ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium text-foreground">
                    {t('users.access.nfcLabel')}
                  </p>
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {canLinkNfc ? (
                        <Button
                          onClick={() => {
                            setNfcFeedback(null);
                            setNfcDialogOpen(true);
                          }}
                          size="sm"
                          variant="outline"
                        >
                          {t('users.access.nfcLink')}
                        </Button>
                      ) : null}
                      {canUnlinkNfc ? (
                        <Button
                          className="border-destructive/30 text-destructive hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive"
                          disabled={unlinkNfcMutation.isPending}
                          onClick={() => void handleUnlinkNfc()}
                          size="sm"
                          variant="outline"
                        >
                          {t('users.access.nfcUnlink')}
                        </Button>
                      ) : null}
                    </div>
                    {nfcFeedback ? (
                      <Alert className="py-2 text-xs" variant={nfcFeedback.tone}>
                        {nfcFeedback.message}
                      </Alert>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {canSetLocalPassword ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium text-foreground">
                    {t('users.access.passwordLabel')}
                  </p>
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        onClick={() => {
                          setPasswordFeedback(null);
                          setPasswordDialogOpen(true);
                        }}
                        size="sm"
                        variant="outline"
                      >
                        {t('users.access.passwordSet')}
                      </Button>
                    </div>
                    {passwordFeedback ? (
                      <Alert className="py-2 text-xs" variant={passwordFeedback.tone}>
                        {passwordFeedback.message}
                      </Alert>
                    ) : null}
                  </div>
                </div>
              ) : null}

              {canManageApiKey ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium text-foreground">
                    {t('users.access.apiKeyLabel')}
                  </p>
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        onClick={() => {
                          setApiKeyFeedback(null);
                          setGenerateKeyDialogOpen(true);
                        }}
                        size="sm"
                        variant="outline"
                      >
                        {t('users.access.apiKeyGenerate')}
                      </Button>
                      <Button
                        className="border-destructive/30 text-destructive hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => {
                          setApiKeyFeedback(null);
                          setRevokeKeyDialogOpen(true);
                        }}
                        size="sm"
                        variant="outline"
                      >
                        {t('users.access.apiKeyRevoke')}
                      </Button>
                    </div>
                    {apiKeyFeedback ? (
                      <Alert className="py-2 text-xs" variant={apiKeyFeedback.tone}>
                        {apiKeyFeedback.message}
                      </Alert>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {canSetPin ? (
        <SetPinDialog
          onOpenChange={setPinDialogOpen}
          onSaved={() => setPinFeedback({ tone: 'success', message: t('users.access.pinSaved') })}
          open={pinDialogOpen}
          userId={user.id}
        />
      ) : null}

      {canLinkNfc ? (
        <LinkNfcDialog
          onLinked={() => setNfcFeedback({ tone: 'success', message: t('users.access.nfcLinked') })}
          onOpenChange={setNfcDialogOpen}
          open={nfcDialogOpen}
          userId={user.id}
        />
      ) : null}

      {canSetLocalPassword ? (
        <SetLocalPasswordDialog
          onOpenChange={setPasswordDialogOpen}
          onSaved={() =>
            setPasswordFeedback({ tone: 'success', message: t('users.access.passwordSaved') })
          }
          open={passwordDialogOpen}
          userId={user.id}
        />
      ) : null}

      {canManageApiKey ? (
        <>
          <GenerateApiKeyDialog
            onOpenChange={setGenerateKeyDialogOpen}
            open={generateKeyDialogOpen}
            userId={user.id}
          />
          <RevokeApiKeyDialog
            onOpenChange={setRevokeKeyDialogOpen}
            onRevoked={() =>
              setApiKeyFeedback({ tone: 'success', message: t('users.access.apiKeyRevoked') })
            }
            open={revokeKeyDialogOpen}
            userId={user.id}
          />
        </>
      ) : null}
    </div>
  );
}
