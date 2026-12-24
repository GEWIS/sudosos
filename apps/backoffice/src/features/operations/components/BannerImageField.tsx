import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, FileDropzone, FormField, type FileDropzoneProps } from '@sudosos/ui';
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

function PreviewDropzone({ preview, ...dropzone }: FileDropzoneProps & { preview: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      {preview}
      <FileDropzone {...dropzone} />
    </div>
  );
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

  const handleFile = async (file: File) => {
    setLocalError(null);
    setPreview(null);
    onFileChange(null);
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
  const image = shownImage ? (
    <img
      alt=""
      className="aspect-[8/1] w-full rounded bg-muted/30 object-contain ring-1 ring-border"
      src={shownImage}
    />
  ) : null;

  return (
    <div className="flex flex-col gap-3">
      {shownError ? <Alert variant="destructive">{shownError}</Alert> : null}
      <FormField description={description} error={undefined} id={id} label={label}>
        <PreviewDropzone
          accept="image/png,image/jpeg,image/webp,image/gif"
          action={t(`operations.banners.form.${shownImage ? 'imageReplace' : 'imageUpload'}`)}
          onFile={(file) => void handleFile(file)}
          preview={
            shownImage && onEnlarge ? (
              <button
                aria-label={enlargeLabel}
                className="w-full cursor-zoom-in rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                onClick={() => onEnlarge(shownImage)}
                type="button"
              >
                {image}
              </button>
            ) : (
              image
            )
          }
        />
      </FormField>
    </div>
  );
}
