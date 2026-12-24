import { Button } from '@sudosos/ui';
import { LogOut, Nfc, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TillFrame } from '../../../layouts/TillFrame';
import { useTillKeys } from '../hooks/useTillKeys';

export interface SignedInScreenProps {
  name: string;
  onSignOut: () => void;
  onOpenSettings: () => void;
  onLinkCard: () => void;
}

const noCard = () => undefined;

export function SignedInScreen({
  name,
  onSignOut,
  onOpenSettings,
  onLinkCard,
}: SignedInScreenProps) {
  const { t } = useTranslation();
  useTillKeys({ onCard: noCard });

  return (
    <TillFrame>
      <div className="flex max-w-2xl flex-col items-center gap-3 text-center">
        <h1 className="text-4xl font-bold tracking-tight wrap-anywhere">{name}</h1>
      </div>
      <Button
        aria-label={t('operator-unlock.signedIn.signOut')}
        className="absolute right-[27px] bottom-[96px] size-16 touch-manipulation p-0"
        onClick={onSignOut}
        variant="secondary"
      >
        <LogOut aria-hidden="true" className="size-7" />
      </Button>
      <Button
        aria-label={t('operator-unlock.signedIn.settings')}
        className="absolute bottom-[3px] left-0 size-12 touch-manipulation p-0"
        onClick={onOpenSettings}
        variant="ghost"
      >
        <Settings aria-hidden="true" className="size-6" />
      </Button>
      <Button
        aria-label={t('operator-unlock.signedIn.linkCard')}
        className="absolute bottom-[3px] left-[88px] size-12 touch-manipulation p-0"
        onClick={onLinkCard}
        variant="ghost"
      >
        <Nfc aria-hidden="true" className="size-6" />
      </Button>
    </TillFrame>
  );
}
