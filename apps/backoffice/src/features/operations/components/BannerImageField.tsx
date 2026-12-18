import { useState } from 'react';
import { Alert, FormField, Input } from '@sudosos/ui';
import { validateBannerImageCandidate } from '../banners.pure';

export interface BannerImageFieldProps {
  id: string;
  label: string;
  description: string;
  existingUrl?: string | null;
  error?: string | null;
  onFileChange: (file: File | null) => void;
}

async function validateImageFile(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return validateBannerImageCandidate({
      type: file.type,
      width: image.naturalWidth,
      height: image.naturalHeight,
    });
  } catch {
    return { valid: false as const, reason: 'File is not a valid or supported image.' };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function readPreview(file: File): Promise<string | null> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

export function BannerImageField({
  id,
  label,
  description,
  existingUrl,
  error,
  onFileChange,
}: BannerImageFieldProps) {
  const [localError, setLocalError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const handleFile = async (file: File | undefined) => {
    setLocalError(null);
    setPreview(null);
    onFileChange(null);
    if (!file) return;
    const validation = await validateImageFile(file);
    if (!validation.valid) {
      setLocalError(validation.reason);
      return;
    }
    setPreview(await readPreview(file));
    onFileChange(file);
  };

  const shownError = localError ?? error ?? null;
  return (
    <div className="flex flex-col gap-3">
      {shownError ? <Alert variant="destructive">{shownError}</Alert> : null}
      <FormField description={description} error={undefined} id={id} label={label}>
        <Input
          accept="image/png,image/jpeg,image/webp,image/gif"
          id={id}
          onChange={(event) => void handleFile(event.target.files?.[0])}
          type="file"
        />
      </FormField>
      {preview || existingUrl ? (
        <img
          alt=""
          className="h-20 w-40 rounded border border-border object-cover"
          src={preview ?? existingUrl ?? undefined}
        />
      ) : null}
    </div>
  );
}
