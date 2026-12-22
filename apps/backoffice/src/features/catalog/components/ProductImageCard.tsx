import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@sudosos/ui';
import { CheckCircle2 } from 'lucide-react';
import { useId, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { productImageUrl } from '../../../lib/product-image.pure';
import {
  ALLOWED_PRODUCT_IMAGE_MIMES,
  catalogErrorMessage,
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
  footer?: ReactNode;
}

function productMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0]!.charAt(0).toUpperCase();
  return `${words[0]!.charAt(0)}${words[1]!.charAt(0)}`.toUpperCase();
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
  footer,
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
        <CardContent className="space-y-3.5 pb-5">
          <div className="mx-auto flex aspect-square w-full max-w-[13.5rem] items-center justify-center overflow-hidden rounded-xl bg-muted/35">
            {src ? (
              <img
                alt={t('catalog.products.image.alt', { name: productName })}
                className="size-full object-cover"
                src={src}
              />
            ) : (
              <div className="flex flex-col items-center gap-1.5 px-4 text-center">
                <span
                  aria-hidden="true"
                  className="select-none text-3xl font-semibold tracking-tight text-muted-foreground/80"
                >
                  {productMonogram(productName)}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t('catalog.products.image.empty')}
                </span>
              </div>
            )}
          </div>

          {errorText ? (
            <Alert className="p-3 text-xs" variant="destructive">
              {errorText}
            </Alert>
          ) : null}

          {statusText ? (
            <p
              className="inline-flex items-center gap-1.5 text-xs font-medium text-success"
              role="status"
            >
              <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
              {statusText}
            </p>
          ) : null}

          {canManageImage ? (
            <div className="space-y-2">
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
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  disabled={isUploading || isRemoving}
                  onClick={() => fileInputRef.current?.click()}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {isUploading
                    ? t('catalog.products.image.uploading')
                    : src
                      ? t('catalog.products.image.replace')
                      : t('catalog.products.image.upload')}
                </Button>
                {src ? (
                  <Button
                    className="text-destructive hover:bg-destructive-bg hover:text-destructive"
                    disabled={isUploading || isRemoving}
                    onClick={() => setConfirmRemoveOpen(true)}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    {isRemoving
                      ? t('catalog.products.image.removing')
                      : t('catalog.products.image.remove')}
                  </Button>
                ) : null}
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {t('catalog.products.image.requirements')}
              </p>
            </div>
          ) : null}

          {footer}
        </CardContent>
      </Card>

      <Dialog onOpenChange={setConfirmRemoveOpen} open={confirmRemoveOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('catalog.products.image.removeConfirmTitle')}</DialogTitle>
            <DialogDescription>
              {t('catalog.products.image.removeConfirmBody', { name: productName })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col-reverse gap-2 border-t border-border/70 pt-4 sm:flex-row sm:justify-end">
            <Button
              disabled={isRemoving}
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
