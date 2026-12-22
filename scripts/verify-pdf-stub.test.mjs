import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startPdfStub } from './verify-pdf-stub.mjs';

test('compiles HTML into a valid PDF 1.4 document', async () => {
  const stub = await startPdfStub();
  try {
    const health = await fetch(`${stub.url}/health`);
    assert.equal(health.status, 200);

    const response = await fetch(`${stub.url}/compile-html`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ html: '<html><body><h1>Invoice BAC-1</h1></body></html>' }),
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /^application\/pdf/);

    const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(bytes.subarray(0, 8).toString('ascii').startsWith('%PDF-1.4'));
    assert.ok(bytes.toString('ascii').includes('%%EOF'));
  } finally {
    await stub.close();
  }
});

test('returns 500 when HTML contains PDF-STUB-FAIL', async () => {
  const stub = await startPdfStub();
  try {
    const response = await fetch(`${stub.url}/compile-html`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ html: '<html><body>PDF-STUB-FAIL</body></html>' }),
    });
    assert.equal(response.status, 500);
  } finally {
    await stub.close();
  }
});

test('rejects invalid payloads, unknown routes, and unsupported methods', async () => {
  const stub = await startPdfStub();
  try {
    const badJson = await fetch(`${stub.url}/compile-html`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not-json',
    });
    assert.equal(badJson.status, 400);

    const missingHtml = await fetch(`${stub.url}/compile-html`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(missingHtml.status, 400);

    const wrongMethod = await fetch(`${stub.url}/compile-html`, { method: 'DELETE' });
    assert.equal(wrongMethod.status, 405);

    const notFound = await fetch(`${stub.url}/unknown`);
    assert.equal(notFound.status, 404);
  } finally {
    await stub.close();
  }
});
