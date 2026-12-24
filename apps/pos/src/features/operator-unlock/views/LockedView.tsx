import { useTill, type PointOfSaleResponse, type TillParting, type TillPerson } from '@sudosos/api';
import { LockedBannerStrip } from '../components/BannerStrip';
import { LockedScreen } from '../components/LockedScreen';
import { useUnlock } from '../hooks/useUnlock';
import { useUnlockKeys } from '../hooks/useUnlockKeys';

function LockedTill({
  pointOfSale: { id, name, useAuthentication: selfService },
  enter,
  parting,
  clearParting,
}: {
  pointOfSale: Pick<PointOfSaleResponse, 'id' | 'name' | 'useAuthentication'>;
  enter: (person: TillPerson) => void;
  parting: TillParting | null;
  clearParting: () => void;
}) {
  const unlock = useUnlock({
    posId: id,
    purpose: selfService ? 'buy' : 'open',
    onEnter: enter,
  });
  useUnlockKeys(unlock);
  return (
    <LockedScreen
      banner={<LockedBannerStrip />}
      onCloseParting={clearParting}
      parting={parting}
      selfService={selfService}
      tillName={name}
      unlock={unlock}
    />
  );
}

export function LockedView() {
  const { posSession, pointOfSale, enter, parting, clearParting } = useTill();
  if (posSession.state !== 'paired' || pointOfSale === null) return null;
  const { id, useAuthentication } = pointOfSale;
  return (
    <LockedTill
      clearParting={clearParting}
      enter={enter}
      key={`${id}:${useAuthentication}`}
      parting={parting}
      pointOfSale={pointOfSale}
    />
  );
}
