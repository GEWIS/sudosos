import path from 'node:path';

const HEX_COLOR_PATTERN =
  /(?:^|[\s[:'"(,])#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})(?:\b|[\s\]'",;)])|(?:bg|text|border|ring|fill|stroke|from|via|to)-\[#[0-9a-fA-F]{3,8}\]/;

const CSS_IMPORT_PATTERN = /\.(?:css|scss|sass|less)(?:\?.*)?$/;

function normalizeSlashes(filePath) {
  return filePath.replace(/\\/g, '/');
}

function getFeatureNameFromPath(filePath) {
  const normalized = normalizeSlashes(filePath);
  const match = normalized.match(/\/src\/features\/([^/]+)\//);
  return match ? match[1] : null;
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
          description: 'Forbid direct imports between sibling feature modules.',
        },
        schema: [],
        messages: {
          crossFeature:
            'Cross-feature import from "features/{{from}}" into "features/{{to}}" is forbidden. Move shared code to a @sudosos/* package or pass data through routes/props.',
        },
      },
      create(context) {
        const currentFile = context.filename;
        const fromFeature = getFeatureNameFromPath(currentFile);
        if (!fromFeature) return {};

        function checkSource(node, sourceValue) {
          if (typeof sourceValue !== 'string') return;
          const toFeature = getTargetFeatureName(currentFile, sourceValue);
          if (toFeature && toFeature !== fromFeature) {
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
  },
};
