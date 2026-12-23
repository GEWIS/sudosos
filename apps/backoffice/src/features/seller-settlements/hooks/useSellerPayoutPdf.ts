import {
  useDownloadCurrentSellerPayoutPdf,
  useDownloadSellerPayoutPdfVersion,
  type DownloadedSellerPayoutPdf,
} from '@sudosos/api';
import { useRef, useState } from 'react';
import { sellerPayoutErrorKey, type SellerPayoutErrorKey } from './seller-settlements.pure';

export interface SellerPayoutPdfController {
  pending: boolean;
  pendingVersionId: number | null;
  error: SellerPayoutErrorKey | null;
  downloadCurrent: (id: number) => Promise<void>;
  downloadVersion: (id: number, pdfId: number) => Promise<void>;
}

function triggerBrowserDownload(
  downloaded: DownloadedSellerPayoutPdf,
  previousUrl: React.MutableRefObject<string | null>,
) {
  if (previousUrl.current) {
    URL.revokeObjectURL(previousUrl.current);
    previousUrl.current = null;
  }
  const url = URL.createObjectURL(downloaded.blob);
  previousUrl.current = url;
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = downloaded.filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function useSellerPayoutPdf(): SellerPayoutPdfController {
  const currentMutation = useDownloadCurrentSellerPayoutPdf();
  const versionMutation = useDownloadSellerPayoutPdfVersion();
  const [error, setError] = useState<SellerPayoutErrorKey | null>(null);
  const [pendingVersionId, setPendingVersionId] = useState<number | null>(null);
  const lastUrlRef = useRef<string | null>(null);

  async function downloadCurrent(id: number) {
    setError(null);
    try {
      const downloaded = await currentMutation.mutateAsync(id);
      triggerBrowserDownload(downloaded, lastUrlRef);
    } catch (caught) {
      setError(sellerPayoutErrorKey(caught));
    }
  }

  async function downloadVersion(id: number, pdfId: number) {
    setError(null);
    setPendingVersionId(pdfId);
    try {
      const downloaded = await versionMutation.mutateAsync({ id, pdfId });
      triggerBrowserDownload(downloaded, lastUrlRef);
    } catch (caught) {
      setError(sellerPayoutErrorKey(caught));
    } finally {
      setPendingVersionId(null);
    }
  }

  return {
    pending: currentMutation.isPending,
    pendingVersionId,
    error,
    downloadCurrent,
    downloadVersion,
  };
}
