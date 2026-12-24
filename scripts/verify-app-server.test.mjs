import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveDistFile, startAppPreviewServer } from './verify-app-server.mjs';

test('resolveDistFile handles root and /backoffice/ bases, SPA fallback, and traversal', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sudosos-app-server-'));
  try {
    fs.mkdirSync(path.join(dir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), '<html>ok</html>');
    fs.writeFileSync(path.join(dir, 'assets', 'app.js'), 'console.log(1);');

    assert.equal(resolveDistFile(dir, '/', '/assets/app.js'), path.join(dir, 'assets', 'app.js'));
    assert.equal(resolveDistFile(dir, '/', '/wallet/activity'), path.join(dir, 'index.html'));
    assert.equal(resolveDistFile(dir, '/', '/../etc/passwd'), null);

    assert.equal(
      resolveDistFile(dir, '/backoffice/', '/backoffice/assets/app.js'),
      path.join(dir, 'assets', 'app.js'),
    );
    assert.equal(resolveDistFile(dir, '/backoffice/', '/backoffice/users'), path.join(dir, 'index.html'));
    assert.equal(resolveDistFile(dir, '/backoffice/', '/other'), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('startAppPreviewServer serves static SPA and proxies /api, /static, and /backoffice', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sudosos-app-server-'));
  const api = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ upstream: 'api', url: req.url }));
  });
  const bo = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ upstream: 'backoffice', url: req.url }));
  });

  await Promise.all([
    new Promise((r) => api.listen(0, '127.0.0.1', r)),
    new Promise((r) => bo.listen(0, '127.0.0.1', r)),
  ]);

  let server;
  try {
    fs.writeFileSync(path.join(dir, 'index.html'), '<html>wallet</html>');
    server = await startAppPreviewServer({
      distDir: dir,
      basePath: '/',
      apiTarget: `http://127.0.0.1:${api.address().port}`,
      backofficeTarget: `http://127.0.0.1:${bo.address().port}`,
    });

    const spa = await fetch(`${server.origin}/activity`);
    assert.equal(spa.status, 200);
    assert.equal(await spa.text(), '<html>wallet</html>');

    const proxiedApi = await fetch(`${server.origin}/api/v1/ping?x=1`);
    assert.deepEqual(await proxiedApi.json(), { upstream: 'api', url: '/v1/ping?x=1' });

    const proxiedBo = await fetch(`${server.origin}/backoffice?tab=1`);
    assert.deepEqual(await proxiedBo.json(), { upstream: 'backoffice', url: '/backoffice/?tab=1' });
  } finally {
    await server?.close();
    api.close();
    bo.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
