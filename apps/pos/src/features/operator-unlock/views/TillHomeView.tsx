import { useTill, type PointOfSaleResponse, type TillPerson } from '@sudosos/api';
import { useState } from 'react';
import { OpenTillScreen } from '../components/OpenTillScreen';
import { SignedInScreen } from '../components/SignedInScreen';
import { LockedView } from './LockedView';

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
  const [, setDialog] = useState<ActiveDialog>(null);

  if (!pointOfSale.useAuthentication) {
    return (
      <OpenTillScreen
        onOpenSettings={() => setDialog('settings')}
        tillName={pointOfSale.name}
      />
    );
  }

  return (
    <SignedInScreen
      name={fullName(person.user)}
      onLinkCard={() => setDialog('link-card')}
      onOpenSettings={() => setDialog('settings')}
      onSignOut={leave}
    />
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
