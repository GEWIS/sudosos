import { fetchTransactionPdf, fetchTransferPdf } from '@sudosos/api';
import { useState } from 'react';

export type PdfEntityKind = 'transaction' | 'transfer';

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function usePdfDownload(kind: PdfEntityKind) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function download(id: number): Promise<void> {
    setPending(true);
    setFailed(false);
    try {
      const blob = kind === 'transaction' ? await fetchTransactionPdf(id) : await fetchTransferPdf(id);
      saveBlob(blob, `${kind}-${id}.pdf`);
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }

  return { download, pending, failed };
}
