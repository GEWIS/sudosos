import { Upload } from 'lucide-react';
import { useState, type ComponentProps } from 'react';
import { cn } from '../lib/cn';

export interface FileDropzoneProps extends Omit<ComponentProps<'input'>, 'type' | 'onChange' | 'multiple'> {
  action: string;
  onFile: (file: File) => void;
}

export function FileDropzone({
  action,
  onFile,
  className,
  id,
  disabled = false,
  ...props
}: FileDropzoneProps) {
  const [dragging, setDragging] = useState(false);
  return (
    <label
      className={cn(
        'relative flex flex-col items-center gap-1.5 rounded-lg border border-dashed border-muted-foreground/60 bg-card px-4 py-5 text-sm font-medium text-foreground transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring motion-reduce:transition-none',
        disabled ? 'opacity-50' : 'cursor-pointer hover:border-foreground hover:bg-muted/45',
        dragging && !disabled && 'border-solid border-foreground bg-muted',
        className,
      )}
      htmlFor={id}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDragging(false);
        }
      }}
      onDragOver={(event) => {
        event.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (file && !disabled) onFile(file);
      }}
    >
      <input
        {...props}
        className="sr-only"
        disabled={disabled}
        id={id}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file && !disabled) onFile(file);
        }}
        type="file"
      />
      <Upload aria-hidden="true" className="pointer-events-none size-5 text-muted-foreground" />
      <span className="pointer-events-none">{action}</span>
    </label>
  );
}
