import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearch } from '@tanstack/react-router';
import {
  bannerImageUrl,
  useBanner,
  useBanners,
  useCreateBanner,
  useDeleteBanner,
  useMaintenance,
  useSession,
  useUpdateBanner,
  useUploadBannerImage,
  type BannerListParams,
  type BannerResponse,
} from '@sudosos/api';
import { LocalLoginForm, MaintenanceNotice, TermsOfServiceGate } from '@sudosos/auth';
import {
  Alert,
  Badge,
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
  FormField,
  Input,
  Label,
  PageHeader,
  Skeleton,
} from '@sudosos/ui';
import {
  bannerDateStatus,
  isBannerVisibleInPos,
  parseBannerForm,
  parseBannerImageError,
  parseBannerListSearch,
  parseBannerRequestError,
  toBannerListParams,
  toBannerRequestBody,
  toLocalDateTimeInput,
  type BannerDateStatus,
  type BannerFieldErrors,
  type BannerListSearch,
} from '../banners.pure';
import { BannerImageField } from '../components/BannerImageField';

const statusVariant: Record<BannerDateStatus, 'default' | 'success' | 'warning' | 'destructive' | 'neutral'> = {
  scheduled: 'default',
  current: 'success',
  expired: 'destructive',
  unknown: 'neutral',
};

const SKELETON_ROWS = [0, 1, 2];

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : value;
}

