import { useServiceMessage } from '@sudosos/api';
import { cn, Collapse, ServiceMessageAlert } from '@sudosos/ui';
import { Suspense, useState } from 'react';

export function ServiceMessage({ className }: { className?: string }) {
  const { data } = useServiceMessage();
  const message = data?.message ?? '';
  const [lastShown, setLastShown] = useState(message);
  if (message !== '' && message !== lastShown) setLastShown(message);
  return (
    <div className={cn('empty:hidden', className)}>
      <Suspense fallback={null}>
        <Collapse open={message !== ''}>
          <ServiceMessageAlert message={lastShown} />
        </Collapse>
      </Suspense>
    </div>
  );
}
