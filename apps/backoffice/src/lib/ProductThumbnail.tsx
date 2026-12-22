import { cn } from '@sudosos/ui';
import { productImageUrl } from './product-image.pure';

export interface ProductThumbnailProps {
  name: string;
  image?: string | null;
  alt: string;
  className?: string;
}

function productInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed.charAt(0).toUpperCase() : '?';
}

export function ProductThumbnail({
  name,
  image,
  alt,
  className = 'size-8 shrink-0 rounded-md',
}: ProductThumbnailProps) {
  const src = productImageUrl(image);
  if (src) {
    return <img alt={alt} className={cn('object-cover', className)} src={src} />;
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex items-center justify-center bg-muted/60 text-xs font-medium text-muted-foreground',
        className,
      )}
    >
      {productInitial(name)}
    </span>
  );
}
