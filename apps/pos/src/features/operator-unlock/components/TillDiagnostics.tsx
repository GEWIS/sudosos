import {
  useLiveReconnect,
  useLiveRoom,
  useRefreshTillToken,
  useReloadPointOfSale,
  useSession,
  useTill,
  type PointOfSaleWithContainersResponse,
} from '@sudosos/api';
import { setColorMode, setSeasonChoice, useColorMode, useSeasonChoice, useTheme } from '@sudosos/ui';
import { useCallback, useRef, useState } from 'react';
import { formatOwnerName, readTokenExpiry } from '../hooks/diagnostics.pure';
import {
  DiagnosticsDialog,
  type DiagnosticsHomeReturnState,
  type DiagnosticsRefreshState,
  type DiagnosticsReloadState,
} from './DiagnosticsDialog';

function ActiveDiagnostics({
  pointOfSale,
  online,
  onOpenChange,
}: {
  pointOfSale: PointOfSaleWithContainersResponse;
  online: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { token } = useSession();
  const { homeTill, setCurrentAsHomeTill, clearHomeTill, returnToHomeTill } = useTill();
  const live = useLiveRoom(`pos:${pointOfSale.id}:transactions`, {});
  const reconnectLive = useLiveReconnect();
  const refreshTillToken = useRefreshTillToken();
  const reloadPointOfSale = useReloadPointOfSale(pointOfSale.id);
  const colorMode = useColorMode();
  const seasonChoice = useSeasonChoice();
  const theme = useTheme();

  const [reconnected, setReconnected] = useState(false);
  const [refreshState, setRefreshState] = useState<DiagnosticsRefreshState>('idle');
  const [reloadState, setReloadState] = useState<DiagnosticsReloadState>('idle');
  const [homeReturnState, setHomeReturnState] = useState<DiagnosticsHomeReturnState>('idle');
  const refreshPendingRef = useRef(false);
  const reloadPendingRef = useRef(false);
  const homeReturnPendingRef = useRef(false);

  const handleReconnectLive = useCallback(() => {
    reconnectLive();
    setReconnected(true);
  }, [reconnectLive]);

  const handleRefreshToken = useCallback(() => {
    if (refreshPendingRef.current) return;
    refreshPendingRef.current = true;
    setRefreshState('pending');
    void refreshTillToken()
      .then((ok) => setRefreshState(ok ? 'done' : 'failed'))
      .catch(() => setRefreshState('failed'))
      .finally(() => {
        refreshPendingRef.current = false;
      });
  }, [refreshTillToken]);

  const handleReloadCatalog = useCallback(() => {
    if (reloadPendingRef.current) return;
    reloadPendingRef.current = true;
    setReloadState('pending');
    void reloadPointOfSale().finally(() => {
      reloadPendingRef.current = false;
      setReloadState('done');
    });
  }, [reloadPointOfSale]);

  const handleSetHomeTill = useCallback(() => {
    setCurrentAsHomeTill();
    setHomeReturnState('idle');
  }, [setCurrentAsHomeTill]);

  const handleClearHomeTill = useCallback(() => {
    clearHomeTill();
    setHomeReturnState('idle');
  }, [clearHomeTill]);

  const handleReturnToHomeTill = useCallback(() => {
    if (homeReturnPendingRef.current) return;
    homeReturnPendingRef.current = true;
    setHomeReturnState('pending');
    void returnToHomeTill()
      .then((ok) => {
        if (ok) {
          setHomeReturnState('idle');
          onOpenChange(false);
        } else {
          setHomeReturnState('failed');
        }
      })
      .catch(() => setHomeReturnState('failed'))
      .finally(() => {
        homeReturnPendingRef.current = false;
      });
  }, [returnToHomeTill, onOpenChange]);

  return (
    <DiagnosticsDialog
      colorMode={colorMode}
      homeReturnState={homeReturnState}
      homeTill={homeTill}
      liveJoins={live.joins}
      liveStatus={live.status}
      onClearHomeTill={handleClearHomeTill}
      onColorModeChange={setColorMode}
      onOpenChange={onOpenChange}
      onSeasonChoiceChange={setSeasonChoice}
      onReconnectLive={handleReconnectLive}
      onRefreshToken={handleRefreshToken}
      onReloadCatalog={handleReloadCatalog}
      onReturnToHomeTill={handleReturnToHomeTill}
      onSetHomeTill={handleSetHomeTill}
      online={online}
      open
      ownerName={formatOwnerName(pointOfSale.owner)}
      posId={pointOfSale.id}
      posName={pointOfSale.name}
      posRevision={pointOfSale.revision}
      reconnected={reconnected}
      refreshState={refreshState}
      reloadState={reloadState}
      seasonChoice={seasonChoice}
      selfService={pointOfSale.useAuthentication}
      theme={theme}
      tokenExpSeconds={readTokenExpiry(token)}
      version={__POS_VERSION__}
      viewport={`${window.innerWidth} x ${window.innerHeight}`}
    />
  );
}

export function TillDiagnostics({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { pointOfSale, posSession } = useTill();
  if (!open || pointOfSale === null) return null;
  const online = navigator.onLine && posSession.state !== 'offline';
  return (
    <ActiveDiagnostics
      key={pointOfSale.id}
      onOpenChange={onOpenChange}
      online={online}
      pointOfSale={pointOfSale}
    />
  );
}
