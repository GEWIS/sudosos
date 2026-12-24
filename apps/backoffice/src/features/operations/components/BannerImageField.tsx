import { useState, type ComponentProps, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Upload } from 'lucide-react';
import { Alert, cn, FormField } from '@sudosos/ui';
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

interface ImageDropzoneProps extends Omit<ComponentProps<'input'>, 'type' | 'onChange'> {
  action: string;
  preview: ReactNode;
  onFile: (file: File) => void;
}

function ImageDropzone({ action, preview, onFile, id, ...input }: ImageDropzoneProps) {
  const [dragging, setDragging] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      {preview}
      <label
        className={cn(
          'relative flex cursor-pointer flex-col items-center gap-1.5 rounded-lg border border-dashed border-muted-foreground/60 bg-card px-4 py-5 text-sm font-medium text-foreground transition-colors hover:border-foreground hover:bg-muted/45 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring motion-reduce:transition-none',
          dragging && 'border-solid border-foreground bg-muted',
        )}
        data-testid="banner-image-dropzone"
        htmlFor={id}
        onDragLeave={() => setDragging(false)}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = event.dataTransfer.files[0];
          if (file) onFile(file);
        }}
      >
        <input
          {...input}
          className="sr-only"
          id={id}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) onFile(file);
          }}
          type="file"
        />
        <Upload aria-hidden="true" className="pointer-events-none size-5 text-muted-foreground" />
        <span className="pointer-events-none">{action}</span>
      </label>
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
        <ImageDropzone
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
