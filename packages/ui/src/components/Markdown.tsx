import { lazy, Suspense } from 'react';

export interface MarkdownProps {
  source: string;
  /** Heading level the shallowest heading in `source` renders as. Default 2. */
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  className?: string;
  /** Accessible status text shown while the Markdown renderer chunk loads. */
  loadingLabel?: string;
}

/** Use inside a parent Suspense boundary when the whole screen depends on the content. */
export const LazyMarkdown = lazy(() => import('./MarkdownContent'));

/** Render admin-authored Markdown, such as the Terms of Service. Raw HTML is shown as text. */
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
