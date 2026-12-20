import { useExportUserData } from '@sudosos/api';
import { useRef, useState } from 'react';
import { exportFilename, serializeExport } from './data-export.pure';

export interface DataExportControl {
  pending: boolean;
  failed: boolean;
  downloaded: boolean;
  onDownload: () => void;
}

function triggerJsonDownload(filename: string, contents: string, previousUrl: string | null): string {
  const blob = new Blob([contents], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  if (previousUrl) URL.revokeObjectURL(previousUrl);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  return url;
}

export function useDataExport(id: number): DataExportControl {
  const mutation = useExportUserData(id);
  const [status, setStatus] = useState<'idle' | 'pending' | 'downloaded' | 'failed'>('idle');
  const lastUrlRef = useRef<string | null>(null);
  const pendingRef = useRef(false);

  const onDownload = () => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setStatus('pending');
    void mutation
      .mutateAsync()
      .then((payload) => {
        lastUrlRef.current = triggerJsonDownload(
          exportFilename(payload.exportedAt),
          serializeExport(payload),
          lastUrlRef.current,
        );
        setStatus('downloaded');
      })
      .catch(() => {
        setStatus('failed');
      })
      .finally(() => {
        pendingRef.current = false;
      });
  };

  return {
    pending: status === 'pending',
    failed: status === 'failed',
    downloaded: status === 'downloaded',
    onDownload,
  };
}
