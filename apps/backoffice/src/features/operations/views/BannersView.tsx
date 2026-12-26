import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearch } from '@tanstack/react-router';
import {
  bannerImageUrl,
  useBanner,
  useBanners,
  useCreateBanner,
  useDeleteBanner,
  useSession,
  useUpdateBanner,
  useUploadBannerImage,
  type BannerListParams,
  type BannerResponse,
} from '@sudosos/api';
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
} from '@sudosos/ui';
import { DateField } from '../../../lib/DateField';
import { BannerImageField } from '../components/BannerImageField';
import { BannersContent } from '../components/BannersContent';
import {
  parseBannerForm,
  parseBannerImageError,
  parseBannerListSearch,
  parseBannerRequestError,
  toBannerListParams,
  toBannerRequestBody,
  toBannerSearchParams,
  toLocalDateTimeInput,
  type BannerField,
  type BannerFieldErrors,
  type BannerListSearch,
  type BannerValidationErrors,
} from '../hooks/banners.pure';

function translateFieldErrors(
  errors: BannerValidationErrors,
  t: (key: string) => string,
): BannerFieldErrors {
  const translated: BannerFieldErrors = {};
  for (const [field, code] of Object.entries(errors) as [
    BannerField,
    BannerValidationErrors[BannerField],
  ][]) {
    if (code) translated[field] = t(`operations.banners.validation.${code}`);
  }
  return translated;
}

