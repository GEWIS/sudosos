import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { resolveStaticFilePath, startStaticFileServer } from './verify-static-server.mjs';

test('maps public static prefixes to the backend data directories', () => {
  const dataDir = '/data';
  assert.equal(resolveStaticFilePath(dataDir, '/static/banners/a.png'), '/data/banners/a.png');
  assert.equal(resolveStaticFilePath(dataDir, '/static/payouts/a.pdf'), '/data/payout_requests/a.pdf');
  assert.equal(resolveStaticFilePath(dataDir, '/static/sellerPayouts/a.pdf'), '/data/seller_payouts/a.pdf');
  assert.equal(resolveStaticFilePath(dataDir, '/static/writeOffs/a.pdf'), '/data/write_offs/a.pdf');
});

test('rejects unknown prefixes, missing files and traversal paths', () => {
  const dataDir = '/data';
  assert.equal(resolveStaticFilePath(dataDir, '/static/other/a.png'), null);
  assert.equal(resolveStaticFilePath(dataDir, '/static/banners'), null);
  assert.equal(resolveStaticFilePath(dataDir, '/static/banners/../secrets.txt'), null);
  assert.equal(resolveStaticFilePath(dataDir, '/static/banners/%2e%2e/secrets.txt'), null);
  assert.equal(resolveStaticFilePath(dataDir, '/static/banners/%ZZ'), null);
  assert.equal(resolveStaticFilePath(dataDir, '/static/__proto__/a.png'), null);
});

test('serves uploaded files and returns 404 for missing ones', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sudosos-static-'));
  const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  fs.mkdirSync(path.join(dataDir, 'banners'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'banners', 'banner.png'), image);

  const server = await startStaticFileServer(dataDir);
  try {
    const response = await fetch(`${server.url}/static/banners/banner.png`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^image\/png/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), image);

    const missing = await fetch(`${server.url}/static/banners/missing.png`);
    assert.equal(missing.status, 404);
  } finally {
    await server.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
