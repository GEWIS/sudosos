import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function proxyRequest(req, res, targetOrigin, rewrittenPath) {
  const target = new URL(targetOrigin);
  const headers = { ...req.headers, host: target.host };
  const upstream = http.request(
    {
      hostname: target.hostname,
      port: target.port,
      method: req.method,
      path: rewrittenPath,
      headers,
    },
    (upstreamRes) => {
      res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
      upstreamRes.pipe(res);
    },
  );
  upstream.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    res.end(`Proxy error: ${err.message}`);
  });
  req.pipe(upstream);
}

function proxyUpgrade(req, socket, head, targetOrigin, rewrittenPath) {
  const target = new URL(targetOrigin);
  const upstream = http.request({
    hostname: target.hostname,
    port: target.port,
    method: req.method,
    path: rewrittenPath,
    headers: { ...req.headers, host: target.host },
  });
  upstream.on('upgrade', (upstreamRes, upstreamSocket, upstreamHead) => {
    const lines = [`HTTP/1.1 ${upstreamRes.statusCode} ${upstreamRes.statusMessage}`];
    for (let i = 0; i < upstreamRes.rawHeaders.length; i += 2) {
      lines.push(`${upstreamRes.rawHeaders[i]}: ${upstreamRes.rawHeaders[i + 1]}`);
    }
    socket.write(`${lines.join('\r\n')}\r\n\r\n`);
    socket.write(upstreamHead);
    upstreamSocket.write(head);
    upstreamSocket.on('error', () => socket.destroy());
    upstreamSocket.on('close', () => socket.destroy());
    socket.on('close', () => upstreamSocket.destroy());
    socket.pipe(upstreamSocket).pipe(socket);
  });
  upstream.on('response', () => socket.destroy());
  upstream.on('error', () => socket.destroy());
  upstream.end();
}

/**
 * Resolves a request pathname inside `distDir`, stripping `basePath` when configured.
 * Returns `null` when the pathname escapes `distDir` or misses `basePath`.
 */
export function resolveDistFile(distDir, basePath, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  let rel = decoded;
  if (basePath !== '/') {
    const trimmedBase = basePath.endsWith('/') ? basePath.slice(0, -1) : basePath;
    if (rel === trimmedBase) {
      rel = '/';
    } else if (rel.startsWith(`${trimmedBase}/`)) {
      rel = rel.slice(trimmedBase.length);
    } else {
      return null;
    }
  }

  const root = path.resolve(distDir);
  const normalized = rel.replace(/^\/+/, '');
  const candidate = path.resolve(root, normalized);
  if (candidate !== root && !candidate.startsWith(`${root}${path.sep}`)) return null;

  try {
    if (candidate !== root && fs.statSync(candidate).isFile()) return candidate;
  } catch {
    // Fall back to SPA entry point below.
  }
  const indexHtml = path.join(root, 'index.html');
  return fs.existsSync(indexHtml) ? indexHtml : null;
}

/**
 * Lightweight static + reverse-proxy server matching `vite preview` for `pnpm verify`.
 * Avoids spawning three Vite processes per Playwright worker.
 */
export function startAppPreviewServer({
  distDir,
  basePath = '/',
  apiTarget,
  staticTarget,
  backofficeTarget,
  wsTarget,
}) {
  const server = http.createServer((req, res) => {
    const rawUrl = req.url ?? '/';
    let parsed;
    try {
      parsed = new URL(rawUrl, 'http://127.0.0.1');
    } catch {
      res.writeHead(400);
      res.end('Bad request');
      return;
    }

    const { pathname, search } = parsed;

    if (apiTarget && (pathname === '/api' || pathname.startsWith('/api/'))) {
      const stripped = pathname.slice('/api'.length) || '/';
      proxyRequest(req, res, apiTarget, `${stripped}${search}`);
      return;
    }

    if (staticTarget && (pathname === '/static' || pathname.startsWith('/static/'))) {
      proxyRequest(req, res, staticTarget, `${pathname}${search}`);
      return;
    }

    if (backofficeTarget && (pathname === '/backoffice' || pathname.startsWith('/backoffice/'))) {
      const rewritten = pathname === '/backoffice' ? '/backoffice/' : pathname;
      proxyRequest(req, res, backofficeTarget, `${rewritten}${search}`);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }

    const filePath = resolveDistFile(distDir, basePath, pathname);
    if (!filePath) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
    const stat = fs.statSync(filePath);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });

  const upgraded = new Set();
  server.on('upgrade', (req, socket, head) => {
    upgraded.add(socket);
    socket.on('close', () => upgraded.delete(socket));
    socket.on('error', () => socket.destroy());
    const url = req.url ?? '/';
    if (!wsTarget || !url.startsWith('/ws/')) {
      socket.destroy();
      return;
    }
    proxyUpgrade(req, socket, head, wsTarget, url.slice('/ws'.length));
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close(() => reject(new Error('Failed to bind app preview server')));
        return;
      }
      resolve({
        port: addr.port,
        origin: `http://127.0.0.1:${addr.port}`,
        close: () =>
          new Promise((done) => {
            server.closeAllConnections();
            upgraded.forEach((socket) => socket.destroy());
            server.close(() => done());
          }),
      });
    });
  });
}
