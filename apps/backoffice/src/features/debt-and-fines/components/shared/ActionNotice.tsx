import { Alert } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';

export interface ActionNoticeProps {
  points: readonly string[];
  destructive?: boolean;
}

export function ActionNotice({ points, destructive = false }: ActionNoticeProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'debt-and-fines.common' });
  return (
    <Alert
      role="note"
      title={t(destructive ? 'cannotUndo' : 'whatHappens')}
      variant={destructive ? 'destructive' : 'warning'}
    >
      <ul className="mt-1 grid list-disc gap-1.5 pl-4">
        {points.map((point) => (
          <li key={point}>{point}</li>
        ))}
      </ul>
    </Alert>
  );
}
