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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormField,
  Input,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { UnsavedChangesGuard } from '../../../layouts/UnsavedChangesGuard';
import { DetailColumns } from '../../../lib/DetailPage';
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
import { PosThemeField, PosThemeReadout } from './PosThemeField';

export interface PosOverviewTabProps {
  pointOfSale: PointOfSaleWithContainersResponse;
  canEdit: boolean;
  canOpenUsers: boolean;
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
  onToggleContainer: (id: number) => void;
  onSave: (body: UpdatePointOfSaleRequest) => Promise<unknown>;
}

export function PosOverviewTab({
  pointOfSale,
  canEdit,
  canOpenUsers,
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
  onToggleContainer,
  onSave,
}: PosOverviewTabProps) {
  const { t } = useTranslation();
  const id = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<PosDraft | null>(null);
  const [nameError, setNameError] = useState<string>();
  const [justSaved, setJustSaved] = useState(false);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  const saved = toPosDraft(pointOfSale);
  const values = draft ?? saved;
  const dirty = draft !== null && isPosDraftDirty(draft, saved);
  const ownerName = personName(pointOfSale.owner);
  const canAddContainers = canEdit && canListContainers;
  const rolesEditable = canEdit && canPickRoles && !values.useAuthentication;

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

  const addButton = canAddContainers ? (
    <Button onClick={() => setPickerOpen(true)} size="sm" variant="outline">
      <Plus aria-hidden="true" className="size-3.5" />
      {t('points-of-sale.containers.add')}
    </Button>
  ) : null;

  return (
    <>
      <UnsavedChangesGuard dirty={canEdit && dirty && !isDeleting} harmlessSearchKey="open" />
      <form noValidate onSubmit={(event) => void submit(event)}>
        <DetailColumns
          rail={
            <Card data-testid="pos-settings">
              <CardHeader className="flex min-h-17 flex-row items-center pb-3">
                <CardTitle>{t('points-of-sale.settings.title')}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pb-5">
                <div className="space-y-1.5">
                  <p className="text-sm font-medium text-foreground">
                    {t('points-of-sale.detail.ownedBy')}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {canOpenUsers ? (
                      <Link
                        className="rounded-sm font-medium text-foreground underline-offset-4 transition-colors duration-100 hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
                        params={{ userId: String(pointOfSale.owner.id) }}
                        state={breadcrumbLinkState(trail)}
                        to="/users/$userId"
                      >
                        {ownerName}
                      </Link>
                    ) : (
                      ownerName
                    )}
                  </p>
                </div>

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

                <div className="border-t border-border/70 pt-4">
                  <ModeCheckbox
                    checked={values.useAuthentication}
                    disabled={!canEdit || isSaving}
                    onChange={(useAuthentication) => edit({ useAuthentication })}
                  />
                </div>

                <section
                  aria-labelledby={`${id}-roles`}
                  className="space-y-1.5 border-t border-border/70 pt-4"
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

                <div className="border-t border-border/70 pt-4">
                  {canEdit ? (
                    <PosThemeField
                      disabled={isSaving}
                      draft={values}
                      onChange={(themeOverride) => edit({ themeOverride })}
                      pointOfSale={pointOfSale}
                    />
                  ) : (
                    <PosThemeReadout pointOfSale={pointOfSale} />
                  )}
                </div>

                {canEdit ? (
                  <div className="space-y-3 border-t border-border/70 pt-4">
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
              </CardContent>
            </Card>
          }
          railLabel={t('points-of-sale.settings.title')}
        >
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
        </DetailColumns>
      </form>

      {canAddContainers ? (
        <Dialog onOpenChange={setPickerOpen} open={pickerOpen}>
          <DialogContent closeLabel={t('app.close')} layout="sheet">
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
            <DialogFooter className="mt-4">
              <Button onClick={() => setPickerOpen(false)}>
                {t('points-of-sale.actions.done')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
