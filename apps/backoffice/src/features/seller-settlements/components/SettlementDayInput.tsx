import { Input, Label } from '@sudosos/ui';
import { useState } from 'react';
import { isDay } from '../hooks/seller-settlements.pure';

export interface SettlementDayInputProps {
  id: string;
  label: string;
  value: string;
  onCommit: (day: string) => void;
}

export function SettlementDayInput({ id, label, value, onCommit }: SettlementDayInputProps) {
  const [draft, setDraft] = useState({ text: value, source: value });

  if (draft.source !== value) {
    setDraft({ text: value, source: value });
  }

  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        onBlur={() => {
          if (draft.text !== '' && !isDay(draft.text)) {
            setDraft({ text: value, source: value });
          }
        }}
        onChange={(event) => {
          const next = event.target.value;
          setDraft({ text: next, source: value });
          if (next === '' || isDay(next)) {
            onCommit(next);
          }
        }}
        type="date"
        value={draft.text}
      />
    </div>
  );
}
