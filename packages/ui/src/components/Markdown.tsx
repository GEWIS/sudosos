import { lazy, Suspense } from 'react';

export interface MarkdownProps {
  source: string;
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  className?: string;
  compact?: boolean;
  loadingLabel?: string;
}

export const LazyMarkdown = lazy(() => import('./MarkdownContent'));

export function Markdown({ loadingLabel = 'Loading...', ...props }: MarkdownProps) {
  return (
    <Suspense
      fallback={
        <p className="text-sm text-muted-foreground" role="status">
          {loadingLabel}
        </p>
      }
    >
      <LazyMarkdown {...props} />
    </Suspense>
  );
}
