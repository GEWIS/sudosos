import { Label } from '@sudosos/ui';
import { DateField } from '../../../../lib/DateField';

export interface DayInputProps {
  id: string;
  label: string;
  value: string;
  onCommit: (day: string) => void;
}

export function DayInput({ id, label, value, onCommit }: DayInputProps) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Label htmlFor={id}>{label}</Label>
      <DateField className="w-40" id={id} label={label} onValueChange={onCommit} value={value} />
    </div>
  );
}
