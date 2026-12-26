import ReactMarkdown, { type Components, type UrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { cn } from '../lib/cn';

import type { MarkdownProps } from './Markdown';

const SAFE_URL = /^(?:https?:|mailto:)/i;

export const safeUrlTransform: UrlTransform = (url) => (SAFE_URL.test(url) ? url : undefined);

interface MarkdownNode {
  type: string;
  depth?: number;
  children?: MarkdownNode[];
}

function headingsIn(node: MarkdownNode): MarkdownNode[] {
  if (node.type === 'heading') return [node];
  return (node.children ?? []).flatMap(headingsIn);
}

function remarkHeadingLevel(level: number) {
  return (tree: MarkdownNode) => {
    const headings = headingsIn(tree);
    const shallowest = Math.min(...headings.map((heading) => heading.depth ?? 6));
    for (const heading of headings) {
      heading.depth = Math.min(6, Math.max(1, level + (heading.depth ?? 6) - shallowest));
    }
  };
}

const components: Components = {
  h1: ({ node: _node, children, ...props }) => (
    <h1 className="mt-2 text-2xl font-semibold" {...props}>
      {children}
    </h1>
  ),
  h2: ({ node: _node, children, ...props }) => (
    <h2 className="mt-2 text-xl font-semibold" {...props}>
      {children}
    </h2>
  ),
  h3: ({ node: _node, children, ...props }) => (
    <h3 className="mt-2 text-lg font-semibold" {...props}>
      {children}
    </h3>
  ),
  h4: ({ node: _node, children, ...props }) => (
    <h4 className="mt-2 text-base font-semibold" {...props}>
      {children}
    </h4>
  ),
  h5: ({ node: _node, children, ...props }) => (
    <h5 className="mt-2 text-sm font-semibold" {...props}>
      {children}
    </h5>
  ),
  h6: ({ node: _node, children, ...props }) => (
    <h6 className="mt-2 text-sm font-medium" {...props}>
      {children}
    </h6>
  ),
  ul: ({ node: _node, ...props }) => <ul className="list-disc pl-6" {...props} />,
  ol: ({ node: _node, ...props }) => <ol className="list-decimal pl-6" {...props} />,
  code: ({ node: _node, ...props }) => (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs" {...props} />
  ),
  a: ({ node: _node, children, href, ...props }) =>
    href ? (
      <a
        className="break-words text-primary underline underline-offset-2"
        href={href}
        rel="noopener noreferrer"
        target="_blank"
        {...props}
      >
        {children}
      </a>
    ) : (
      <span>{children}</span>
    ),
};

const CompactHeading: Components['h1'] = ({ node: _node, children }) => (
  <p className="font-semibold">{children}</p>
);

const compactComponents: Components = {
  ...components,
  h1: CompactHeading,
  h2: CompactHeading,
  h3: CompactHeading,
  h4: CompactHeading,
  h5: CompactHeading,
  h6: CompactHeading,
};

export default function MarkdownContent({
  source,
  headingLevel = 2,
  className,
  compact = false,
}: MarkdownProps) {
  return (
    <div
      className={cn(
        'flex flex-col text-sm text-foreground',
        compact ? 'gap-1 leading-snug wrap-anywhere' : 'gap-3 leading-relaxed',
        className,
      )}
    >
      <ReactMarkdown
        components={compact ? compactComponents : components}
        disallowedElements={compact ? ['img'] : undefined}
        remarkPlugins={[remarkGfm, [remarkHeadingLevel, headingLevel]]}
        urlTransform={safeUrlTransform}
      >
        {source}
      </ReactMarkdown>
    </div>
  );
}
