import type {
  PointOfSaleWithContainersResponse,
  RoleResponse,
  UpdatePointOfSaleRequest,
} from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Collapse,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
  isGewisTheme,
} from '@sudosos/ui';
import { Plus } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { UnsavedChangesGuard } from '../../../layouts/UnsavedChangesGuard';
import {
  isPosDraftDirty,
  personName,
  posErrorKey,
  posNameSchema,
  toggleContainer,
  toggleId,
  toPosDraft,
  toPosUpdate,
  type PosDraft,
  type PosListState,
} from '../hooks/pos.pure';
import { CashierRoleOptions } from './CashierRoleOptions';
import { ContainerPicker } from './ContainerPicker';
import { ModeCheckbox } from './ModeCheckbox';
import { PosContainerList } from './PosContainerList';
import { PosPairedDevices } from './PosPairedDevices';

export interface PosOverviewTabProps {
  pointOfSale: PointOfSaleWithContainersResponse;
  canEdit: boolean;
  canDelete: boolean;
  canListContainers: boolean;
  canOpenProducts: boolean;
  canEditContainer: (ownerId: number) => boolean;
  openContainerIds: readonly number[];
  canPickRoles: boolean;
  rolesState: PosListState;
  roles: readonly RoleResponse[];
  trail: readonly BreadcrumbCrumb[];
  isSaving: boolean;
  isDeleting: boolean;
  isUnpairing: boolean;
  onToggleContainer: (id: number) => void;
  onSave: (body: UpdatePointOfSaleRequest) => Promise<unknown>;
  onUnpair: () => Promise<unknown>;
  onDelete: () => Promise<unknown>;
}

