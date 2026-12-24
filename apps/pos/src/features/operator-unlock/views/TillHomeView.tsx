import { useTill, type PointOfSaleResponse, type TillPerson } from '@sudosos/api';
import { useState } from 'react';
import { TillLinkCard } from '../components/LinkCardDialog';
import { OpenTillScreen } from '../components/OpenTillScreen';
import { SignedInScreen } from '../components/SignedInScreen';
import { LockedView } from './LockedView';
import { TillSettings } from './TillSettings';

type ActiveDialog = 'settings' | 'link-card' | null;

function fullName(user: TillPerson['user']): string {
  return [user.firstName, user.lastName].filter(Boolean).join(' ');
}

function ActiveTill({
  pointOfSale,
  person,
  leave,
}: {
  pointOfSale: Pick<PointOfSaleResponse, 'id' | 'name' | 'useAuthentication'>;
  person: TillPerson;
  leave: () => void;
}) {
  const [dialog, setDialog] = useState<ActiveDialog>(null);
  const closeDialog = (open: boolean) => {
    if (!open) setDialog(null);
  };

  if (!pointOfSale.useAuthentication) {
    return (
      <>
        <OpenTillScreen
          onOpenSettings={() => setDialog('settings')}
          tillName={pointOfSale.name}
        />
        <TillSettings onOpenChange={closeDialog} open={dialog === 'settings'} />
      </>
    );
  }

  return (
    <>
      <SignedInScreen
        name={fullName(person.user)}
        onLinkCard={() => setDialog('link-card')}
        onOpenSettings={() => setDialog('settings')}
        onSignOut={leave}
      />
      <TillSettings onOpenChange={closeDialog} open={dialog === 'settings'} />
      <TillLinkCard
        onOpenChange={closeDialog}
        open={dialog === 'link-card'}
        person={person}
      />
    </>
  );
}

export function TillHomeView() {
  const { posSession, person, leave } = useTill();
  if (posSession.state !== 'paired') return null;
  if (person === null) return <LockedView />;
  return (
    <ActiveTill
      key={`${posSession.pointOfSale.id}:${person.user.id}`}
      leave={leave}
      person={person}
      pointOfSale={posSession.pointOfSale}
    />
  );
}
