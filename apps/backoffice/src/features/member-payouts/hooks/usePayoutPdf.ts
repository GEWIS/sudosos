import { useDownloadPayoutRequestPdf } from '@sudosos/api';
import { useRef, useState } from 'react';
import { payoutErrorKey, type PayoutErrorKey } from './member-payouts.pure';

export interface PayoutPdfControl {
  download: (id: number) => Promise<void>;
  pending: boolean;
  error: PayoutErrorKey | null;
}

function saveFile(blob: Blob, filename: string): string {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  return url;
}

export function usePayoutPdf(): PayoutPdfControl {
  const mutation = useDownloadPayoutRequestPdf();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<PayoutErrorKey | null>(null);
  const lastUrlRef = useRef<string | null>(null);
  const busyRef = useRef(false);

  async function download(id: number) {
    if (busyRef.current) return;
    busyRef.current = true;
    setPending(true);
    setError(null);
    try {
      const blob = await mutation.mutateAsync({ id });
      if (lastUrlRef.current) URL.revokeObjectURL(lastUrlRef.current);
      lastUrlRef.current = saveFile(blob, `payout-request-${id}.pdf`);
    } catch (caught) {
      setError(payoutErrorKey(caught));
    } finally {
      busyRef.current = false;
      setPending(false);
    }
  }

  return {
    download,
    pending,
    error,
  };
}