export function PosOverviewTab({
  pointOfSale,
  canEdit,
  canDelete,
  canListContainers,
  canOpenProducts,
  canEditContainer,
  openContainerIds,
  canPickRoles,
  rolesState,
  roles,
  trail,
  isSaving,
  isDeleting,
  isUnpairing,
  onToggleContainer,
  onSave,
  onUnpair,
  onDelete,
}: PosOverviewTabProps) {
  const { t } = useTranslation();
  const id = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<PosDraft | null>(null);
  const [nameError, setNameError] = useState<string>();
  const [justSaved, setJustSaved] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<unknown>(null);
  const [leaving, setLeaving] = useState(false);

  const saved = toPosDraft(pointOfSale);
  const values = draft ?? saved;
  const dirty = draft !== null && isPosDraftDirty(draft, saved);
  const ownerName = personName(pointOfSale.owner);
  const canAddContainers = canEdit && canListContainers;
  const rolesEditable = canEdit && canPickRoles && !values.useAuthentication;
  const theme = isGewisTheme(pointOfSale.theme) ? pointOfSale.theme : null;

  function edit(patch: Partial<PosDraft>) {
    setJustSaved(false);
    setSaveError(null);
    setDraft({ ...values, ...patch });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const name = posNameSchema.safeParse(values.name);
    if (!name.success) {
      setNameError(name.error.issues[0]?.message);
      nameRef.current?.focus();
      return;
    }
    setNameError(undefined);
    setSaveError(null);
    try {
      await onSave(toPosUpdate(values, saved));
      setDraft(null);
      setJustSaved(true);
    } catch (error) {
      setSaveError(error);
    }
  }

  async function confirmDelete() {
    setDeleteError(null);
    setLeaving(true);
    try {
      await onDelete();
    } catch (error) {
      setLeaving(false);
      setDeleteError(error);
      setConfirmOpen(false);
    }
  }

  const addButton = canAddContainers ? (
    <Button onClick={() => setPickerOpen(true)} size="sm" variant="outline">
      <Plus aria-hidden="true" className="size-3.5" />
      {t('points-of-sale.containers.add')}
    </Button>
  ) : null;

  return (
    <>
      <UnsavedChangesGuard dirty={canEdit && dirty && !leaving} harmlessSearchKey="open" />
      <form
        className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <div className="contents lg:grid lg:min-w-0 lg:gap-5">
          <Card className="min-w-0" data-testid="pos-containers">
            <CardHeader className="flex min-h-17 flex-row flex-wrap items-center justify-between gap-3 pb-3">
              <CardTitle>
                {t('points-of-sale.containers.title')}
                <span className="ml-2 text-sm font-normal tabular-nums text-muted-foreground">
                  {values.containers.length}
                </span>
              </CardTitle>
              {values.containers.length > 0 ? addButton : null}
            </CardHeader>
            <CardContent className="pb-5">
              {values.containers.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-8 text-center">
                  <p className="text-sm text-muted-foreground">
                    {t('points-of-sale.containers.empty')}
                  </p>
                  {addButton}
                </div>
              ) : (
                <PosContainerList
                  canEdit={canEdit}
                  canOpenContainers={canListContainers}
                  canOpenProducts={canOpenProducts}
                  canEditContainer={canEditContainer}
                  containers={values.containers}
                  disabled={isSaving}
                  onRemove={(container) =>
                    edit({ containers: toggleContainer(values.containers, container) })
                  }
                  onToggleOpen={onToggleContainer}
                  openIds={openContainerIds}
                  trail={trail}
                />
              )}
              <div className="mt-3 space-y-1 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                <p>{t('points-of-sale.containers.revenueNote')}</p>
                {canEdit && !canListContainers ? (
                  <p>{t('points-of-sale.containers.noPermission')}</p>
                ) : null}
              </div>
            </CardContent>
          </Card>
          {canEdit ? (
            <PosPairedDevices
              disabled={isDeleting}
              isUnpairing={isUnpairing}
              name={pointOfSale.name}
              onUnpair={onUnpair}
            />
          ) : null}
        </div>

        <aside aria-labelledby={`${id}-settings`} className="lg:sticky lg:top-0">
          <Card data-testid="pos-settings">
            <CardHeader className="flex min-h-17 flex-row items-center pb-3">
              <CardTitle id={`${id}-settings`}>{t('points-of-sale.settings.title')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pb-5">
              <FormField
                error={nameError ? t(`points-of-sale.validation.${nameError}`) : undefined}
                id={`${id}-name`}
                label={t('points-of-sale.form.name')}
              >
                <Input
                  autoComplete="off"
                  className="h-9"
                  disabled={!canEdit || isSaving}
                  maxLength={64}
                  onChange={(event) => {
                    setNameError(undefined);
                    edit({ name: event.target.value });
                  }}
                  ref={nameRef}
                  value={values.name}
                />
              </FormField>

              <div className="border-t border-border/70 pt-3">
                <ModeCheckbox
                  checked={values.useAuthentication}
                  disabled={!canEdit || isSaving}
                  onChange={(useAuthentication) => edit({ useAuthentication })}
                />
              </div>

              <section
                aria-labelledby={`${id}-roles`}
                className="space-y-1.5 border-t border-border/70 pt-3"
              >
                <h3 className="text-sm font-medium text-foreground" id={`${id}-roles`}>
                  {t('points-of-sale.roles.title')}
                </h3>
                {rolesEditable ? (
                  <CashierRoleOptions
                    disabled={isSaving}
                    onToggle={(roleId) =>
                      edit({ cashierRoleIds: toggleId(values.cashierRoleIds, roleId) })
                    }
                    roles={roles}
                    selectedIds={values.cashierRoleIds}
                    state={rolesState}
                  />
                ) : null}
                {!rolesEditable || rolesState === 'error' ? (
                  <p className="text-sm text-foreground">
                    {pointOfSale.cashierRoles.map((role) => role.name).join(', ') || (
                      <span className="text-muted-foreground">
                        {t('points-of-sale.roles.none')}
                      </span>
                    )}
                  </p>
                ) : null}
                {values.useAuthentication ? (
                  <p className="text-xs text-muted-foreground">
                    {t('points-of-sale.roles.selfServiceNote')}
                  </p>
                ) : canEdit && !canPickRoles ? (
                  <p className="text-xs text-muted-foreground">
                    {t('points-of-sale.roles.readOnly')}
                  </p>
                ) : null}
              </section>

              {theme ? (
                <Collapse open={!values.useAuthentication}>
                  <dl className="flex items-center justify-between gap-3 border-t border-border/70 pt-3 text-sm">
                    <dt className="text-muted-foreground">{t('points-of-sale.settings.theme')}</dt>
                    <dd className="flex min-w-0 items-center gap-2 text-foreground">
                      <span className="flex" data-theme={theme}>
                        <span
                          aria-hidden="true"
                          className="size-3.5 rounded-full border border-border bg-primary"
                        />
                      </span>
                      {t(`points-of-sale.themes.${theme}`)}
                    </dd>
                  </dl>
                </Collapse>
              ) : null}

              {canEdit ? (
                <div className="space-y-3 border-t border-border/70 pt-3">
                  {saveError ? (
                    <Alert variant="destructive">
                      {t(`points-of-sale.errors.${posErrorKey(saveError)}`)}
                    </Alert>
                  ) : null}
                  <div className="flex items-center justify-between gap-3">
                    <p
                      className={
                        justSaved
                          ? 'text-xs font-medium text-success'
                          : 'text-xs text-muted-foreground'
                      }
                      role="status"
                    >
                      {justSaved
                        ? t('points-of-sale.settings.saved')
                        : t('points-of-sale.settings.notice')}
                    </p>
                    <Button
                      aria-busy={isSaving || undefined}
                      className="h-9 shrink-0"
                      disabled={!dirty || isSaving}
                      type="submit"
                    >
                      {isSaving
                        ? t('points-of-sale.actions.saving')
                        : t('points-of-sale.actions.save')}
                    </Button>
                  </div>
                </div>
              ) : null}

              {canDelete ? (
                <div className="space-y-3 border-t border-border/70 pt-3">
                  {deleteError ? (
                    <Alert variant="destructive">
                      {t(`points-of-sale.errors.${posErrorKey(deleteError)}`)}
                    </Alert>
                  ) : null}
                  <div className="flex justify-end">
                    <Button
                      disabled={isDeleting || isSaving}
                      onClick={() => setConfirmOpen(true)}
                      size="sm"
                      variant="destructive"
                    >
                      {t('points-of-sale.actions.delete')}
                    </Button>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </aside>
      </form>

      {canAddContainers ? (
        <Dialog onOpenChange={setPickerOpen} open={pickerOpen}>
          <DialogContent closeLabel={t('points-of-sale.actions.done')} layout="sheet">
            <DialogHeader className="mb-4 pr-10">
              <DialogTitle>{t('points-of-sale.containers.addTitle')}</DialogTitle>
              <DialogDescription>
                {t('points-of-sale.containers.addDescription', { owner: ownerName })}
              </DialogDescription>
            </DialogHeader>
            <ContainerPicker
              onToggle={(container) =>
                edit({ containers: toggleContainer(values.containers, container) })
              }
              ownerId={pointOfSale.owner.id}
              selected={values.containers}
            />
            <div className="mt-4 flex justify-end">
              <Button onClick={() => setPickerOpen(false)}>
                {t('points-of-sale.actions.done')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}

      {canDelete ? (
        <Dialog onOpenChange={setConfirmOpen} open={confirmOpen}>
          <DialogContent closeLabel={t('points-of-sale.actions.cancel')}>
            <DialogHeader>
              <DialogTitle className="pr-8 leading-snug">
                {t('points-of-sale.delete.confirmTitle', { name: pointOfSale.name })}
              </DialogTitle>
              <DialogDescription>{t('points-of-sale.delete.confirmBody')}</DialogDescription>
            </DialogHeader>
            <div className="flex justify-end gap-2 border-t border-border/70 pt-4">
              <Button
                disabled={isDeleting}
                onClick={() => setConfirmOpen(false)}
                variant="outline"
              >
                {t('points-of-sale.actions.cancel')}
              </Button>
              <Button
                aria-busy={isDeleting || undefined}
                disabled={isDeleting}
                onClick={() => void confirmDelete()}
                variant="destructive"
              >
                {isDeleting
                  ? t('points-of-sale.actions.deleting')
                  : t('points-of-sale.delete.confirmAction')}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
