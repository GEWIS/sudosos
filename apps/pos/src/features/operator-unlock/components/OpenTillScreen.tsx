import { Button } from '@sudosos/ui';
import { Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { TillFrame } from '../../../layouts/TillFrame';
import { useTillKeys } from '../hooks/useTillKeys';

export interface OpenTillScreenProps {
  tillName: string;
  onOpenSettings: () => void;
}

const noCard = () => undefined;

export function OpenTillScreen({ tillName, onOpenSettings }: OpenTillScreenProps) {
  const { t } = useTranslation();
  useTillKeys({ onCard: noCard });

  return (
    <TillFrame>
      <div className="flex max-w-2xl flex-col items-center gap-3 text-center">
        <h1 className="text-4xl font-bold tracking-tight wrap-anywhere">{tillName}</h1>
        <p className="text-xl text-muted-foreground">{t('operator-unlock.signedIn.open')}</p>
      </div>
      <Button
        aria-label={t('operator-unlock.signedIn.settings')}
        className="absolute bottom-[3px] left-0 size-12 touch-manipulation p-0"
        onClick={onOpenSettings}
        variant="ghost"
      >
        <Settings aria-hidden="true" className="size-6" />
      </Button>
    </TillFrame>
  );
}
