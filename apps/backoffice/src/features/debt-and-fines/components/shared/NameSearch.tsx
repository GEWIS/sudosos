import { cn, Input } from '@sudosos/ui';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface NameSearchProps {
  value: string;
  onChange: (name: string) => void;
  className?: string;
}

export function NameSearch({ value, onChange, className }: NameSearchProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.common' });
  const [typed, setTyped] = useState(value);
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setTyped(value);
  }
  return (
    <div className={cn('relative w-52 max-w-full', className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        aria-label={t('searchName')}
        className="pl-9"
        onChange={(event) => {
          setTyped(event.target.value);
          onChange(event.target.value);
        }}
        placeholder={t('searchName')}
        type="search"
        value={typed}
      />
    </div>
  );
}
