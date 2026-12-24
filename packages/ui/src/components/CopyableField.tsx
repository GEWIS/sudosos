import { Check, Copy } from 'lucide-react';
import { Button } from './Button';

export interface CopyableFieldLabels {
  copy: string;
  copied: string;
  copyField: string;
}

export interface CopyableFieldProps {
  label: string;
  value: string;
  labels: CopyableFieldLabels;
  copied: boolean;
  onCopy: () => void;
  onCopyError?: () => void;
  mono?: boolean;
  proofMask?: boolean;
}

export function CopyableField({
  label,
  value,
  labels,
  copied,
  onCopy,
  onCopyError,
  mono = false,
  proofMask = false,
}: CopyableFieldProps) {
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      onCopyError?.();
      return;
    }
    onCopy();
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
      <div className="min-w-0">
        <div className="text-xs font-medium text-muted-foreground">{label}</div>
        <div
          className={
            mono
              ? 'mt-0.5 break-all font-mono text-sm font-medium text-foreground'
              : 'mt-0.5 break-words text-sm font-medium text-foreground'
          }
          data-proof-mask={proofMask ? '' : undefined}
        >
          {value}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span aria-live="polite" className="sr-only">
          {copied ? labels.copied : ''}
        </span>
        <Button
          aria-label={labels.copyField}
          onClick={() => void handleCopy()}
          size="sm"
          type="button"
          variant="outline"
        >
          {copied ? (
            <Check aria-hidden="true" className="size-3.5 text-success" />
          ) : (
            <Copy aria-hidden="true" className="size-3.5" />
          )}
          {copied ? labels.copied : labels.copy}
        </Button>
      </div>
    </div>
  );
}