function BannersLogin() {
  const { t } = useTranslation();
  const maintenance = useMaintenance();
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 p-6">
      {maintenance.active ? <MaintenanceNotice /> : null}
      <Card>
        <CardHeader>
          <CardTitle>{t('operations.banners.loginTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">{t('operations.banners.loginHint')}</p>
          <LocalLoginForm />
        </CardContent>
      </Card>
    </main>
  );
}

export interface BannersPagination {
  take: number;
  skip: number;
  count: number;
}

export interface BannersAdminViewProps {
  banners: BannerResponse[];
  pagination?: BannersPagination;
  loading: boolean;
  fetching: boolean;
  error: string | null;
  search: BannerListSearch;
  onSearchChange: (patch: Record<string, unknown>) => void;
  onPageChange: (skip: number) => void;
  onRetry: () => void;
  onCreate: () => void;
  onEdit: (banner: BannerResponse) => void;
  onDelete: (banner: BannerResponse) => void;
  onEnlarge: (banner: BannerResponse) => void;
  deletingId?: number;
  onSignOut?: () => void;
  maintenanceActive?: boolean;
  canCreate: boolean;
}

export function BannersAdminView({
  banners,
  pagination,
  loading,
  fetching,
  error,
  search,
  onSearchChange,
  onPageChange,
  onRetry,
  onCreate,
  onEdit,
  onDelete,
  onEnlarge,
  deletingId,
  onSignOut,
  maintenanceActive = false,
  canCreate,
}: BannersAdminViewProps) {
  const { t } = useTranslation();
  const from = pagination && pagination.count > 0 ? Math.min(pagination.skip + 1, pagination.count) : 0;
  const to = pagination ? Math.min(pagination.skip + pagination.take, pagination.count) : 0;

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 p-6">
      {maintenanceActive ? <MaintenanceNotice /> : null}
      <PageHeader
        eyebrow={t('operations.banners.eyebrow')}
        title={t('operations.banners.title')}
        actions={
          <>
            {onSignOut ? (
              <Button variant="outline" onClick={onSignOut}>
                {t('operations.banners.signOut')}
              </Button>
            ) : null}
            <Button disabled={!canCreate} onClick={onCreate}>
              {t('operations.banners.new')}
            </Button>
          </>
        }
      />
      <p className="text-sm text-muted-foreground">{t('operations.banners.subtitle')}</p>

      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-xs font-medium text-muted-foreground">{t('operations.banners.filters.active')}</span>
          <select
            className="h-10 rounded-lg border border-border bg-card px-3 text-sm text-foreground"
            value={search.active === undefined ? 'any' : String(search.active)}
            onChange={(event) => onSearchChange({ active: event.target.value === 'any' ? undefined : event.target.value })}
          >
            <option value="any">{t('operations.banners.filters.any')}</option>
            <option value="true">{t('operations.banners.filters.yes')}</option>
            <option value="false">{t('operations.banners.filters.no')}</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-xs font-medium text-muted-foreground">{t('operations.banners.filters.expired')}</span>
          <select
            className="h-10 rounded-lg border border-border bg-card px-3 text-sm text-foreground"
            value={search.expired === undefined ? 'any' : String(search.expired)}
            onChange={(event) => onSearchChange({ expired: event.target.value === 'any' ? undefined : event.target.value })}
          >
            <option value="any">{t('operations.banners.filters.any')}</option>
            <option value="true">{t('operations.banners.filters.yes')}</option>
            <option value="false">{t('operations.banners.filters.no')}</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-xs font-medium text-muted-foreground">{t('operations.banners.filters.order')}</span>
          <select
            className="h-10 rounded-lg border border-border bg-card px-3 text-sm text-foreground"
            value={search.order}
            onChange={(event) => onSearchChange({ order: event.target.value })}
          >
            <option value="DESC">{t('operations.banners.filters.newest')}</option>
            <option value="ASC">{t('operations.banners.filters.oldest')}</option>
          </select>
        </label>
      </div>

      {fetching && !loading ? (
        <p aria-live="polite" className="text-xs text-muted-foreground">
          {t('operations.banners.refreshing')}
        </p>
      ) : null}

      {error ? (
        <Alert
          variant="destructive"
          title={loading ? undefined : t('operations.banners.errors.load')}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <Button onClick={onRetry} size="sm" variant="outline">
              {t('operations.banners.retry')}
            </Button>
          </div>
        </Alert>
      ) : null}

      {!(error && !loading && banners.length === 0) ? (
        <div className="overflow-x-auto rounded-md border border-border">
          <table aria-busy={loading || undefined} className="w-full text-sm">
            <thead className="border-b border-border bg-muted/50 text-left text-muted-foreground">
              <tr>
                <th className="p-3">{t('operations.banners.table.image')}</th>
                <th className="p-3">{t('operations.banners.table.name')}</th>
                <th className="p-3">{t('operations.banners.table.duration')}</th>
                <th className="p-3">{t('operations.banners.table.active')}</th>
                <th className="p-3">{t('operations.banners.table.dates')}</th>
                <th className="p-3">{t('operations.banners.table.dateStatus')}</th>
                <th className="p-3">{t('operations.banners.table.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border bg-card">
              {loading ? (
                SKELETON_ROWS.map((row) => (
                  <tr key={row}>
                    <td className="p-3"><Skeleton className="h-12 w-24" /></td>
                    <td className="p-3"><Skeleton className="h-4 w-32" /></td>
                    <td className="p-3"><Skeleton className="h-4 w-10" /></td>
                    <td className="p-3"><Skeleton className="h-5 w-16 rounded-full" /></td>
                    <td className="p-3"><Skeleton className="h-8 w-40" /></td>
                    <td className="p-3"><Skeleton className="h-5 w-20 rounded-full" /></td>
                    <td className="p-3"><Skeleton className="h-8 w-32" /></td>
                  </tr>
                ))
              ) : banners.length === 0 ? (
                <tr>
                  <td className="p-6 text-center text-muted-foreground" colSpan={7}>
                    {t('operations.banners.table.empty')}
                  </td>
                </tr>
              ) : (
                banners.map((banner) => {
                  const status = bannerDateStatus(banner.startDate, banner.endDate);
                  const visible = isBannerVisibleInPos(banner);
                  return (
                    <tr key={banner.id}>
                      <td className="p-3">
                        {banner.image ? (
                          <button
                            aria-label={t('operations.banners.actions.enlarge', { name: banner.name })}
                            className="cursor-zoom-in rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                            onClick={() => onEnlarge(banner)}
                            type="button"
                          >
                            <img
                              alt=""
                              className="h-12 w-24 rounded object-cover"
                              src={bannerImageUrl(banner.image) ?? undefined}
                            />
                          </button>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                      <td className="p-3 font-medium">
                        {banner.name}
                        {visible ? (
                          <Badge className="ml-2" variant="success">
                            {t('operations.banners.badges.inPos')}
                          </Badge>
                        ) : null}
                      </td>
                      <td className="p-3">{banner.duration}s</td>
                      <td className="p-3">
                        <Badge variant={banner.active ? 'success' : 'neutral'}>
                          {banner.active
                            ? t('operations.banners.badges.active')
                            : t('operations.banners.badges.inactive')}
                        </Badge>
                      </td>
                      <td className="p-3 text-xs">
                        <div>{formatDate(banner.startDate)}</div>
                        <div>{formatDate(banner.endDate)}</div>
                      </td>
                      <td className="p-3">
                        <Badge variant={statusVariant[status]}>
                          {t(`operations.banners.badges.${status}`)}
                        </Badge>
                      </td>
                      <td className="p-3">
                        <div className="flex gap-2">
                          <Button size="sm" variant="outline" onClick={() => onEdit(banner)}>
                            {t('operations.banners.actions.edit')}
                          </Button>
                          <Button
                            disabled={deletingId === banner.id}
                            size="sm"
                            variant="destructive"
                            onClick={() => onDelete(banner)}
                          >
                            {t('operations.banners.actions.delete')}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-3 text-sm">
        <span>{pagination ? `${from}–${to} / ${pagination.count}` : ''}</span>
        <Button
          disabled={loading || search.skip === 0}
          size="sm"
          variant="outline"
          onClick={() => onPageChange(Math.max(0, search.skip - search.take))}
        >
          {t('operations.banners.actions.previous')}
        </Button>
        <Button
          disabled={loading || !pagination || search.skip + search.take >= pagination.count}
          size="sm"
          variant="outline"
          onClick={() => onPageChange(search.skip + search.take)}
        >
          {t('operations.banners.actions.next')}
        </Button>
      </div>
    </main>
  );
}

function BannersAdmin() {
  const { t } = useTranslation();
  const session = useSession();
  const maintenance = useMaintenance();
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;
  const search = parseBannerListSearch(rawSearch);
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<{ banner?: BannerResponse } | null>(null);
  const [deleting, setDeleting] = useState<BannerResponse | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [enlarged, setEnlarged] = useState<BannerResponse | null>(null);

  const params: BannerListParams = toBannerListParams(search);
  const bannersQuery = useBanners(params);
  const deleteMutation = useDeleteBanner();
  const records = bannersQuery.data?.records ?? [];

  const updateSearch = (patch: Record<string, unknown>) => {
    const next = parseBannerListSearch({
      ...search,
      ...patch,
      skip: patch.skip !== undefined ? patch.skip : 0,
    });
    void navigate({ to: '/operations/banners', search: next });
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteError(null);
    try {
      await deleteMutation.mutateAsync(deleting.id);
      setDeleting(null);
    } catch (error) {
      setDeleteError(parseBannerImageError(error));
    }
  };

  return (
    <>
      <BannersAdminView
        banners={records}
        canCreate={session.can('create', 'all', 'Banner', '*')}
        deletingId={deleteMutation.isPending ? deleting?.id : undefined}
        error={
          bannersQuery.isError
            ? parseBannerImageError(bannersQuery.error)
            : null
        }
        fetching={bannersQuery.isFetching}
        loading={bannersQuery.isPending}
        maintenanceActive={maintenance.active}
        onDelete={(banner) => {
          setDeleteError(null);
          setDeleting(banner);
        }}
        onEdit={(banner) => setDialog({ banner })}
        onEnlarge={setEnlarged}
        onCreate={() => setDialog({})}
        onPageChange={(skip) => updateSearch({ skip })}
        onRetry={() => void bannersQuery.refetch()}
        onSearchChange={updateSearch}
        onSignOut={() => session.logout()}
        pagination={bannersQuery.data?._pagination}
        search={search}
      />

      {dialog ? (
        <BannerFormDialog
          key={dialog.banner?.id ?? 'new'}
          banner={dialog.banner}
          open
          onClose={() => setDialog(null)}
        />
      ) : null}

      <Dialog open={enlarged !== null} onOpenChange={(next) => { if (!next) setEnlarged(null); }}>
        <DialogContent
          className="max-w-5xl"
          closeLabel={t('operations.banners.actions.close')}
        >
          <DialogHeader>
            <DialogTitle>{enlarged?.name}</DialogTitle>
            <DialogDescription>{t('operations.banners.actions.imagePreview')}</DialogDescription>
          </DialogHeader>
          {enlarged?.image ? (
            <img
              alt={enlarged.name}
              className="max-h-[75vh] w-full rounded-lg object-contain"
              src={bannerImageUrl(enlarged.image) ?? undefined}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(next) => { if (!next && !deleteMutation.isPending) setDeleting(null); }}>
        <DialogContent closeLabel={t('operations.banners.form.cancel')}>
          <DialogHeader>
            <DialogTitle>{t('operations.banners.actions.deleteTitle')}</DialogTitle>
            <DialogDescription>
              {deleting ? `${deleting.name}: ${t('operations.banners.actions.confirmDelete')}` : ''}
            </DialogDescription>
          </DialogHeader>
          {deleteError ? <Alert variant="destructive">{deleteError}</Alert> : null}
          <div className="flex justify-end gap-2">
            <Button
              disabled={deleteMutation.isPending}
              variant="outline"
              onClick={() => setDeleting(null)}
            >
              {t('operations.banners.form.cancel')}
            </Button>
            <Button
              disabled={deleteMutation.isPending}
              variant="destructive"
              onClick={() => void confirmDelete()}
            >
              {t('operations.banners.actions.delete')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function BannerFormDialog({
  banner,
  open,
  onClose,
}: {
  banner?: BannerResponse;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const session = useSession();
  const createMutation = useCreateBanner();
  const updateMutation = useUpdateBanner();
  const uploadMutation = useUploadBannerImage();
  const [name, setName] = useState(banner?.name ?? '');
  const [duration, setDuration] = useState(banner ? String(banner.duration) : '30');
  const [active, setActive] = useState(banner?.active ?? true);
  const [startDate, setStartDate] = useState(() =>
    banner
      ? toLocalDateTimeInput(banner.startDate)
      : toLocalDateTimeInput(new Date(Date.now() + 60 * 60 * 1000).toISOString()),
  );
  const [endDate, setEndDate] = useState(() =>
    banner
      ? toLocalDateTimeInput(banner.endDate)
      : toLocalDateTimeInput(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()),
  );
  const [createdId, setCreatedId] = useState<number | undefined>(undefined);
  const [fieldErrors, setFieldErrors] = useState<BannerFieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [enlargedUrl, setEnlargedUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewBannerId, setPreviewBannerId] = useState<number | undefined>(undefined);
  const previewQuery = useBanner(previewBannerId);
  const existingBanner = banner ?? previewQuery.data;
  const existingImage = bannerImageUrl(existingBanner?.image);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    setImageError(null);
    const parsed = parseBannerForm({ name, duration, active, startDate, endDate });
    if (!parsed.success) {
      setFieldErrors(parsed.fieldErrors);
      return;
    }
    setFieldErrors({});
    setSaving(true);
    const body = toBannerRequestBody(parsed.data);
    const targetId = banner?.id ?? createdId;
    let savedId: number;
    try {
      if (targetId !== undefined) {
        await updateMutation.mutateAsync({ id: targetId, body });
        savedId = targetId;
      } else {
        const created = await createMutation.mutateAsync(body);
        savedId = created.id;
        setCreatedId(created.id);
        setPreviewBannerId(created.id);
      }
    } catch (error) {
      const parsedError = parseBannerRequestError(error);
      setFieldErrors(parsedError.fieldErrors);
      setServerError(parsedError.messages.join(' '));
      setSaving(false);
      return;
    }

    if (imageFile) {
      try {
        await uploadMutation.mutateAsync({ id: savedId, file: imageFile });
      } catch (error) {
        setImageError(parseBannerImageError(error));
        setSaving(false);
        return;
      }
    }
    setSaving(false);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        closeLabel={t('operations.banners.form.cancel')}
      >
        <DialogHeader>
          <DialogTitle>
            {banner
              ? t('operations.banners.form.editTitle')
              : t('operations.banners.form.createTitle')}
          </DialogTitle>
          <DialogDescription>{t('operations.banners.form.posHelp')}</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" noValidate onSubmit={(event) => void onSubmit(event)}>
          {serverError ? <Alert variant="destructive">{serverError}</Alert> : null}
          <FormField error={fieldErrors.name} id="banner-name" label={t('operations.banners.form.name')}>
            <Input
              aria-invalid={fieldErrors.name ? true : undefined}
              id="banner-name"
              onChange={(event) => setName(event.target.value)}
              value={name}
            />
          </FormField>
          <FormField
            error={fieldErrors.duration}
            id="banner-duration"
            label={t('operations.banners.form.duration')}
          >
            <Input
              aria-invalid={fieldErrors.duration ? true : undefined}
              id="banner-duration"
              min={1}
              onChange={(event) => setDuration(event.target.value)}
              step={1}
              type="number"
              value={duration}
            />
          </FormField>
          <div className="flex items-center gap-2">
            <Checkbox
              checked={active}
              id="banner-active"
              onCheckedChange={(checked) => setActive(checked === true)}
            />
            <Label htmlFor="banner-active">{t('operations.banners.form.active')}</Label>
          </div>
          <FormField
            error={fieldErrors.startDate}
            id="banner-start"
            label={t('operations.banners.form.startDate')}
          >
            <Input
              aria-invalid={fieldErrors.startDate ? true : undefined}
              id="banner-start"
              onChange={(event) => setStartDate(event.target.value)}
              type="datetime-local"
              value={startDate}
            />
          </FormField>
          <FormField
            error={fieldErrors.endDate}
            id="banner-end"
            label={t('operations.banners.form.endDate')}
          >
            <Input
              aria-invalid={fieldErrors.endDate ? true : undefined}
              id="banner-end"
              onChange={(event) => setEndDate(event.target.value)}
              type="datetime-local"
              value={endDate}
            />
          </FormField>
          <BannerImageField
            description={t('operations.banners.form.imageHint')}
            enlargeLabel={t('operations.banners.actions.enlarge', {
              name: existingBanner?.name || name || t('operations.banners.form.image'),
            })}
            error={imageError}
            existingUrl={existingImage}
            id="banner-image"
            label={t('operations.banners.form.image')}
            onEnlarge={setEnlargedUrl}
            onFileChange={(file) => {
              setImageError(null);
              setImageFile(file);
            }}
          />
          <Dialog
            open={enlargedUrl !== null}
            onOpenChange={(next) => { if (!next) setEnlargedUrl(null); }}
          >
            <DialogContent
              className="max-w-5xl"
              closeLabel={t('operations.banners.actions.close')}
            >
              <DialogHeader>
                <DialogTitle>{t('operations.banners.form.image')}</DialogTitle>
                <DialogDescription>{t('operations.banners.actions.imagePreview')}</DialogDescription>
              </DialogHeader>
              {enlargedUrl ? (
                <img
                  alt=""
                  className="max-h-[75vh] w-full rounded-lg object-contain"
                  src={enlargedUrl}
                />
              ) : null}
            </DialogContent>
          </Dialog>
          {!session.can('create', 'all', 'Banner', '*') && !banner ? (
            <Alert variant="warning">{t('operations.banners.permissionWarning')}</Alert>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {t('operations.banners.form.cancel')}
            </Button>
            <Button disabled={saving} type="submit">
              {saving ? t('operations.banners.form.saving') : t('operations.banners.form.save')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function BannersView() {
  const { t } = useTranslation();
  const session = useSession();
  const maintenance = useMaintenance();
  if (session.status === 'anonymous') return <BannersLogin />;
  if (session.status === 'pre-tos') {
    return (
      <main className="mx-auto flex max-w-2xl flex-col gap-4 p-6">
        <h1 className="text-2xl font-bold">{t('operations.banners.tosTitle')}</h1>
        <TermsOfServiceGate />
      </main>
    );
  }
  if (maintenance.blocksSession) {
    return (
      <main className="mx-auto flex max-w-xl flex-col gap-4 p-6">
        <MaintenanceNotice />
        <Button className="self-start" variant="outline" onClick={() => session.logout()}>
          {t('operations.banners.signOut')}
        </Button>
      </main>
    );
  }
  if (!session.can('get', 'all', 'Banner', '*')) {
    return (
      <main className="mx-auto flex max-w-xl flex-col gap-4 p-6">
        <Alert title={t('operations.banners.noAccessTitle')} variant="destructive">
          {t('operations.banners.noAccess')}
        </Alert>
      </main>
    );
  }
  return <BannersAdmin />;
}
