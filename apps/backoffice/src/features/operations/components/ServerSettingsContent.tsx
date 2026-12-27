import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Label,
  PageHeader,
  Skeleton,
  Switch,
} from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import {
  canChangeMaintenance,
  maintenanceHint,
  type MaintenanceHint,
  type SettingsReadState,
} from '../hooks/server-settings.pure';
import { ServiceMessageCard, type ServiceMessageCardProps } from './ServiceMessageCard';
import { OpeningCategoriesCard, type OpeningCategoriesCardProps } from './OpeningCategoriesCard';

export interface SettingsCardModel {
  state: SettingsReadState;
  value: boolean | null;
  fetching: boolean;
  loadError: string | null;
}

export interface ServerSettingsContentProps {
  maintenance: SettingsCardModel;
  wrapped: SettingsCardModel;
  serviceMessage: ServiceMessageCardProps;
  openingCategories: OpeningCategoriesCardProps;
  canManageMaintenance: boolean;
  overrideMaintenance: boolean;
  canManageWrapped: boolean;
  savingMaintenance: boolean;
  savingWrapped: boolean;
  maintenanceSaveError: string | null;
  wrappedSaveError: string | null;
  announcement: string;
  onMaintenanceChange: (enabled: boolean) => void;
  onWrappedChange: (enabled: boolean) => void;
  onRetryMaintenance: () => void;
  onRetryWrapped: () => void;
  onRetryMaintenanceSave: () => void;
  onRetryWrappedSave: () => void;
}

interface SettingsCardProps {
  testId: string;
  title: string;
  description: string;
  model: SettingsCardModel;
  switchId: string;
  switchLabel: string;
  hintId: string;
  hint: string | null;
  canChange: boolean;
  saving: boolean;
  saveError: string | null;
  loadErrorTitle: string;
  saveErrorTitle: string;
  onTone: 'success' | 'warning';
  onCheckedChange: (enabled: boolean) => void;
  onRetryLoad: () => void;
  onRetrySave: () => void;
}

