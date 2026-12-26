import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@sudosos/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

function PdfFrame({ blob, title }: { blob: Blob; title: string }) {
  const attach = useCallback(
    (frame: HTMLIFrameElement | null) => {
      if (!frame) return undefined;
      const url = URL.createObjectURL(blob);
      frame.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [blob],
  );
  return <iframe className="h-[70vh] w-full rounded-md border border-border" ref={attach} title={title} />;
}

export function PdfPreviewDialog({ blob, onClose }: { blob: Blob | null; onClose: () => void }) {
  const { t } = useTranslation(undefined, { keyPrefix: 'invoices.create.preview' });
  return (
    <Dialog onOpenChange={(open) => (open ? undefined : onClose())} open={blob !== null}>
      <DialogContent
        bodyClassName="max-sm:p-4"
        className="max-w-4xl max-sm:w-[calc(100%-2rem)]"
        closeLabel={t('close')}
      >
        <DialogHeader>
          <DialogTitle>{t('title')}</DialogTitle>
          <DialogDescription>{t('description')}</DialogDescription>
        </DialogHeader>
        {blob ? <PdfFrame blob={blob} title={t('frame')} /> : null}
      </DialogContent>
    </Dialog>
  );
}
