import { Label } from '@sudosos/ui';
import { DateField } from './DateField';

export interface DayInputProps {
  id: string;
  label: string;
  value: string;
  onCommit: (day: string) => void;
  clearable?: boolean;
}

export function DayInput({ id, label, value, onCommit, clearable }: DayInputProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <DateField
        className="min-w-0"
        clearable={clearable}
        id={id}
        label={label}
        onValueChange={onCommit}
        value={value}
      />
    </div>
  );
}
