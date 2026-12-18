import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export const STATIC_FILE_DIRS = {
  products: 'products',
  banners: 'banners',
  invoices: 'invoices',
  payouts: 'payout_requests',
  sellerPayouts: 'seller_payouts',
  writeOffs: 'write_offs',
};

const CONTENT_TYPES = {
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

export function resolveStaticFilePath(dataDir, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  const segments = decoded.split('/').filter((segment) => segment.length > 0);
  if (segments.length < 3 || segments[0] !== 'static') return null;
  const directory = Object.hasOwn(STATIC_FILE_DIRS, segments[1])
    ? STATIC_FILE_DIRS[segments[1]]
    : null;
  if (!directory) return null;

  const base = path.resolve(dataDir, directory);
  const target = path.resolve(base, ...segments.slice(2));
  return target.startsWith(`${base}${path.sep}`) ? target : null;
}

export function startStaticFileServer(dataDir) {
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }

    let pathname;
    try {
      pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    } catch {
      res.writeHead(400);
      res.end('Bad request');
      return;
    }

    const filePath = resolveStaticFilePath(dataDir, pathname);
    if (!filePath) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    let stats;
    try {
      stats = fs.statSync(filePath);
    } catch {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    if (!stats.isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    res.writeHead(200, {
      'Cache-Control': 'max-age=31536000',
      'Content-Length': String(stats.size),
      'Content-Type': CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    const stream = fs.createReadStream(filePath);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      const address = server.address();
      resolve({
        url: `http://127.0.0.1:${address.port}`,
        close: () => new Promise((done) => {
          server.closeAllConnections?.();
          server.close(() => done());
        }),
      });
    });
  });
}