function BannersAdmin() {
  const { t } = useTranslation();
  const session = useSession();
  const rawSearch = useSearch({ strict: false }) as Record<string, unknown>;
  const search = parseBannerListSearch(rawSearch);
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<{ banner?: BannerResponse } | null>(null);
  const [deleting, setDeleting] = useState<BannerResponse | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [enlarged, setEnlarged] = useState<BannerResponse | null>(null);

  const canCreate = session.can('create', 'all', 'Banner', '*');
  const canEdit = session.can('update', 'all', 'Banner', '*');
  const canDelete = session.can('delete', 'all', 'Banner', '*');

  const params: BannerListParams = toBannerListParams(search);
  const bannersQuery = useBanners(params);
  const deleteMutation = useDeleteBanner();
  const records = bannersQuery.data?.records ?? [];
  const fallbackError = t('operations.banners.errors.requestFailed');

  const updateSearch = (patch: Partial<BannerListSearch>) => {
    const next = parseBannerListSearch({
      ...search,
      ...patch,
      skip: patch.skip !== undefined ? patch.skip : 0,
    });
    void navigate({ to: '/operations/banners', search: toBannerSearchParams(next), resetScroll: false });
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteError(null);
    try {
      await deleteMutation.mutateAsync(deleting.id);
      setDeleting(null);
    } catch (error) {
      setDeleteError(parseBannerImageError(error, fallbackError));
    }
  };

  const state = bannersQuery.isError
    ? 'error'
    : bannersQuery.isPending
      ? 'loading'
      : 'loaded';

  return (
    <>
      <BannersContent
        banners={records}
        canCreate={canCreate}
        canDelete={canDelete}
        canEdit={canEdit}
        deletingId={deleteMutation.isPending ? deleting?.id : undefined}
        error={
          bannersQuery.isError ? parseBannerImageError(bannersQuery.error, fallbackError) : null
        }
        fetching={bannersQuery.isFetching}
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
        pagination={bannersQuery.data?._pagination}
        search={search}
        state={state}
      />

      {dialog ? (
        <BannerFormDialog
          key={dialog.banner?.id ?? 'new'}
          banner={dialog.banner}
          canEdit={canEdit}
          canUploadImage={canCreate}
          open
          onClose={() => setDialog(null)}
        />
      ) : null}

      <Dialog
        open={enlarged !== null}
        onOpenChange={(next) => {
          if (!next) setEnlarged(null);
        }}
      >
        <DialogContent className="max-w-5xl" closeLabel={t('operations.banners.actions.close')}>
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

      <Dialog
        open={deleting !== null}
        onOpenChange={(next) => {
          if (!next && !deleteMutation.isPending) setDeleting(null);
        }}
      >
        <DialogContent closeLabel={t('operations.banners.actions.close')}>
          <DialogHeader>
            <DialogTitle>{t('operations.banners.actions.deleteTitle')}</DialogTitle>
            <DialogDescription>
              {deleting
                ? `${deleting.name}: ${t('operations.banners.actions.confirmDelete')}`
                : ''}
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
  canEdit,
  canUploadImage,
  open,
  onClose,
}: {
  banner?: BannerResponse;
  canEdit: boolean;
  canUploadImage: boolean;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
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
  const fallbackError = t('operations.banners.errors.requestFailed');

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError(null);
    setImageError(null);
    const parsed = parseBannerForm({ name, duration, active, startDate, endDate });
    if (!parsed.success) {
      setFieldErrors(translateFieldErrors(parsed.fieldErrors, t));
      return;
    }
    setFieldErrors({});
    setSaving(true);
    const body = toBannerRequestBody(parsed.data);
    const targetId = banner?.id ?? createdId;
    let savedId: number;
    try {
      if (targetId !== undefined) {
        if (banner !== undefined || canEdit) {
          await updateMutation.mutateAsync({ id: targetId, body });
        }
        savedId = targetId;
      } else {
        const created = await createMutation.mutateAsync(body);
        savedId = created.id;
        setCreatedId(created.id);
        setPreviewBannerId(created.id);
      }
    } catch (error) {
      const parsedError = parseBannerRequestError(error, fallbackError);
      setFieldErrors(parsedError.fieldErrors);
      setServerError(parsedError.messages.join(' '));
      setSaving(false);
      return;
    }

    if (canUploadImage && imageFile) {
      try {
        await uploadMutation.mutateAsync({ id: savedId, file: imageFile });
      } catch (error) {
        setImageError(parseBannerImageError(error, fallbackError));
        setSaving(false);
        return;
      }
    }
    setSaving(false);
    onClose();
  };

  return (
    <Dialog
      open={open}
      busy={saving}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
        closeLabel={t('operations.banners.actions.close')}
      >
        <DialogHeader>
          <DialogTitle>
            {banner
              ? t('operations.banners.form.editTitle')
              : t('operations.banners.form.createTitle')}
          </DialogTitle>
          <DialogDescription>{t('operations.banners.form.posHelp')}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={(event) => void onSubmit(event)}
        >
          {serverError ? <Alert variant="destructive">{serverError}</Alert> : null}
          <FormField
            error={fieldErrors.name}
            id="banner-name"
            label={t('operations.banners.form.name')}
          >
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
            <DateField
              data-proof-mask={banner ? undefined : ''}
              label={t('operations.banners.form.startDate')}
              onValueChange={setStartDate}
              value={startDate}
              withTime
            />
          </FormField>
          <FormField
            error={fieldErrors.endDate}
            id="banner-end"
            label={t('operations.banners.form.endDate')}
          >
            <DateField
              data-proof-mask={banner ? undefined : ''}
              label={t('operations.banners.form.endDate')}
              onValueChange={setEndDate}
              value={endDate}
              withTime
            />
          </FormField>
          {canUploadImage ? (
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
          ) : null}
          <Dialog
            open={enlargedUrl !== null}
            onOpenChange={(next) => {
              if (!next) setEnlargedUrl(null);
            }}
          >
            <DialogContent
              className="max-w-5xl"
              closeLabel={t('operations.banners.actions.close')}
            >
              <DialogHeader>
                <DialogTitle>{t('operations.banners.form.image')}</DialogTitle>
                <DialogDescription>
                  {t('operations.banners.actions.imagePreview')}
                </DialogDescription>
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
          <div className="flex justify-end gap-2">
            <Button disabled={saving} type="button" variant="outline" onClick={onClose}>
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
  if (!session.can('get', 'all', 'Banner', '*')) {
    return (
      <Alert title={t('operations.banners.noAccessTitle')} variant="destructive">
        {t('operations.banners.noAccess')}
      </Alert>
    );
  }
  return <BannersAdmin />;
}
