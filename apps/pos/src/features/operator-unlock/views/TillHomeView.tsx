import {
  useTill,
  type PointOfSaleWithContainersResponse,
  type TillPerson,
} from '@sudosos/api';
import { useViewTransitionValue, type ViewTransitionType } from '@sudosos/ui';
import { useMemo, useState, type ComponentType } from 'react';
import { Coverable } from '../../../layouts/covered';
import { FeatureWorkspace, type TillWorkspaceProps } from '../../../layouts/workspace';
import { TillDiagnostics } from '../components/TillDiagnostics';
import { TillLinkCard } from '../components/LinkCardDialog';
import { LockedView } from './LockedView';
import { TillSettings } from './TillSettings';

type ActiveDialog = 'settings' | 'link-card' | 'diagnostics' | null;

interface TillViewSnapshot {
  isLocked: boolean;
  pointOfSale: PointOfSaleWithContainersResponse | null;
  person: TillPerson | null;
  visitId: string | null;
  keepsOrder: boolean;
}

function classifyTillTransition(
  prev: TillViewSnapshot,
  next: TillViewSnapshot,
): ViewTransitionType | null {
  if (prev.pointOfSale === null || next.pointOfSale === null) return null;
  if (prev.isLocked && !next.isLocked) return 'till-unlock';
  if (!prev.isLocked && next.isLocked) return 'till-lock';
  return null;
}

function ActiveTill({
  Workspace,
  pointOfSale,
  person,
  leave,
}: {
  Workspace: ComponentType<TillWorkspaceProps>;
} & Pick<TillWorkspaceProps, 'pointOfSale' | 'person' | 'leave'>) {
  const { posSession } = useTill();
  const [dialog, setDialog] = useState<ActiveDialog>(null);
  const mayOpenDialogs = person !== null && posSession.state === 'paired';
  if (!mayOpenDialogs && dialog !== null) setDialog(null);
  const closeDialog = (open: boolean) => {
    if (!open) setDialog(null);
  };

  return (
    <>
      <Workspace
        leave={leave}
        openDiagnostics={() => setDialog('diagnostics')}
        openLinkCard={() => setDialog('link-card')}
        openSettings={() => setDialog('settings')}
        person={person}
        pointOfSale={pointOfSale}
        requestSignIn={() => leave()}
      />
      <TillSettings onOpenChange={closeDialog} open={dialog === 'settings'} />
      <TillDiagnostics onOpenChange={closeDialog} open={dialog === 'diagnostics'} />
      {person !== null && pointOfSale.useAuthentication ? (
        <TillLinkCard
          onOpenChange={closeDialog}
          open={dialog === 'link-card'}
          person={person}
        />
      ) : null}
    </>
  );
}

export function TillHomeView({
  Workspace = FeatureWorkspace,
}: {
  Workspace?: ComponentType<TillWorkspaceProps>;
}) {
  const { pointOfSale, person, visitId, leave, work } = useTill();
  const isLocked = person === null;
  const keepsOrder = pointOfSale !== null && !pointOfSale.useAuthentication && work !== 'none';
  const live = useMemo<TillViewSnapshot>(
    () => ({ isLocked, pointOfSale, person, visitId, keepsOrder }),
    [isLocked, pointOfSale, person, visitId, keepsOrder],
  );
  const view = useViewTransitionValue(live, classifyTillTransition);
  const active = view.isLocked === isLocked ? live : view;

  if (active.pointOfSale === null) return null;
  const { id, useAuthentication: selfService } = active.pointOfSale;
  return (
    <>
      {active.isLocked ? <LockedView /> : null}
      {!active.isLocked || active.keepsOrder ? (
        <Coverable covered={active.isLocked}>
          <ActiveTill
            Workspace={Workspace}
            key={selfService ? `self-service:${id}:${active.visitId}` : `staffed:${id}`}
            leave={leave}
            person={active.person}
            pointOfSale={active.pointOfSale}
          />
        </Coverable>
      ) : null}
    </>
  );
}
