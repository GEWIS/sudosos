import type { TillParting } from '@sudosos/api';
import { Button, Dialog, DialogContent, DialogTitle } from '@sudosos/ui';
import { CircleAlert, UserRoundX } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Refusal } from '../hooks/useUnlock';

function LockedDialog({
  icon,
  message,
  closeLabel,
  onClose,
}: {
  icon: ReactNode;
  message: string;
  closeLabel: string;
  onClose: () => void;
}) {
  return (
    <Dialog onOpenChange={onClose} open>
      <DialogContent
        closeLabel={closeLabel}
        aria-describedby={undefined}
        bodyClassName="justify-items-center gap-6 p-8 text-center"
        className="top-auto bottom-[max(1rem,calc(100dvh-784px))] max-w-xl translate-y-0 rounded-xl"
        closeClassName="hidden"
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        {icon}
        <DialogTitle className="text-2xl leading-9 text-balance">{message}</DialogTitle>
        <Button className="h-16 min-w-48 text-xl" onClick={onClose} size="lg">
          {closeLabel}
        </Button>
      </DialogContent>
    </Dialog>
  );
}

export function RefusalNotice({ refusal, onClose }: { refusal: Refusal; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <LockedDialog
      closeLabel={t('operator-unlock.refusal.close')}
      icon={<UserRoundX aria-hidden="true" className="size-16 text-destructive" />}
      message={t(`operator-unlock.refusal.${refusal}`)}
      onClose={onClose}
    />
  );
}

export function PartingNotice({ parting, onClose }: { parting: TillParting; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <LockedDialog
      closeLabel={t('operator-unlock.parting.close')}
      icon={<CircleAlert aria-hidden="true" className="size-16 text-destructive" />}
      message={t(`operator-unlock.parting.${parting}`)}
      onClose={onClose}
    />
  );
}
