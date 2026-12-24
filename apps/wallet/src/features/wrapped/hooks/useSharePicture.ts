import { useState } from 'react';

function isCancelled(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function download(file: File) {
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = file.name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export async function sharePicture(file: File): Promise<void> {
  const shared: ShareData = { files: [file] };
  if (typeof navigator.canShare !== 'function' || !navigator.canShare(shared)) {
    download(file);
    return;
  }
  try {
    await navigator.share(shared);
  } catch (error) {
    if (!isCancelled(error)) download(file);
  }
}

export function useSharePicture() {
  const [picture, setPicture] = useState<File | null>(null);
  return {
    ready: picture !== null,
    onPicture: setPicture,
    onShare: () => {
      if (picture) void sharePicture(picture);
    },
  };
}