function SettingsCard({
  testId,
  title,
  description,
  model,
  switchId,
  switchLabel,
  hintId,
  hint,
  canChange,
  saving,
  saveError,
  loadErrorTitle,
  saveErrorTitle,
  onTone,
  onCheckedChange,
  onRetryLoad,
  onRetrySave,
}: SettingsCardProps) {
  const { t } = useTranslation();
  const loaded = model.state === 'loaded';
  const loading = model.state === 'loading';
  const value = model.value === true;
  const badgeVariant = value ? onTone : 'neutral';
  const describedBy = hint ? hintId : undefined;

  return (
    <Card aria-busy={loading || undefined} className="flex flex-col" data-testid={testId}>
      <CardHeader className="flex-row items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <CardTitle>{title}</CardTitle>
          <p className="max-w-prose text-sm text-muted-foreground">{description}</p>
        </div>
        {loading ? (
          <Skeleton className="h-5 w-10 shrink-0 rounded-full" />
        ) : loaded ? (
          <Badge className="h-5 w-10 shrink-0 justify-center" variant={badgeVariant}>
            {value ? t('operations.serverSettings.on') : t('operations.serverSettings.off')}
          </Badge>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {model.state === 'error' ? (
          <Alert title={loadErrorTitle} variant="destructive">
            <div className="flex flex-col items-start gap-2">
              {model.loadError ? <span>{model.loadError}</span> : null}
              <Button onClick={onRetryLoad} size="sm" variant="outline">
                {t('operations.serverSettings.retry')}
              </Button>
            </div>
          </Alert>
        ) : (
          <>
            <div className="flex min-h-6 items-center gap-3">
              <div className="flex flex-1 flex-col gap-1">
                <Label htmlFor={switchId}>{switchLabel}</Label>
                {hint ? (
                  <p className="text-xs text-muted-foreground" id={hintId}>
                    {hint}
                  </p>
                ) : null}
              </div>
              {loaded && model.fetching ? (
                <span className="text-xs text-muted-foreground" role="status">
                  {t('operations.serverSettings.checking')}
                </span>
              ) : null}
              {loading ? (
                <Skeleton className="h-6 w-11 shrink-0 rounded-full" />
              ) : (
                <Switch
                  aria-describedby={describedBy}
                  checked={value}
                  disabled={!canChange}
                  id={switchId}
                  onCheckedChange={(checked) => onCheckedChange(checked === true)}
                  pending={saving}
                />
              )}
            </div>
            {loaded && model.loadError ? (
              <Alert title={loadErrorTitle} variant="destructive">
                <div className="flex flex-col items-start gap-2">
                  <span>{model.loadError}</span>
                  <Button onClick={onRetryLoad} size="sm" variant="outline">
                    {t('operations.serverSettings.retry')}
                  </Button>
                </div>
              </Alert>
            ) : null}
            {saveError ? (
              <Alert title={saveErrorTitle} variant="destructive">
                <div className="flex flex-col items-start gap-2">
                  <span>{saveError}</span>
                  <Button onClick={onRetrySave} size="sm" variant="outline">
                    {t('operations.serverSettings.retry')}
                  </Button>
                </div>
              </Alert>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export function ServerSettingsContent({
  maintenance,
  wrapped,
  serviceMessage,
  openingCategories,
  canManageMaintenance,
  overrideMaintenance,
  canManageWrapped,
  savingMaintenance,
  savingWrapped,
  maintenanceSaveError,
  wrappedSaveError,
  announcement,
  onMaintenanceChange,
  onWrappedChange,
  onRetryMaintenance,
  onRetryWrapped,
  onRetryMaintenanceSave,
  onRetryWrappedSave,
}: ServerSettingsContentProps) {
  const { t } = useTranslation();
  const maintenanceAccess = {
    canManage: canManageMaintenance,
    overrideMaintenance,
    currentValue: maintenance.value,
  };
  const maintenancePauseHint: MaintenanceHint | null = maintenanceHint(maintenanceAccess);
  const maintenanceCanChange = canChangeMaintenance(maintenanceAccess);
  const maintenanceHintText = maintenancePauseHint
    ? maintenancePauseHint === 'permission'
      ? t('operations.serverSettings.maintenance.permissionHint')
      : t('operations.serverSettings.maintenance.overrideHint')
    : null;
  const wrappedHintText = canManageWrapped ? null : t('operations.serverSettings.wrapped.permissionHint');

  return (
    <div className="flex flex-col gap-6" data-testid="server-settings-content">
      <p aria-live="polite" className="sr-only" role="status">
        {announcement}
      </p>
      <PageHeader title={t('operations.serverSettings.title')} />
      <div className="grid gap-6 md:grid-cols-2">
        <SettingsCard
          canChange={maintenanceCanChange}
          description={t('operations.serverSettings.maintenance.description')}
          hint={maintenanceHintText}
          hintId="maintenance-mode-hint"
          loadErrorTitle={t('operations.serverSettings.errors.loadMaintenance')}
          model={maintenance}
          onCheckedChange={onMaintenanceChange}
          onRetryLoad={onRetryMaintenance}
          onRetrySave={onRetryMaintenanceSave}
          onTone="warning"
          saveError={maintenanceSaveError}
          saveErrorTitle={t('operations.serverSettings.errors.saveMaintenance')}
          saving={savingMaintenance}
          switchId="maintenance-mode-switch"
          switchLabel={t('operations.serverSettings.maintenance.switchLabel')}
          testId="maintenance-settings-card"
          title={t('operations.serverSettings.maintenance.title')}
        />
        <SettingsCard
          canChange={canManageWrapped}
          description={t('operations.serverSettings.wrapped.description')}
          hint={wrappedHintText}
          hintId="wrapped-enabled-hint"
          loadErrorTitle={t('operations.serverSettings.errors.loadWrapped')}
          model={wrapped}
          onCheckedChange={onWrappedChange}
          onRetryLoad={onRetryWrapped}
          onRetrySave={onRetryWrappedSave}
          onTone="success"
          saveError={wrappedSaveError}
          saveErrorTitle={t('operations.serverSettings.errors.saveWrapped')}
          saving={savingWrapped}
          switchId="wrapped-enabled-switch"
          switchLabel={t('operations.serverSettings.wrapped.switchLabel')}
          testId="wrapped-settings-card"
          title={t('operations.serverSettings.wrapped.title')}
        />
        <ServiceMessageCard {...serviceMessage} />
        <OpeningCategoriesCard {...openingCategories} />
      </div>
    </div>
  );
}
