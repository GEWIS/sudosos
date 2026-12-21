import http from 'node:http';

const CURRENT_NAME = 'Gewis Current';

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(payload),
  });
  res.end(payload);
}

function memberFor(lidnr) {
  const suffix = Math.abs(lidnr) % 10;
  if (suffix === 2) {
    return {
      lidnr,
      deleted: false,
      expiration: '2020-01-01T00:00:00+00:00',
      given_name: 'Expired',
      family_name: 'Member',
      middle_name: '',
      email: `expired-${lidnr}@gewis.test`,
      is_18_plus: true,
    };
  }
  if (suffix === 3) {
    return {
      lidnr,
      deleted: true,
      expiration: '2099-01-01T00:00:00+00:00',
      given_name: 'Deleted',
      family_name: 'Member',
      middle_name: '',
      email: `deleted-${lidnr}@gewis.test`,
      is_18_plus: true,
    };
  }
  return {
    lidnr,
    deleted: false,
    expiration: '2099-01-01T00:00:00+00:00',
    given_name: CURRENT_NAME,
    family_name: 'Member',
    middle_name: '',
    email: `current-${lidnr}@gewis.test`,
    is_18_plus: true,
  };
}

export function startGewisdbStub() {
  const state = { healthy: true };

  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.writeHead(405, { Allow: 'GET, POST' });
      res.end();
      return;
    }
    let pathname;
    try {
      pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    } catch {
      json(res, 400, { status: 'error' });
      return;
    }

    if (pathname === '/health') {
      json(res, 200, {
        status: state.healthy ? 'ok' : 'degraded',
        healthy: state.healthy,
        sync_paused: false,
      });
      return;
    }

    if (pathname === '/control') {
      if (req.method === 'GET') {
        json(res, 200, { healthy: state.healthy });
        return;
      }
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}');
          if (typeof parsed.healthy === 'boolean') state.healthy = parsed.healthy;
          json(res, 200, { healthy: state.healthy });
        } catch {
          json(res, 400, { status: 'error' });
        }
      });
      return;
    }

    const memberMatch = /^\/members\/(\d+)$/.exec(pathname);
    if (memberMatch && req.method === 'GET') {
      const lidnr = Number(memberMatch[1]);
      if (Math.abs(lidnr) % 10 === 4) {
        json(res, 500, { status: 'error', message: 'Member lookup failed.' });
        return;
      }
      json(res, 200, { status: 'ok', data: memberFor(lidnr) });
      return;
    }

    json(res, 404, { status: 'not_found' });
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
