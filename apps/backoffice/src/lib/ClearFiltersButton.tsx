import { Button, cn, type ButtonProps } from '@sudosos/ui';

export type ClearFiltersButtonProps = Omit<ButtonProps, 'asChild' | 'size' | 'type' | 'variant'>;

export function ClearFiltersButton({ className, ...props }: ClearFiltersButtonProps) {
  return (
    <Button {...props} className={cn('shrink-0 whitespace-nowrap', className)} variant="outline" />
  );
}
