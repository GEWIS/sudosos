import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkBackendIssues, ledgerKeys } from './check-backend-issues.mjs';

const row = (key) => `| \`${key}\` | Summary | Slice | Evidence | Why | Backlog |`;
const ledger = (...keys) => ['| ID | Summary |', '|---|---|', ...keys.map(row)].join('\n');

test('reads every key from the first cell, including grouped keys', () => {
  const text = `${ledger('BE-02')}\n| \`BE-deposit-contract\`, \`BE-deposit-lookup\` | Fixed | PR #279 |\n| \`B4\` | Not a BE key |`;
  assert.deepEqual(ledgerKeys(text), ['BE-02', 'BE-deposit-contract', 'BE-deposit-lookup']);
});

test('accepts legacy numbers and descriptive slugs', () => {
  assert.deepEqual(checkBackendIssues(ledger('BE-01', 'BE-12', 'BE-deposit-prelink'), []), []);
});

test('rejects new numbered or non-slug keys', () => {
  for (const key of ['BE-13', 'BE-999', 'BE-Deposit-Retry', 'BE-deposit']) {
    assert.match(checkBackendIssues(ledger(key), []).join('\n'), /not a descriptive key/, key);
  }
});

test('rejects a key in two rows', () => {
  assert.match(checkBackendIssues(ledger('BE-deposit-retry', 'BE-deposit-retry'), []).join('\n'), /more than one/);
});

test('rejects spec references to keys missing from the ledger', () => {
  const problems = checkBackendIssues(ledger('BE-deposit-retry'), [
    ['specs/wallet/x.md', 'See BE-deposit-retry and BE-unknown-draft.'],
  ]);
  assert.deepEqual(problems, [
    'specs/wallet/x.md references BE-unknown-draft, which is not in specs/BACKEND_ISSUES.md',
  ]);
});
