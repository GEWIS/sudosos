import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, FormField, Input } from '@sudosos/ui';
import {
  validateBannerImageCandidate,
  type BannerImageValidationResult,
} from '../hooks/banners.pure';

export interface BannerImageFieldProps {
  id: string;
  label: string;
  description: string;
  existingUrl?: string | null;
  error?: string | null;
  enlargeLabel?: string;
  onEnlarge?: (url: string) => void;
  onFileChange: (file: File | null) => void;
}

type DecodedImageValidation =
  | BannerImageValidationResult
  | { valid: false; code: 'imageDecodeFailed' };

async function validateImageFile(file: File): Promise<DecodedImageValidation> {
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
    return { valid: false, code: 'imageDecodeFailed' };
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
  enlargeLabel,
  onEnlarge,
  onFileChange,
}: BannerImageFieldProps) {
  const { t } = useTranslation();
  const [localError, setLocalError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);

  const handleFile = async (file: File | undefined) => {
    setLocalError(null);
    setPreview(null);
    onFileChange(null);
    if (!file) return;
    const validation = await validateImageFile(file);
    if (!validation.valid) {
      setLocalError(
        validation.code === 'imageDecodeFailed'
          ? t('operations.banners.validation.imageDecodeFailed')
          : t(`operations.banners.validation.${validation.code}`, validation.params),
      );
      return;
    }
    setPreview(await readPreview(file));
    onFileChange(file);
  };

  const shownError = localError ?? error ?? null;
  const shownImage = preview ?? existingUrl ?? null;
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
      {shownImage ? (
        onEnlarge ? (
          <button
            aria-label={enlargeLabel}
            className="cursor-zoom-in self-start rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            onClick={() => onEnlarge(shownImage)}
            type="button"
          >
            <img
              alt=""
              className="h-20 w-40 rounded border border-border object-cover"
              src={shownImage}
            />
          </button>
        ) : (
          <img
            alt=""
            className="h-20 w-40 rounded border border-border object-cover"
            src={shownImage}
          />
        )
      ) : null}
    </div>
  );
}
