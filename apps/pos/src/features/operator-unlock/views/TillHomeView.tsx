import { useEndWorkOnUnmount, useTill, type TillPerson } from '@sudosos/api';
import { useState, type ComponentType } from 'react';
import { Coverable, FeatureWorkspace, type TillWorkspaceProps } from '../../../layouts/workspace';
import { TillLinkCard } from '../components/LinkCardDialog';
import { OpenTillScreen } from '../components/OpenTillScreen';
import { SignedInScreen } from '../components/SignedInScreen';
import { LockedView } from './LockedView';
import { TillSettings } from './TillSettings';

type ActiveDialog = 'settings' | 'link-card' | null;

function fullName(user: TillPerson['user']): string {
  return [user.firstName, user.lastName].filter(Boolean).join(' ');
}

function EmptyWorkspace({
  pointOfSale,
  person,
  leave,
  openSettings,
  openLinkCard,
}: TillWorkspaceProps) {
  if (person === null) return null;
  if (!pointOfSale.useAuthentication) {
    return <OpenTillScreen onOpenSettings={openSettings} tillName={pointOfSale.name} />;
  }
  return (
    <SignedInScreen
      name={fullName(person.user)}
      onLinkCard={openLinkCard}
      onOpenSettings={openSettings}
      onSignOut={leave}
    />
  );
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
  useEndWorkOnUnmount();

  return (
    <>
      <Workspace
        leave={leave}
        openLinkCard={() => setDialog('link-card')}
        openSettings={() => setDialog('settings')}
        person={person}
        pointOfSale={pointOfSale}
        requestSignIn={leave}
      />
      <TillSettings onOpenChange={closeDialog} open={dialog === 'settings'} />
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
  Workspace = FeatureWorkspace ?? EmptyWorkspace,
}: {
  Workspace?: ComponentType<TillWorkspaceProps>;
}) {
  const { pointOfSale, person, visitId, leave, work } = useTill();
  if (pointOfSale === null) return null;
  const { id, useAuthentication: selfService } = pointOfSale;
  const isLocked = person === null;
  const keepsOrder = !selfService && work !== 'none';
  return (
    <>
      {isLocked ? <LockedView /> : null}
      {!isLocked || keepsOrder ? (
        <Coverable covered={isLocked}>
          <ActiveTill
            Workspace={Workspace}
            key={selfService ? `self-service:${id}:${visitId}` : `staffed:${id}`}
            leave={leave}
            person={person}
            pointOfSale={pointOfSale}
          />
        </Coverable>
      ) : null}
    </>
  );
}
