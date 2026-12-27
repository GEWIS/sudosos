import {
  useAlcoholTime,
  useLiveReconnect,
  useLiveRoom,
  useRefreshTillToken,
  useReloadPointOfSale,
  useSession,
  useTill,
  type LiveRoomState,
  type PointOfSaleWithContainersResponse,
} from '@sudosos/api';
import { setColorMode, useColorMode, useTheme } from '@sudosos/ui';
import { useCallback, useRef, useState } from 'react';
import { formatOwnerName, readTokenExpiry } from '../hooks/diagnostics.pure';
import {
  DiagnosticsDialog,
  type DiagnosticsAction,
  type DiagnosticsActionState,
  type DiagnosticsHomeReturnState,
} from './DiagnosticsDialog';

function reconnectStateOf(
  live: LiveRoomState,
  joinsBefore: number | null,
): DiagnosticsActionState {
  if (joinsBefore === null) return 'idle';
  if (live.joins > joinsBefore) return 'done';
  return live.status === 'lost' ? 'failed' : 'pending';
}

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
  const theme = useTheme();
  const alcoholTime = useAlcoholTime();

  const [joinsBeforeReconnect, setJoinsBeforeReconnect] = useState<number | null>(null);
  const [refreshState, setRefreshState] = useState<DiagnosticsActionState>('idle');
  const [reloadState, setReloadState] = useState<DiagnosticsActionState>('idle');
  const [homeReturnState, setHomeReturnState] = useState<DiagnosticsHomeReturnState>('idle');
  const refreshPendingRef = useRef(false);
  const reloadPendingRef = useRef(false);
  const homeReturnPendingRef = useRef(false);

  const handleReconnectLive = useCallback(() => {
    reconnectLive();
    setJoinsBeforeReconnect(live.joins);
  }, [live.joins, reconnectLive]);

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
    void reloadPointOfSale()
      .then((reloaded) => setReloadState(reloaded === null ? 'failed' : 'done'))
      .finally(() => {
        reloadPendingRef.current = false;
      });
  }, [reloadPointOfSale]);

  const handleActionDoneShown = useCallback((action: DiagnosticsAction) => {
    if (action === 'reconnect') setJoinsBeforeReconnect(null);
    else if (action === 'refresh') setRefreshState('idle');
    else setReloadState('idle');
  }, []);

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
      alcoholTime={alcoholTime}
      colorMode={colorMode}
      homeReturnState={homeReturnState}
      homeTill={homeTill}
      liveJoins={live.joins}
      liveStatus={live.status}
      onActionDoneShown={handleActionDoneShown}
      onClearHomeTill={handleClearHomeTill}
      onColorModeChange={setColorMode}
      onOpenChange={onOpenChange}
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
      reconnectState={reconnectStateOf(live, joinsBeforeReconnect)}
      refreshState={refreshState}
      reloadState={reloadState}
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
