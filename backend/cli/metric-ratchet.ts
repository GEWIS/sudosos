/**
 *  SudoSOS back-end API service.
 *  Copyright (C) 2026 Study association GEWIS
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <https://www.gnu.org/licenses/>.
 *
 *  @license
 */

/**
 * Counts known technical debt in `src/` and compares it to the committed
 * baseline in `metric-ratchet.json`. A count may only go down: an increase
 * fails, and a decrease fails until the baseline is lowered with `--update`,
 * so the improvement is locked in.
 *
 * Usage: `pnpm ratchet` (check) or `pnpm ratchet:update` (write baseline).
 */

import fs from 'fs';
import path from 'path';
import ts from 'typescript';

type Metric = 'genericErrorThrows' | 'rawUserLookups' | 'serviceHttpImports';

interface Hit {
  metric: Metric;
  file: string;
  line: number;
}

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(ROOT, 'src');
const BASELINE_FILE = path.join(__dirname, 'metric-ratchet.json');

/** What `src/service/` may not import. Keep in sync with `serviceToHttp` in eslint.config.mjs. */
const HTTP_PACKAGES = new Set(['express', 'express-fileupload']);
const HTTP_PATHS = /^(middleware|gewis\/controller|controller(?!\/(request|response)\/)|controller\/request\/(filters|validators)|controller\/response\/(error|validation)-response)(\/|$)/;

const DESCRIPTIONS: Record<Metric, string> = {
  genericErrorThrows: '`throw new Error(...)` instead of a typed error',
  rawUserLookups: 'User lookups that bypass `UserService.getOptions()`',
  serviceHttpImports: 'src/service/ imports of the HTTP layer other than request/response DTOs (see docs/decisions.md)',
};

const USER_QUERY_METHODS = new Set([
  'find', 'findBy', 'findOne', 'findOneBy', 'findOneOrFail', 'findOneByOrFail',
  'findAndCount', 'findAndCountBy', 'exists', 'existsBy', 'count', 'countBy',
]);

function listSourceFiles(): string[] {
  return (fs.readdirSync(SRC, { recursive: true }) as string[])
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts'))
    .filter((f) => !f.startsWith(`migrations${path.sep}`) && !f.startsWith(`declaration${path.sep}`))
    .map((f) => path.join(SRC, f));
}

function isIdentifier(node: ts.Node | undefined, name: string): boolean {
  return !!node && ts.isIdentifier(node) && node.text === name;
}

/** `User.findOne(...)`, `manager.findOne(User, ...)`, `getRepository(User).findOne(...)`. */
function isUserQuery(call: ts.CallExpression): boolean {
  if (!ts.isPropertyAccessExpression(call.expression)) return false;
  const { expression: target, name } = call.expression;
  if (!USER_QUERY_METHODS.has(name.text)) return false;

  if (isIdentifier(target, 'User')) return true;
  if (isIdentifier(call.arguments[0], 'User')) return true;
  return ts.isCallExpression(target)
    && target.expression.getText().endsWith('getRepository')
    && isIdentifier(target.arguments[0], 'User');
}

function usesGetOptions(call: ts.CallExpression): boolean {
  return call.arguments.some((arg) => arg.getText().includes('getOptions('));
}

function isHttpLayerImport(file: string, specifier: string): boolean {
  if (!file.startsWith(path.join(SRC, 'service') + path.sep)) return false;
  if (!specifier.startsWith('.')) return HTTP_PACKAGES.has(specifier);

  const resolved = path.relative(SRC, path.resolve(path.dirname(file), specifier));
  return HTTP_PATHS.test(resolved.split(path.sep).join('/'));
}

function scan(file: string): Hit[] {
  const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
  const hits: Hit[] = [];
  const hit = (metric: Metric, node: ts.Node) => hits.push({
    metric,
    file: path.relative(ROOT, file),
    line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
  });

  const visit = (node: ts.Node): void => {
    if (ts.isThrowStatement(node) && node.expression
      && ts.isNewExpression(node.expression) && isIdentifier(node.expression.expression, 'Error')) {
      hit('genericErrorThrows', node);
    }
    if (ts.isCallExpression(node) && isUserQuery(node) && !usesGetOptions(node)) {
      hit('rawUserLookups', node);
    }
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)
      && isHttpLayerImport(file, node.moduleSpecifier.text)) {
      hit('serviceHttpImports', node);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}

function main(): void {
  const update = process.argv.includes('--update');
  const verbose = process.argv.includes('--verbose');
  const hits = listSourceFiles().flatMap(scan);

  const metrics = Object.keys(DESCRIPTIONS) as Metric[];
  const counts = Object.fromEntries(metrics.map((m) => [m, hits.filter((h) => h.metric === m).length])) as Record<Metric, number>;

  if (update) {
    fs.writeFileSync(BASELINE_FILE, `${JSON.stringify(counts, null, 2)}\n`);
    console.log(`Wrote ${path.relative(ROOT, BASELINE_FILE)}:`, counts);
    return;
  }

  const baseline = JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8')) as Record<Metric, number>;
  let failed = false;
  for (const metric of metrics) {
    const now = counts[metric];
    const was = baseline[metric] ?? 0;
    const status = now > was ? 'INCREASED' : now < was ? 'decreased' : 'ok';
    console.log(`${status.padEnd(9)} ${metric}: ${now} (baseline ${was}) — ${DESCRIPTIONS[metric]}`);

    if (now > was) {
      failed = true;
      console.log(`::error::${metric} went up from ${was} to ${now}. Don't add new ${DESCRIPTIONS[metric]}.`);
    } else if (now < was) {
      failed = true;
      console.log(`::error::${metric} went down from ${was} to ${now}. Nice! Run 'pnpm ratchet:update' and commit the new baseline.`);
    }
    if (verbose || now > was) {
      hits.filter((h) => h.metric === metric).forEach((h) => console.log(`    ${h.file}:${h.line}`));
    }
  }
  if (failed) process.exit(1);
}

main();
