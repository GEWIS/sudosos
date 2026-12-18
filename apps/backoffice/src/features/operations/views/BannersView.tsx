import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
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
import {
  LocalLoginForm,
  MaintenanceNotice,
  TermsOfServiceGate,
} from '@sudosos/auth';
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
  EmptyState,
  FormField,
  Input,
  Label,
  PageHeader,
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
  validateBannerImageCandidate,
  type BannerDateStatus,
  type BannerFieldErrors,
  type BannerListSearch,
} from '../banners.pure';

const statusVariant: Record<BannerDateStatus, 'default' | 'success' | 'warning' | 'destructive' | 'neutral'> = {
  scheduled: 'default',
  current: 'success',
  expired: 'destructive',
  unknown: 'neutral',
};

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : value;
}

async function validateImageFile(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return validateBannerImageCandidate({
      type: file.type,
      width: image.naturalWidth,
      height: image.naturalHeight,
    });
  } catch {
    return { valid: false as const, reason: 'File is not a valid or supported image.' };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function BannersLogin() {
  const { t } = useTranslation();
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-4 p-6">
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

function BannersAdmin() {
  const { t } = useTranslation();
  const session = useSession();
  const maintenance = useMaintenance();
  const [search, setSearch] = useState<BannerListSearch>(() => parseBannerListSearch({ take: '10' }));
  const [dialog, setDialog] = useState<{ banner?: BannerResponse } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const params = useMemo<BannerListParams>(() => toBannerListParams(search), [search]);
  const bannersQuery = useBanners(params);
  const deleteMutation = useDeleteBanner();
  const records = bannersQuery.data?.records ?? [];
  const pagination = bannersQuery.data?._pagination;

  const updateSearch = (patch: Record<string, unknown>) => {
    setSearch((previous) => parseBannerListSearch({ ...previous, ...patch, skip: 0 }));
  };

  const onDelete = async (banner: BannerResponse) => {
    if (typeof window !== 'undefined' && !window.confirm(t('operations.banners.actions.confirmDelete'))) return;
    setActionError(null);
    try {
      await deleteMutation.mutateAsync(banner.id);
    } catch (error) {
      setActionError(parseBannerImageError(error));
    }
  };

  return (
    <main className="mx-auto flex max-w-6xl flex-col gap-6 p-6">
      {maintenance.active ? <MaintenanceNotice /> : null}
      <PageHeader
        eyebrow="Operations"
        title={t('operations.banners.title')}
        actions={
          <>
            <Button variant="outline" onClick={() => session.logout()}>
              {t('operations.banners.signOut')}
            </Button>
            <Button onClick={() => setDialog({})}>{t('operations.banners.new')}</Button>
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
            onChange={(event) => updateSearch({ active: event.target.value === 'any' ? undefined : event.target.value })}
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
            onChange={(event) => updateSearch({ expired: event.target.value === 'any' ? undefined : event.target.value })}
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
            onChange={(event) => updateSearch({ order: event.target.value })}
          >
            <option value="DESC">{t('operations.banners.filters.newest')}</option>
            <option value="ASC">{t('operations.banners.filters.oldest')}</option>
          </select>
        </label>
      </div>

      {actionError ? <Alert variant="destructive">{actionError}</Alert> : null}
      {bannersQuery.isError ? (
        <Alert variant="destructive" title={t('operations.banners.errors.load')}>
          {parseBannerImageError(bannersQuery.error)}
        </Alert>
      ) : null}

      {bannersQuery.isPending ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('operations.banners.table.loading')}
        </p>
      ) : records.length === 0 && !bannersQuery.isError ? (
        <EmptyState title={t('operations.banners.table.empty')} />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border">
          <table className="w-full text-sm">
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
              {records.map((banner) => {
                const status = bannerDateStatus(banner.startDate, banner.endDate);
                const visible = isBannerVisibleInPos(banner);
                return (
                  <tr key={banner.id}>
                    <td className="p-3">
                      {banner.image ? (
                        <img
                          alt=""
                          className="h-12 w-24 rounded object-cover"
                          src={bannerImageUrl(banner.image) ?? undefined}
                        />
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
                        <Button size="sm" variant="outline" onClick={() => setDialog({ banner })}>
                          {t('operations.banners.actions.edit')}
                        </Button>
                        <Button
                          disabled={deleteMutation.isPending}
                          size="sm"
                          variant="destructive"
                          onClick={() => void onDelete(banner)}
                        >
                          {t('operations.banners.actions.delete')}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex items-center justify-end gap-3 text-sm">
        <span>
          {pagination ? `${pagination.skip + 1}–${Math.min(pagination.skip + pagination.take, pagination.count)} / ${pagination.count}` : ''}
        </span>
        <Button
          disabled={search.skip === 0}
          size="sm"
          variant="outline"
          onClick={() => setSearch((previous) => ({ ...previous, skip: Math.max(0, previous.skip - previous.take) }))}
        >
          {t('operations.banners.actions.previous')}
        </Button>
        <Button
          disabled={!pagination || search.skip + search.take >= pagination.count}
          size="sm"
          variant="outline"
          onClick={() => setSearch((previous) => ({ ...previous, skip: previous.skip + previous.take }))}
        >
          {t('operations.banners.actions.next')}
        </Button>
      </div>

      {dialog ? (
        <BannerFormDialog
          key={dialog.banner?.id ?? 'new'}
          banner={dialog.banner}
          open
          onClose={() => setDialog(null)}
        />
      ) : null}
    </main>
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
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewBannerId, setPreviewBannerId] = useState<number | undefined>(undefined);
  const previewQuery = useBanner(previewBannerId);
  const existingBanner = banner ?? previewQuery.data;
  const existingImage = bannerImageUrl(existingBanner?.image);

  const onImageChange = async (file: File | undefined) => {
    setImageError(null);
    setImageFile(null);
    setImagePreview(null);
    if (!file) return;
    const validation = await validateImageFile(file);
    if (!validation.valid) {
      setImageError(validation.reason);
      return;
    }
    setImageFile(file);
    const reader = new FileReader();
    reader.onload = () => setImagePreview(typeof reader.result === 'string' ? reader.result : null);
    reader.readAsDataURL(file);
  };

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
      const validation = await validateImageFile(imageFile);
      if (!validation.valid) {
        setImageError(validation.reason);
        setSaving(false);
        return;
      }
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
        <form className="flex flex-col gap-4" onSubmit={(event) => void onSubmit(event)}>
          {serverError ? <Alert variant="destructive">{serverError}</Alert> : null}
          {imageError ? <Alert variant="destructive">{imageError}</Alert> : null}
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
          <FormField
            description={t('operations.banners.form.imageHint')}
            id="banner-image"
            label={t('operations.banners.form.image')}
          >
            <Input
              accept="image/png,image/jpeg,image/webp,image/gif"
              id="banner-image"
              onChange={(event) => void onImageChange(event.target.files?.[0])}
              type="file"
            />
          </FormField>
          {imagePreview || existingImage ? (
            <img
              alt=""
              className="h-20 w-40 rounded border border-border object-cover"
              src={imagePreview ?? existingImage ?? undefined}
            />
          ) : null}
          {!session.can('create', 'all', 'Banner', '*') && !banner ? (
            <Alert variant="warning">
              Your account may not have permission to create banners.
            </Alert>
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
  const session = useSession();
  if (session.status === 'anonymous') return <BannersLogin />;
  if (session.status === 'pre-tos') {
    return (
      <main className="mx-auto flex max-w-2xl flex-col gap-4 p-6">
        <h1 className="text-2xl font-bold">Terms of Service</h1>
        <TermsOfServiceGate />
      </main>
    );
  }
  return <BannersAdmin />;
}
