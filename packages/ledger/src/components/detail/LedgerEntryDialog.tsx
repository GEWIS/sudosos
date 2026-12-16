import { Dialog, DialogContent, DialogTitle, type DialogContentProps } from '@sudosos/ui';
import type { LedgerKey } from '../../describe.pure';
import { useLedgerTranslation } from '../../i18n';
import { LedgerEntryDetail, type LedgerEntryDetailProps } from './LedgerEntryDetail';

export interface LedgerEntryDialogProps extends Omit<LedgerEntryDetailProps, 'entryKey' | 'titleAs'> {
  entryKey?: LedgerKey;
  onClose: () => void;
  onOpenAutoFocus?: DialogContentProps['onOpenAutoFocus'];
  onCloseAutoFocus?: DialogContentProps['onCloseAutoFocus'];
}

export function LedgerEntryDialog({
  entryKey,
  onClose,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...detail
}: LedgerEntryDialogProps) {
  const t = useLedgerTranslation();
  return (
    <Dialog open={entryKey !== undefined} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        layout="sheet"
        aria-describedby={undefined}
        closeLabel={t('detail.close')}
        onOpenAutoFocus={onOpenAutoFocus}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        {entryKey ? (
          <LedgerEntryDetail {...detail} entryKey={entryKey} titleAs={DialogTitle} />
        ) : (
          <DialogTitle className="sr-only">{t('title')}</DialogTitle>
        )}
      </DialogContent>
    </Dialog>
  );
}
