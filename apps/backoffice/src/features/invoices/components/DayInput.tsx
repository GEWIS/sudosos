import { Input, Label } from '@sudosos/ui';
import { useState } from 'react';
import { isDay } from '../hooks/days.pure';

export interface DayInputProps {
  id: string;
  label: string;
  value: string;
  onCommit: (day: string) => void;
  required?: boolean;
}

export function DayInput({ id, label, value, onCommit, required = false }: DayInputProps) {
  const [draft, setDraft] = useState({ text: value, source: value });
  if (draft.source !== value) setDraft({ text: value, source: value });

  function commit(input: HTMLInputElement): boolean {
    const day = input.value;
    const complete = day === '' ? !required && !input.validity.badInput : isDay(day);
    if (complete && day !== value) onCommit(day);
    return complete;
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        onBlur={(event) => {
          if (!commit(event.target)) setDraft({ text: value, source: value });
        }}
        onChange={(event) => {
          setDraft({ text: event.target.value, source: value });
          commit(event.target);
        }}
        required={required}
        type="date"
        value={draft.text}
      />
    </div>
  );
}
