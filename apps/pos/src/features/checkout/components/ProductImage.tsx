import { productImageUrl } from '@sudosos/api';
import { cn } from '@sudosos/ui';

export function ProductImage({
  name,
  image,
  className,
}: {
  name: string;
  image: string | null;
  className: string;
}) {
  const src = productImageUrl(image);
  if (src) return <img alt="" className={cn('object-contain', className)} draggable={false} src={src} />;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'grid place-items-center rounded-md bg-muted font-bold text-muted-foreground',
        className,
      )}
    >
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}
