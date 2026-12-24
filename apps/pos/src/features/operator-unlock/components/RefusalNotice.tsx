import { Button, Dialog, DialogContent, DialogTitle } from '@sudosos/ui';
import { UserRoundX } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Refusal } from '../hooks/useUnlock';

export function RefusalNotice({ refusal, onClose }: { refusal: Refusal; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Dialog onOpenChange={onClose} open>
      <DialogContent
        aria-describedby={undefined}
        className="top-auto bottom-[max(1rem,calc(100dvh-784px))] max-w-xl translate-y-0 justify-items-center gap-6 rounded-xl p-8 text-center"
        closeClassName="hidden"
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <UserRoundX aria-hidden="true" className="size-16 text-destructive" />
        <DialogTitle className="text-2xl leading-9 text-balance">
          {t(`operator-unlock.refusal.${refusal}`)}
        </DialogTitle>
        <Button className="h-16 min-w-48 text-xl" onClick={onClose} size="lg">
          {t('operator-unlock.refusal.close')}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
