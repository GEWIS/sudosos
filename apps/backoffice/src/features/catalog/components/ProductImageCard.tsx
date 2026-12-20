import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { ImageOff, Trash2, Upload } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ALLOWED_PRODUCT_IMAGE_MIMES,
  catalogErrorMessage,
  productImageUrl,
  validateProductImageDimensions,
  validateProductImageFile,
} from '../hooks/catalog.pure';

export interface ProductImageCardProps {
  productName: string;
  imageFilename: string | null | undefined;
  canManageImage: boolean;
  isUploading: boolean;
  isRemoving: boolean;
  onUpload: (file: File) => Promise<void>;
  onRemove: () => Promise<void>;
}

function readImageDimensions(file: File): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth;
      const height = img.naturalHeight;
      URL.revokeObjectURL(objectUrl);
      resolve({ width, height });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}

export function ProductImageCard({
  productName,
  imageFilename,
  canManageImage,
  isUploading,
  isRemoving,
  onUpload,
  onRemove,
}: ProductImageCardProps) {
  const { t } = useTranslation();
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);

  const src = productImageUrl(imageFilename);

  async function handleFileSelected(file: File | undefined) {
    if (!file) return;
    setErrorText(null);
    setStatusText(null);

    const fileError = validateProductImageFile(file);
    if (fileError) {
      setErrorText(t(`catalog.products.image.errors.${fileError}`));
      return;
    }

    const dimensions = await readImageDimensions(file);
    if (!dimensions) {
      setErrorText(t('catalog.products.image.errors.unreadable'));
      return;
    }
    const dimensionError = validateProductImageDimensions(dimensions.width, dimensions.height);
    if (dimensionError) {
      setErrorText(t(`catalog.products.image.errors.${dimensionError}`));
      return;
    }

    try {
      await onUpload(file);
      setStatusText(t('catalog.products.image.uploaded'));
    } catch (error) {
      setErrorText(catalogErrorMessage(error, t('catalog.products.image.errors.uploadFailed')));
    }
  }

  async function handleConfirmRemove() {
    setErrorText(null);
    setStatusText(null);
    try {
      await onRemove();
      setConfirmRemoveOpen(false);
      setStatusText(t('catalog.products.image.removed'));
    } catch (error) {
      setErrorText(catalogErrorMessage(error, t('catalog.products.image.errors.removeFailed')));
      setConfirmRemoveOpen(false);
    }
  }

  return (
    <>
      <Card>
        <CardHeader className="pb-3">
          <CardTitle>{t('catalog.products.image.cardTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/30">
            {src ? (
              <img
                alt={t('catalog.products.image.alt', { name: productName })}
                className="size-full object-cover"
                src={src}
              />
            ) : (
              <div className="flex flex-col items-center gap-2 text-muted-foreground">
                <ImageOff aria-hidden="true" className="size-8" />
                <span className="text-sm">{t('catalog.products.image.empty')}</span>
              </div>
            )}
          </div>

          {errorText ? <Alert variant="destructive">{errorText}</Alert> : null}
          {statusText ? (
            <Alert role="status" variant="success">
              {statusText}
            </Alert>
          ) : null}

          {canManageImage ? (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                {t('catalog.products.image.requirements')}
              </p>
              <input
                accept={ALLOWED_PRODUCT_IMAGE_MIMES.join(',')}
                aria-hidden="true"
                className="hidden"
                id={inputId}
                onChange={(event) => {
                  const selected = event.target.files?.[0];
                  event.target.value = '';
                  void handleFileSelected(selected);
                }}
                ref={fileInputRef}
                tabIndex={-1}
                type="file"
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={isUploading || isRemoving}
                  onClick={() => fileInputRef.current?.click()}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  <Upload aria-hidden="true" className="size-4" />
                  {isUploading
                    ? t('catalog.products.image.uploading')
                    : src
                      ? t('catalog.products.image.replace')
                      : t('catalog.products.image.upload')}
                </Button>
                {src ? (
                  <Button
                    disabled={isUploading || isRemoving}
                    onClick={() => setConfirmRemoveOpen(true)}
                    size="sm"
                    type="button"
                    variant="destructive"
                  >
                    <Trash2 aria-hidden="true" className="size-4" />
                    {isRemoving
                      ? t('catalog.products.image.removing')
                      : t('catalog.products.image.remove')}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Dialog onOpenChange={setConfirmRemoveOpen} open={confirmRemoveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('catalog.products.image.removeConfirmTitle')}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t('catalog.products.image.removeConfirmBody', { name: productName })}
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              onClick={() => setConfirmRemoveOpen(false)}
              type="button"
              variant="outline"
            >
              {t('catalog.actions.cancel')}
            </Button>
            <Button
              disabled={isRemoving}
              onClick={() => void handleConfirmRemove()}
              type="button"
              variant="destructive"
            >
              {isRemoving
                ? t('catalog.products.image.removing')
                : t('catalog.products.image.removeConfirmAction')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
