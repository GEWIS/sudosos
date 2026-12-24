import { useDownloadDebtPdf, type DebtPdf } from '@sudosos/api';
import { useRef, useState } from 'react';
import { debtErrorKey, type DebtErrorKey } from './debt.pure';

export interface DebtPdfControl {
  download: (pdf: DebtPdf, filename: string) => Promise<void>;
  pending: boolean;
  error: DebtErrorKey | null;
}

export function useDebtPdf(): DebtPdfControl {
  const mutation = useDownloadDebtPdf();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<DebtErrorKey | null>(null);
  const lastUrl = useRef<string | null>(null);
  const busy = useRef(false);

  async function download(pdf: DebtPdf, filename: string) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      const blob = await mutation.mutateAsync(pdf);
      if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
      lastUrl.current = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = lastUrl.current;
      anchor.download = filename;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
    } catch (caught) {
      setError(debtErrorKey(caught));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return { download, pending, error };
}
