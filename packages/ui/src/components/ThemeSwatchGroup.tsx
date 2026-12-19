import { Check } from 'lucide-react';
import { RadioGroup } from 'radix-ui';
import { cn } from '../lib/cn';
import { GEWIS_THEMES, type GewisTheme } from '../themes/theme';

export type ThemeSwatchGroupProps = {
  value: GewisTheme;
  onValueChange: (theme: GewisTheme) => void;
  labels: Record<GewisTheme, string>;
  themes?: readonly GewisTheme[];
  disabled?: boolean;
  pending?: boolean;
  className?: string;
} & ({ legend: string; labelledBy?: never } | { labelledBy: string; legend?: never });

export function ThemeSwatchGroup({
  value,
  onValueChange,
  labels,
  themes = GEWIS_THEMES,
  disabled = false,
  pending = false,
  legend,
  labelledBy,
  className,
}: ThemeSwatchGroupProps) {
  return (
    <RadioGroup.Root
      aria-busy={pending || undefined}
      aria-label={legend}
      aria-labelledby={labelledBy}
      className={cn('flex flex-wrap gap-3', className)}
      disabled={disabled || pending}
      onValueChange={(next) => {
        const theme = themes.find((candidate) => candidate === next);
        if (theme) onValueChange(theme);
      }}
      orientation="horizontal"
      value={value}
    >
      {themes.map((theme) => (
        <span data-theme={theme} key={theme}>
          <RadioGroup.Item
            aria-label={labels[theme]}
            className="flex size-11 items-center justify-center rounded-full border-2 border-border bg-primary text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-60 data-[state=checked]:border-foreground"
            title={labels[theme]}
            value={theme}
          >
            <RadioGroup.Indicator>
              <Check aria-hidden="true" className="size-5" />
            </RadioGroup.Indicator>
          </RadioGroup.Item>
        </span>
      ))}
    </RadioGroup.Root>
  );
}
