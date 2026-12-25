import {
  activeOrgans,
  mayUnpairTill,
  readSavedCardReader,
  saveCardReader,
  useCardReaders,
  useOwnTills,
  useSwitchTill,
  useTill,
  useTillPerson,
  type PointOfSaleWithContainersResponse,
  type TillPerson,
} from '@sudosos/api';
import { useCallback, useRef, useState } from 'react';
import { SettingsDialog, SettingsSignInDialog } from '../components/SettingsDialog';
import { useUnlock } from '../hooks/useUnlock';
import { useUnlockKeys } from '../hooks/useUnlockKeys';

function SettingsBody({
  pointOfSale,
  person,
  onOpenChange,
  onLeave,
  onUnpair,
}: {
  pointOfSale: PointOfSaleWithContainersResponse;
  person: TillPerson;
  onOpenChange: (open: boolean) => void;
  onLeave: () => void;
  onUnpair: () => void;
}) {
  const { homeTill, returnToHomeTill } = useTill();
  const inOrgan = activeOrgans(person.organs).length > 0;
  const { tills, isError, refetch } = useOwnTills(person);
  const { readers } = useCardReaders(!pointOfSale.useAuthentication);
  const [selectedReaderId, setSelectedReaderId] = useState<string | null>(() =>
    readSavedCardReader(),
  );
  const switchTill = useSwitchTill(person);
  const [switchingId, setSwitchingId] = useState<number | null>(null);
  const [switchFailed, setSwitchFailed] = useState(false);
  const [returningHome, setReturningHome] = useState(false);
  const [returnHomeFailed, setReturnHomeFailed] = useState(false);
  const [confirmingUnpair, setConfirmingUnpair] = useState(false);
  const pendingRef = useRef(false);

  const canUnpair = mayUnpairTill(person, pointOfSale.owner.id);

  const handleSelectReader = useCallback((readerId: string) => {
    saveCardReader(readerId);
    setSelectedReaderId(readerId);
  }, []);

  const handleSwitch = useCallback(
    (posId: number) => {
      if (pendingRef.current) return;
      pendingRef.current = true;
      setSwitchingId(posId);
      setSwitchFailed(false);
      void switchTill
        .mutateAsync(posId)
        .then(() => {
          onLeave();
          onOpenChange(false);
        })
        .catch(() => {
          setSwitchFailed(true);
        })
        .finally(() => {
          pendingRef.current = false;
          setSwitchingId(null);
        });
    },
    [switchTill, onLeave, onOpenChange],
  );

  const handleReturnToHomeTill = useCallback(() => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setReturningHome(true);
    setReturnHomeFailed(false);
    void returnToHomeTill()
      .then((ok) => {
        if (ok) {
          onOpenChange(false);
        } else {
          setReturnHomeFailed(true);
        }
      })
      .catch(() => {
        setReturnHomeFailed(true);
      })
      .finally(() => {
        pendingRef.current = false;
        setReturningHome(false);
      });
  }, [returnToHomeTill, onOpenChange]);

  const handleConfirmUnpair = useCallback(() => {
    onOpenChange(false);
    onUnpair();
  }, [onOpenChange, onUnpair]);

  return (
    <SettingsDialog
      canUnpair={canUnpair}
      cardReaders={pointOfSale.useAuthentication ? undefined : readers}
      confirmingUnpair={confirmingUnpair}
      currentTillId={pointOfSale.id}
      homeTill={homeTill}
      inOrgan={inOrgan}
      isError={isError}
      onCancelUnpair={() => setConfirmingUnpair(false)}
      onConfirmUnpair={handleConfirmUnpair}
      onOpenChange={onOpenChange}
      onRequestUnpair={() => setConfirmingUnpair(true)}
      onRetry={refetch}
      onReturnToHomeTill={handleReturnToHomeTill}
      onSelectReader={handleSelectReader}
      onSwitch={handleSwitch}
      open
      returnHomeFailed={returnHomeFailed}
      returningHome={returningHome}
      selectedReaderId={selectedReaderId}
      switchFailed={switchFailed}
      switchingId={switchingId}
      tills={tills}
    />
  );
}

function StaffedSignIn({
  posId,
  onEnter,
  onOpenChange,
}: {
  posId: number;
  onEnter: (person: TillPerson) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const unlock = useUnlock({ posId, purpose: 'settings', onEnter });
  useUnlockKeys(unlock);
  return <SettingsSignInDialog onOpenChange={onOpenChange} open unlock={unlock} />;
}

function StaffedSettings({
  pointOfSale,
  onOpenChange,
  onUnpair,
}: {
  pointOfSale: PointOfSaleWithContainersResponse;
  onOpenChange: (open: boolean) => void;
  onUnpair: () => void;
}) {
  const settings = useTillPerson({
    lifetime: 'idle',
    onIdle: () => onOpenChange(false),
  });
  const close = useCallback(
    (next: boolean) => {
      if (!next) settings.leave();
      onOpenChange(next);
    },
    [settings, onOpenChange],
  );

  if (settings.person === null) {
    return (
      <StaffedSignIn
        key={pointOfSale.id}
        onEnter={settings.enter}
        onOpenChange={close}
        posId={pointOfSale.id}
      />
    );
  }

  return (
    <SettingsBody
      onLeave={settings.leave}
      onOpenChange={close}
      onUnpair={onUnpair}
      person={settings.person}
      pointOfSale={pointOfSale}
    />
  );
}

export function TillSettings({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { posSession, pointOfSale, person, leave, unpair } = useTill();
  if (!open || posSession.state !== 'paired' || pointOfSale === null || person === null) {
    return null;
  }

  if (!pointOfSale.useAuthentication) {
    return (
      <StaffedSettings
        key={pointOfSale.id}
        onOpenChange={onOpenChange}
        onUnpair={unpair}
        pointOfSale={pointOfSale}
      />
    );
  }

  return (
    <SettingsBody
      key={`${pointOfSale.id}:${person.user.id}`}
      onLeave={leave}
      onOpenChange={onOpenChange}
      onUnpair={unpair}
      person={person}
      pointOfSale={pointOfSale}
    />
  );
}
