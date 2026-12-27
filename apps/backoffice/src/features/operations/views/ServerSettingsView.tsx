import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  canManageMaintenance as hasMaintenancePermission,
  canManageServiceMessage,
  canManageOpeningCategories,
  canManageWrapped as hasWrappedPermission,
  canOpenServerSettings as canSeeServerSettings,
  useOpeningCategories,
  usePing,
  useServiceMessage,
  useProductCategories,
  useSession,
  useSetMaintenanceMode,
  useSetServiceMessage,
  useSetOpeningCategories,
  useSetWrappedEnabled,
  useWrappedEnabled,
  type OpeningCategoriesResponse,
} from '@sudosos/api';
import { Alert, ConfirmDialog } from '@sudosos/ui';
import { ServerSettingsContent, type SettingsCardModel } from '../components/ServerSettingsContent';
import { settingsErrorMessage, settingsReadState } from '../hooks/server-settings.pure';

interface SaveFailure {
  message: string;
  attempted: boolean;
}

interface OpeningCategoriesFailure {
  message: string;
  attempted: OpeningCategoriesResponse;
}

function ServerSettingsAdmin() {
  const { t } = useTranslation();
  const session = useSession();
  const ping = usePing();
  const wrapped = useWrappedEnabled();
  const opening = useOpeningCategories();
  const categories = useProductCategories();
  const openingMutation = useSetOpeningCategories();
  const maintenanceMutation = useSetMaintenanceMode();
  const wrappedMutation = useSetWrappedEnabled();
  const serviceMessage = useServiceMessage();
  const serviceMessageMutation = useSetServiceMessage();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [maintenanceSaveError, setMaintenanceSaveError] = useState<SaveFailure | null>(null);
  const [wrappedSaveError, setWrappedSaveError] = useState<SaveFailure | null>(null);
  const [serviceMessageSaveError, setServiceMessageSaveError] = useState<string | null>(null);
  const [openingSaveError, setOpeningSaveError] = useState<OpeningCategoriesFailure | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const canManageMaintenance = hasMaintenancePermission(session.can);
  const canManageWrapped = hasWrappedPermission(session.can);
  const maintenanceValue = ping.data?.maintenanceMode;
  const wrappedValue = wrapped.data?.enabled;

  const maintenanceModel: SettingsCardModel = {
    state: settingsReadState({
      hasValue: maintenanceValue !== undefined,
      isError: ping.isError,
    }),
    value: maintenanceValue ?? null,
    fetching: ping.isFetching && maintenanceValue !== undefined,
    loadError: ping.isError
      ? settingsErrorMessage(ping.error, t('operations.serverSettings.errors.loadMaintenance'))
      : null,
  };
  const wrappedModel: SettingsCardModel = {
    state: settingsReadState({
      hasValue: wrappedValue !== undefined,
      isError: wrapped.isError,
    }),
    value: wrappedValue ?? null,
    fetching: wrapped.isFetching && wrappedValue !== undefined,
    loadError: wrapped.isError
      ? settingsErrorMessage(wrapped.error, t('operations.serverSettings.errors.loadWrapped'))
      : null,
  };

  const performMaintenanceToggle = async (enabled: boolean) => {
    setMaintenanceSaveError(null);
    setAnnouncement('');
    try {
      await maintenanceMutation.mutateAsync(enabled);
      setAnnouncement(
        t(
          enabled
            ? 'operations.serverSettings.status.maintenanceEnabled'
            : 'operations.serverSettings.status.maintenanceDisabled',
        ),
      );
      setConfirmOpen(false);
    } catch (error) {
      setMaintenanceSaveError({
        message: settingsErrorMessage(error, t('operations.serverSettings.errors.saveMaintenance')),
        attempted: enabled,
      });
      setConfirmOpen(false);
    }
  };

  const performWrappedToggle = async (enabled: boolean) => {
    setWrappedSaveError(null);
    setAnnouncement('');
    try {
      await wrappedMutation.mutateAsync(enabled);
      setAnnouncement(
        t(
          enabled
            ? 'operations.serverSettings.status.wrappedEnabled'
            : 'operations.serverSettings.status.wrappedDisabled',
        ),
      );
    } catch (error) {
      setWrappedSaveError({
        message: settingsErrorMessage(error, t('operations.serverSettings.errors.saveWrapped')),
        attempted: enabled,
      });
    }
  };

  const saveServiceMessage = async (message: string) => {
    setServiceMessageSaveError(null);
    setAnnouncement('');
    try {
      await serviceMessageMutation.mutateAsync(message);
      setAnnouncement(
        t(
          message === ''
            ? 'operations.serverSettings.status.serviceMessageRemoved'
            : 'operations.serverSettings.status.serviceMessageSaved',
        ),
      );
      return true;
    } catch (error) {
      setServiceMessageSaveError(
        settingsErrorMessage(error, t('operations.serverSettings.errors.saveServiceMessage')),
      );
      return false;
    }
  };

  const openingLoadFailure = opening.error ?? categories.error;
  const saveOpening = async (attempted: OpeningCategoriesResponse) => {
    setOpeningSaveError(null);
    setAnnouncement('');
    try {
      await openingMutation.mutateAsync(attempted);
      setAnnouncement(t('operations.serverSettings.status.openingCategoriesSaved'));
    } catch (error) {
      setOpeningSaveError({
        message: settingsErrorMessage(
          error,
          t('operations.serverSettings.errors.saveOpeningCategories'),
        ),
        attempted,
      });
    }
  };

  const onMaintenanceChange = (enabled: boolean) => {
    if (enabled) {
      setMaintenanceSaveError(null);
      setConfirmOpen(true);
      return;
    }
    void performMaintenanceToggle(false);
  };

  return (
    <>
      <ServerSettingsContent
        announcement={announcement}
        canManageMaintenance={canManageMaintenance}
        canManageWrapped={canManageWrapped}
        maintenance={maintenanceModel}
        maintenanceSaveError={maintenanceSaveError?.message ?? null}
        onMaintenanceChange={onMaintenanceChange}
        onRetryMaintenance={() => void ping.refetch()}
        onRetryMaintenanceSave={() => {
          if (maintenanceSaveError) void performMaintenanceToggle(maintenanceSaveError.attempted);
        }}
        onRetryWrapped={() => void wrapped.refetch()}
        onRetryWrappedSave={() => {
          if (wrappedSaveError) void performWrappedToggle(wrappedSaveError.attempted);
        }}
        onWrappedChange={(enabled) => void performWrappedToggle(enabled)}
        openingCategories={{
          state: settingsReadState({
            hasValue: opening.data !== undefined && categories.data !== undefined,
            isError: opening.isError || categories.isError,
          }),
          value: opening.data ?? null,
          options: categories.data ?? [],
          loadError: openingLoadFailure
            ? settingsErrorMessage(
                openingLoadFailure,
                t('operations.serverSettings.errors.loadOpeningCategories'),
              )
            : null,
          canManage: canManageOpeningCategories(session.can),
          saving: openingMutation.isPending,
          saveError: openingSaveError?.message ?? null,
          onChange: (next) => void saveOpening(next),
          onRetryLoad: () => {
            void opening.refetch();
            void categories.refetch();
          },
          onRetrySave: () => {
            if (openingSaveError) void saveOpening(openingSaveError.attempted);
          },
        }}
        overrideMaintenance={session.overrideMaintenance}
        savingMaintenance={maintenanceMutation.isPending}
        savingWrapped={wrappedMutation.isPending}
        serviceMessage={{
          state: settingsReadState({
            hasValue: serviceMessage.data !== undefined,
            isError: serviceMessage.isError,
          }),
          stored: serviceMessage.data?.message ?? null,
          loadError: serviceMessage.isError
            ? settingsErrorMessage(
                serviceMessage.error,
                t('operations.serverSettings.errors.loadServiceMessage'),
              )
            : null,
          canChange: canManageServiceMessage(session.can),
          saving: serviceMessageMutation.isPending,
          saveError: serviceMessageSaveError,
          onRetryLoad: () => void serviceMessage.refetch(),
          onSave: saveServiceMessage,
        }}
        wrapped={wrappedModel}
        wrappedSaveError={wrappedSaveError?.message ?? null}
      />

      <ConfirmDialog
        busy={maintenanceMutation.isPending}
        cancelLabel={t('operations.serverSettings.maintenance.cancel')}
        closeLabel={t('app.close')}
        confirmLabel={t('operations.serverSettings.maintenance.confirm')}
        description={t('operations.serverSettings.maintenance.confirmDescription')}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          document.getElementById('maintenance-mode-switch')?.focus();
        }}
        onConfirm={() => void performMaintenanceToggle(true)}
        onOpenChange={setConfirmOpen}
        open={confirmOpen}
        pendingLabel={t('operations.serverSettings.saving')}
        title={t('operations.serverSettings.maintenance.confirmTitle')}
        tone="primary"
      />
    </>
  );
}

export function ServerSettingsView() {
  const { t } = useTranslation();
  const session = useSession();
  if (!canSeeServerSettings(session.can)) {
    return (
      <Alert title={t('operations.serverSettings.noAccessTitle')} variant="destructive">
        {t('operations.serverSettings.noAccess')}
      </Alert>
    );
  }
  return <ServerSettingsAdmin />;
}
