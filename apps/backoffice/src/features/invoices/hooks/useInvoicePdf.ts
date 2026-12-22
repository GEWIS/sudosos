import { useDownloadInvoicePdf } from '@sudosos/api';
import { useRef, useState } from 'react';
import { pdfErrorKey, type InvoicePdfErrorKey } from './detail.pure';

type PdfAction = 'download' | 'regenerate';

export interface InvoicePdfControl {
  download: (id: number) => Promise<void>;
  regenerate: (id: number) => Promise<void>;
  pending: PdfAction | null;
  error: InvoicePdfErrorKey | null;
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

export function useInvoicePdf(): InvoicePdfControl {
  const mutation = useDownloadInvoicePdf();
  const [pending, setPending] = useState<PdfAction | null>(null);
  const [error, setError] = useState<InvoicePdfErrorKey | null>(null);
  const lastUrlRef = useRef<string | null>(null);
  const busyRef = useRef(false);

  async function run(action: PdfAction, id: number) {
    if (busyRef.current) return;
    busyRef.current = true;
    setPending(action);
    setError(null);
    try {
      const blob = await mutation.mutateAsync({ id, force: action === 'regenerate' });
      if (lastUrlRef.current) URL.revokeObjectURL(lastUrlRef.current);
      lastUrlRef.current = saveFile(blob, `invoice-${id}.pdf`);
    } catch (caught) {
      setError(pdfErrorKey(caught));
    } finally {
      busyRef.current = false;
      setPending(null);
    }
  }

  return {
    download: (id) => run('download', id),
    regenerate: (id) => run('regenerate', id),
    pending,
    error,
  };
}
