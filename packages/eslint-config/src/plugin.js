import path from 'node:path';

const HEX_COLOR_PATTERN =
  /(?:^|[\s[:'"(,])#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?:\b|[\s\]'",;)])|(?:bg|text|border|ring|fill|stroke|from|via|to)-\[#[0-9a-fA-F]{3,8}\]/;

const CSS_IMPORT_PATTERN = /\.(?:css|scss|sass|less)(?:\?.*)?$/;

function normalizeSlashes(filePath) {
  return filePath.replace(/\\/g, '/');
}

function getFeatureNameFromPath(filePath) {
  const normalized = normalizeSlashes(filePath);
  const match = normalized.match(/(?:^|\/)src\/features\/([^/]+)\//);
  return match ? match[1] : null;
}

function isInAppSrc(filePath) {
  const normalized = normalizeSlashes(filePath);
  return /(?:^|\/)src\//.test(normalized);
}

function getTargetFeatureName(currentFile, importSource) {
  const aliasMatch = importSource.match(/^@\/features\/([^/]+)(?:\/|$)/);
  if (aliasMatch) return aliasMatch[1];

  if (importSource.startsWith('.')) {
    const resolved = normalizeSlashes(path.resolve(path.dirname(currentFile), importSource));
    const relMatch = resolved.match(/\/src\/features\/([^/]+)(?:\/|$)/);
    if (relMatch) return relMatch[1];
  }

  return null;
}

const TOOL_DIRECTIVE_PATTERNS = [
  /^eslint(?:-disable(?:-next-line|-line)?|-enable)?(?:\s|$)/,
  /^@ts-/,
  /^@vitest-environment\s/,
  /^\/\s*<reference\s/,
];

const JS_TYPE_TAG_PATTERN = /^@(?:type|typedef|param|returns|template)\s*\{/;

function isToolDirective(comment) {
  const text = comment.value.trim();
  return TOOL_DIRECTIVE_PATTERNS.some((pattern) => pattern.test(text));
}

function isJsTypeAnnotation(comment, filename) {
  if (comment.type !== 'Block' || !/\.(?:js|mjs|cjs)$/.test(filename)) return false;
  const lines = comment.value
    .split('\n')
    .map((line) => line.replace(/^\s*\*?\s?/, '').trim())
    .filter((line) => line.length > 0 && line !== '*');
  return lines.length > 0 && lines.every((line) => JS_TYPE_TAG_PATTERN.test(line));
}

function lineBounds(text, start, end) {
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const newline = text.indexOf('\n', end);
  const lineEnd = newline === -1 ? text.length : newline;
  return { lineStart, lineEnd };
}

function removalRange(text, start, end) {
  const { lineStart, lineEnd } = lineBounds(text, start, end);
  const before = text.slice(lineStart, start);
  const after = text.slice(end, lineEnd);
  if (before.trim() === '' && after.trim() === '') {
    const removeEnd = lineEnd < text.length ? lineEnd + 1 : lineEnd;
    const prevStart = text.lastIndexOf('\n', lineStart - 2) + 1;
    const prevLine = lineStart > 0 ? text.slice(prevStart, lineStart - 1) : null;
    const nextEnd = text.indexOf('\n', removeEnd);
    const nextLine = text.slice(removeEnd, nextEnd === -1 ? text.length : nextEnd);
    if (prevLine !== null && prevLine.trim() === '' && (nextLine.trim() === '' || /^\s*[}\])]/.test(nextLine))) {
      return [prevStart, removeEnd];
    }
    if ((prevLine === null || /[{([]\s*$/.test(prevLine)) && nextLine.trim() === '' && nextEnd !== -1) {
      return [lineStart, nextEnd + 1];
    }
    return [lineStart, removeEnd];
  }
  if (before.trim() === '') {
    let stop = end;
    while (stop < lineEnd && /[ \t]/.test(text[stop])) stop += 1;
    return [start, stop];
  }
  let begin = start;
  while (begin > lineStart && /[ \t]/.test(text[begin - 1])) begin -= 1;
  return [begin, end];
}

/** @type {import('eslint').ESLint.Plugin} */
export const sudososPlugin = {
  meta: {
    name: '@sudosos/eslint-plugin',
    version: '0.1.0',
  },
  rules: {
    'no-cross-feature-imports': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'Forbid direct imports between sibling feature modules and static imports from app shell into feature internals.',
        },
        schema: [],
        messages: {
          crossFeature:
            'Cross-feature import from "features/{{from}}" into "features/{{to}}" is forbidden. Move shared code to a @sudosos/* package or pass data through routes/props.',
          shellToFeature:
            'App shell file must not statically import from "features/{{to}}". Use import.meta.glob for routes/locales, or move shared app layouts/guards to src/layouts/ or a @sudosos/* package.',
        },
      },
      create(context) {
        const currentFile = context.filename;
        const fromFeature = getFeatureNameFromPath(currentFile);
        const inAppSrc = isInAppSrc(currentFile);
        if (!fromFeature && !inAppSrc) return {};

        function checkSource(node, sourceValue) {
          if (typeof sourceValue !== 'string') return;
          const toFeature = getTargetFeatureName(currentFile, sourceValue);
          if (!toFeature) return;

          if (!fromFeature) {
            context.report({
              node,
              messageId: 'shellToFeature',
              data: { to: toFeature },
            });
            return;
          }

          if (toFeature !== fromFeature) {
            context.report({
              node,
              messageId: 'crossFeature',
              data: { from: fromFeature, to: toFeature },
            });
          }
        }

        return {
          ImportDeclaration(node) {
            checkSource(node.source, node.source.value);
          },
          ExportNamedDeclaration(node) {
            if (node.source) checkSource(node.source, node.source.value);
          },
          ExportAllDeclaration(node) {
            if (node.source) checkSource(node.source, node.source.value);
          },
          ImportExpression(node) {
            if (node.source.type === 'Literal') {
              checkSource(node.source, node.source.value);
            }
          },
        };
      },
    },

    'no-module-mutable-state': {
      meta: {
        type: 'problem',
        docs: {
          description: 'Forbid module-level mutable let/var declarations in UI code.',
        },
        schema: [],
        messages: {
          moduleMutable:
            'Module-level mutable "{{kind}} {{name}}" is forbidden in UI code. Hold transient state in React state/Context, router context, URL search params, or TanStack Query cache in @sudosos/api.',
        },
      },
      create(context) {
        const normalized = normalizeSlashes(context.filename);
        if (/\.(?:test|spec|stories)\.tsx?$/.test(normalized)) {
          return {};
        }

        function checkDeclaration(node) {
          if (node.kind !== 'let' && node.kind !== 'var') return;
          for (const decl of node.declarations) {
            const name = decl.id.type === 'Identifier' ? decl.id.name : '<binding>';
            context.report({
              node: decl,
              messageId: 'moduleMutable',
              data: { kind: node.kind, name },
            });
          }
        }

        return {
          'Program > VariableDeclaration'(node) {
            checkDeclaration(node);
          },
          'Program > ExportNamedDeclaration > VariableDeclaration'(node) {
            checkDeclaration(node);
          },
        };
      },
    },

    'hook-filename-convention': {
      meta: {
        type: 'suggestion',
        docs: {
          description: 'Require files under hooks/ to be named use*.ts(x) or *.pure.ts.',
        },
        schema: [],
        messages: {
          invalidHookFilename:
            'File "{{base}}" inside hooks/ must be named use<Name>.ts(x) or <name>.pure.ts. Put pure domain logic in *.pure.ts and React hooks in use*.ts.',
        },
      },
      create(context) {
        const normalized = normalizeSlashes(context.filename);
        if (!normalized.includes('/hooks/')) return {};

        const base = path.posix.basename(normalized);
        if (
          base === 'index.ts' ||
          base === 'index.tsx' ||
          /\.(?:test|spec)\.tsx?$/.test(base)
        ) {
          return {};
        }

        const isValidHook = /^use[A-Z][A-Za-z0-9]*\.tsx?$/.test(base);
        const isPureModule = /^[a-z][a-zA-Z0-9-]*\.pure\.ts$/.test(base);

        if (!isValidHook && !isPureModule) {
          return {
            Program(node) {
              context.report({
                node,
                messageId: 'invalidHookFilename',
                data: { base },
              });
            },
          };
        }

        return {};
      },
    },

    'no-raw-hex-colors': {
      meta: {
        type: 'problem',
        docs: {
          description: 'Forbid hard-coded hex colors in UI code outside theme token definitions.',
        },
        schema: [],
        messages: {
          hexColor:
            'Do not hard-code hex color "{{color}}" in UI code. Use semantic Tailwind v4 tokens from @sudosos/ui (such as bg-primary, text-foreground, border-border).',
        },
      },
      create(context) {
        function inspectString(node, value) {
          if (typeof value !== 'string') return;
          const match = value.match(HEX_COLOR_PATTERN);
          if (match) {
            context.report({
              node,
              messageId: 'hexColor',
              data: { color: match[0].trim() },
            });
          }
        }

        return {
          Literal(node) {
            if (typeof node.value === 'string') {
              inspectString(node, node.value);
            }
          },
          TemplateElement(node) {
            inspectString(node, node.value.raw);
          },
        };
      },
    },

    'no-css-in-features': {
      meta: {
        type: 'problem',
        docs: {
          description: 'Forbid stylesheet imports inside feature modules.',
        },
        schema: [],
        messages: {
          cssImport:
            'Do not import stylesheet "{{source}}" inside feature code. Use Tailwind v4 utilities and semantic tokens from @sudosos/ui instead.',
        },
      },
      create(context) {
        return {
          ImportDeclaration(node) {
            const source = node.source.value;
            if (typeof source === 'string' && CSS_IMPORT_PATTERN.test(source)) {
              context.report({
                node: node.source,
                messageId: 'cssImport',
                data: { source },
              });
            }
          },
        };
      },
    },
    'no-raw-page-main': {
      meta: {
        type: 'problem',
        docs: {
          description:
            'Require wallet and backoffice pages to render <main> through PageShell from @sudosos/ui so the header and footer stay pinned and only <main> scrolls.',
        },
        schema: [],
        messages: {
          rawMain:
            'Do not render a raw <main> in wallet or backoffice. Use <PageShell> from @sudosos/ui so the header and footer stay pinned and only <main> scrolls.',
        },
      },
      create(context) {
        const normalized = normalizeSlashes(context.filename);
        if (!/(?:^|\/)apps\/(?:wallet|backoffice)\/src\//.test(normalized)) {
          return {};
        }

        return {
          JSXOpeningElement(node) {
            if (node.name?.type === 'JSXIdentifier' && node.name.name === 'main') {
              context.report({
                node,
                messageId: 'rawMain',
              });
            }
          },
        };
      },
    },
    'no-comments': {
      meta: {
        type: 'problem',
        fixable: 'code',
        docs: {
          description:
            'Forbid code comments. Only tool directives (eslint, @ts-expect-error, @vitest-environment, triple-slash references) and JS type annotations are allowed.',
        },
        schema: [],
        messages: {
          comment:
            'Comments are not allowed. Name things so the code explains itself, put the why in the commit message, spec or docs, and track backend workarounds in specs/BACKEND_ISSUES.md with the affected file.',
        },
      },
      create(context) {
        const sourceCode = context.sourceCode;
        return {
          Program() {
            const text = sourceCode.text;
            for (const comment of sourceCode.getAllComments()) {
              if (isToolDirective(comment) || isJsTypeAnnotation(comment, context.filename)) continue;
              const node = sourceCode.getNodeByRangeIndex(comment.range[0]);
              const container =
                node?.type === 'JSXEmptyExpression'
                  ? node.parent
                  : node?.type === 'JSXExpressionContainer' && node.expression.type === 'JSXEmptyExpression'
                    ? node
                    : null;
              const [start, end] = container ? container.range : comment.range;
              context.report({
                loc: comment.loc,
                messageId: 'comment',
                fix: (fixer) => fixer.removeRange(removalRange(text, start, end)),
              });
            }
          },
        };
      },
    },
  },
};
