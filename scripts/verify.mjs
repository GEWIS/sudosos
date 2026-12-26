#!/usr/bin/env node
/**
 * Isolated runtime verification CLI (`pnpm verify`) per deslop-repo Mode 4.
 *
 * Lifecycle:
 *   1. Build:    compile the backend once (`tsconfig.verify.json`) and build
 *                apps/{wallet,pos,backoffice} in parallel.
 *   2. Seed:     seed one temp SQLite template DB via the Scenario CLI, then clone it
 *                per Playwright worker (never touches dev DB or `backend/data/`).
 *   3. Launch:   per worker, start an isolated compiled backend, persistent Scenario
 *                HTTP server, local stubs (GEWISDB, SMTP, static files), and `vite preview`
 *                servers for all three apps.
 *   4. Doctor:   confirm backend `/v1/ping`, dev-seed local and admin mock auth, and HTTP 200 on every app.
 *   5. Drive:    run Playwright behavioral specs across isolated workers.
 *   6. Evidence: write report + screenshots into `e2e/proof/<runId>/`.
 *   7. Cleanup:  kill only processes started by this run and delete scratch dirs; preserve proof.
 *
 * Usage:
 *   pnpm verify                      # run all Playwright specs in e2e/specs/
 *   pnpm verify smoke/harness        # run one slice or spec path
 *   pnpm verify doctor               # launch + health/auth/seed check only, then clean up
 *   pnpm verify --shard=1/4          # flags go straight to `playwright test`
 *   pnpm verify --workers=2          # override the per-machine isolated worker count
 *
 * The apps run as production builds, so a `pnpm dev:wallet` server can stay up meanwhile.
 */

import { spawn, execFile } from 'node:child_process';
import { startAppPreviewServer } from './verify-app-server.mjs';
import { startStaticFileServer } from './verify-static-server.mjs';
import { startGewisdbStub } from './verify-gewisdb-stub.mjs';
import { startPdfStub } from './verify-pdf-stub.mjs';
import { startSmtpStub } from './verify-smtp-stub.mjs';
import { generateKeyPairSync, randomBytes, randomInt, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, '..');
const backendDir = path.join(repoRoot, 'backend');
const e2eDir = path.join(repoRoot, 'e2e');
const tscBin = path.join(backendDir, 'node_modules', '.bin', 'tsc');
const tsNodeBin = path.join(backendDir, 'node_modules', '.bin', 'ts-node');
// Compiled once per run for both the backend processes and the persistent Scenario server.
const backendIndexJs = path.join(backendDir, 'out', 'verify', 'src', 'index.js');
const scenarioJs = path.join(backendDir, 'out', 'verify', 'cli', 'scenario.js');
const stripeFixtureCjs = path.join(e2eDir, 'fixtures', 'stripe.cjs');
const playwrightBin = path.join(e2eDir, 'node_modules', '.bin', 'playwright');

export function resolveWorkerCount({ doctorOnly, pwArgs, env = process.env, cpuCount = os.cpus().length }) {
  if (doctorOnly) return 1;

  for (let i = 0; i < pwArgs.length; i += 1) {
    const arg = pwArgs[i];
    const eqMatch = /^(?:--workers|-j)=(\d+)$/.exec(arg);
    if (eqMatch) return Math.max(1, Number(eqMatch[1]));
    if ((arg === '--workers' || arg === '-j') && i + 1 < pwArgs.length) {
      const next = Number(pwArgs[i + 1]);
      if (Number.isInteger(next) && next >= 1) return next;
    }
  }

  const fromEnv = Number(env.VERIFY_WORKERS);
  if (Number.isInteger(fromEnv) && fromEnv >= 1) return fromEnv;

  if (env.CI) return 2;
  return Math.min(4, Math.max(1, Math.floor(cpuCount / 2)));
}

const slicesWithoutStripe = ['balance-and-topup', 'payment-requests', 'public-pay'];

export function needsBackendWithoutStripe({ doctorOnly, targetArgs }) {
  if (doctorOnly) return false;
  return !targetArgs.length || targetArgs.some((arg) => slicesWithoutStripe.some((slice) => arg.includes(slice)));
}

// Linux hands out ephemeral ports from 32768 and macOS from 49152. A reserved port must stay below
// both, or a stub or preview server on `listen(0)` can take it before the backend binds it.
const RESERVED_PORT_MIN = 20_000;
const RESERVED_PORT_MAX = 32_767;
const reservedPorts = new Set();

function canListen(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', (err) => (err.code === 'EADDRINUSE' ? resolve(false) : reject(err)));
    // No host: the backend binds every interface too.
    server.listen(port, () => server.close(() => resolve(true)));
  });
}

export async function getFreePort() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const port = randomInt(RESERVED_PORT_MIN, RESERVED_PORT_MAX + 1);
    if (reservedPorts.has(port)) continue;
    reservedPorts.add(port);
    if (await canListen(port)) return port;
  }
  throw new Error('Failed to acquire free TCP port');
}

async function waitForHttp(url, label, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'not started';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${label} at ${url} (last: ${lastError})`);
}

async function runDoctor({ backendUrl, walletUrl, posUrl, backofficeUrl }) {
  const pingRes = await fetch(`${backendUrl}/ping`);
  if (!pingRes.ok) {
    throw new Error(`Doctor failed: GET ${backendUrl}/ping returned ${pingRes.status}`);
  }

  const localLoginRes = await fetch(`${backendUrl}/authentication/local`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountMail: 'user@sudosos.nl', password: 'user' }),
  });
  if (!localLoginRes.ok) {
    throw new Error(`Doctor failed: dev-seed local user login returned ${localLoginRes.status}`);
  }
  const localAuth = await localLoginRes.json();
  if (!localAuth.token) {
    throw new Error('Doctor failed: local user login response missing JWT token');
  }

  const adminMockRes = await fetch(`${backendUrl}/authentication/mock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 1, nonce: randomUUID() }),
  });
  if (!adminMockRes.ok) {
    throw new Error(`Doctor failed: dev-seed admin mock login returned ${adminMockRes.status}`);
  }
  const adminAuth = await adminMockRes.json();
  if (!adminAuth.token) {
    throw new Error('Doctor failed: admin mock login response missing JWT token');
  }

  for (const [name, url] of [
    ['wallet', walletUrl],
    ['pos', posUrl],
    ['backoffice', backofficeUrl],
  ]) {
    const appRes = await fetch(url);
    if (!appRes.ok) {
      throw new Error(`Doctor failed: ${name} at ${url} returned ${appRes.status}`);
    }
  }
}

function buildBackendEnv({
  backendPort,
  wsPort,
  walletUrl,
  dbPath,
  jwtKeyPath,
  gewiswebJwtSecret,
  gewisdbUrl,
  pdfUrl,
  redisPort,
  smtpPort,
  stripeProcessingFile,
}) {
  return {
    ...process.env,
    TZ: 'Europe/Amsterdam',
    LC_ALL: 'en_US.UTF-8',
    // NODE_ENV=test enforces real production RBAC (RoleManager.can() bypasses RBAC in development).
    NODE_ENV: 'test',
    NODE_NO_WARNINGS: '1',
    HTTP_PORT: String(backendPort),
    WEBSOCKET_PORT: String(wsPort),
    API_HOST: `127.0.0.1:${backendPort}`,
    API_BASEPATH: '/v1',
    URL: walletUrl,
    TYPEORM_CONNECTION: 'better-sqlite3',
    TYPEORM_DATABASE: dbPath,
    JWT_KEY_PATH: jwtKeyPath,
    FILE_STORAGE_METHOD: 'disk',
    NAME: 'sudosos-verify',
    // Pins the Wrapped year, so the scenarios give the same result in every month.
    WRAPPED_YEAR: '2027',
    CURRENCY_CODE: 'EUR',
    CURRENCY_PRECISION: '2',
    MIN_TOPUP: '1000',
    MAX_BALANCE: '15000',
    RESET_TOKEN_COOLDOWN_SECONDS: '0',
    STRIPE_PUBLIC_KEY: process.env.STRIPE_PUBLIC_KEY ?? 'pk_test_sudosos_verify',
    STRIPE_PRIVATE_KEY: process.env.STRIPE_PRIVATE_KEY ?? 'sk_test_sudosos_verify',
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET ?? 'whsec_sudosos_verify',
    STRIPE_RETURN_URL: process.env.STRIPE_RETURN_URL ?? walletUrl,
    // Test-only GEWIS Web app: specs sign their own HS512 tokens with this secret.
    GEWISWEB_PUBLIC_TOKEN: 'sudosos-verify',
    GEWISWEB_JWT_SECRET: gewiswebJwtSecret,
    ENABLE_LDAP: 'false',
    GEWISDB_API_KEY: 'sudosos-verify-gewisdb',
    GEWISDB_API_URL: gewisdbUrl,
    HTML_PDF_GEN_URL: pdfUrl,
    REDIS_PORT: String(redisPort),
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(smtpPort),
    SMTP_FROM: 'sudosos-verify@example.test',
    SMTP_TLS: 'false',
    SMTP_USERNAME: '',
    SMTP_PASSWORD: '',
    VERIFY_STRIPE_PROCESSING_FILE: stripeProcessingFile,
    LOG_LEVEL: 'error',
  };
}

function startScenarioServer({ label, cwd, env, logFile, onExit, track }) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scenarioJs, 'serve'], {
      cwd,
      env,
      stdio: ['ignore', 'pipe', logFile],
    });
    track(child);

    let buffer = '';
    let settled = false;
    const timeout = setTimeout(() => {
      if (!settled) {
        settled = true;
        reject(new Error(`Timed out waiting for ${label} to start`));
      }
    }, 45_000);

    child.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (settled) return;
      const nl = buffer.indexOf('\n');
      if (nl === -1) return;
      const line = buffer.slice(0, nl).trim();
      try {
        const parsed = JSON.parse(line);
        if (typeof parsed.port === 'number') {
          settled = true;
          clearTimeout(timeout);
          resolve(`http://127.0.0.1:${parsed.port}`);
        }
      } catch {
        // Ignore any non-JSON preamble before the ready line.
        buffer = buffer.slice(nl + 1);
      }
    });

    child.on('exit', (code, signal) => {
      onExit(code, signal);
      if (!settled) {
        settled = true;
        clearTimeout(timeout);
        reject(new Error(`${label} exited before ready (code ${code}, signal ${signal})`));
      }
    });
  });
}

async function main() {
  const rawArgs = process.argv.slice(2);
  const doctorOnly = rawArgs[0] === 'doctor';
  const pwArgsIn = doctorOnly ? [] : rawArgs;
  const targetArgs = pwArgsIn.filter((arg) => !arg.startsWith('-'));
  const workerCount = resolveWorkerCount({ doctorOnly, pwArgs: pwArgsIn });

  const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}`;
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sudosos-verify-'));
  const jwtKeyPath = path.join(scratchDir, 'jwt.key');
  const gewiswebJwtSecret = randomBytes(32).toString('hex');
  const proofDir = path.join(e2eDir, 'proof', runId);
  fs.mkdirSync(path.join(proofDir, 'screenshots'), { recursive: true });

  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  fs.writeFileSync(jwtKeyPath, privateKey, { mode: 0o600 });

  const pdfStub = await startPdfStub();
  const spawned = [];
  const closers = [() => pdfStub.close()];
  let cleaningUp = false;
  const logFile = fs.openSync(path.join(proofDir, 'services.log'), 'a');

  function onChildExit(label, code, signal) {
    if (!cleaningUp && code !== null && code !== 0 && signal !== 'SIGTERM' && signal !== 'SIGKILL') {
      process.stderr.write(`[verify] ${label} exited unexpectedly (code ${code})\n`);
    }
  }

  function startChild(label, command, args, options) {
    const child = spawn(command, args, {
      ...options,
      stdio: ['ignore', logFile, logFile],
    });
    child.on('exit', (code, signal) => onChildExit(label, code, signal));
    spawned.push(child);
    return child;
  }

  async function cleanup() {
    cleaningUp = true;
    for (const child of spawned) {
      if (!child.killed && child.exitCode === null) {
        child.kill('SIGTERM');
      }
    }
    await new Promise((r) => setTimeout(r, 400));
    for (const child of spawned) {
      if (!child.killed && child.exitCode === null) {
        child.kill('SIGKILL');
      }
    }
    await Promise.allSettled(closers.map((close) => close()));
    fs.closeSync(logFile);
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }

  let exitCode = 0;
  try {
    process.stdout.write('[verify] compiling the backend and building the apps...\n');
    const appDefs = ['wallet', 'pos', 'backoffice'].map((name) => ({
      name,
      dir: path.join(repoRoot, 'apps', name),
      outDir: path.join(scratchDir, 'dist', name),
    }));

    // Let every build exit before cleanup can remove its output directory.
    const builds = await Promise.allSettled([
      execFileAsync(tscBin, ['-p', 'tsconfig.verify.json'], { cwd: backendDir }).then(() => {
        // Production copies static/ next to the build; the compiled code resolves it the same way.
        const link = path.join(backendDir, 'out', 'verify', 'static');
        if (!fs.existsSync(link)) fs.symlinkSync(path.join('..', '..', 'static'), link);
      }),
      // Compiled backend imports `out/swagger.json` instead of scanning `.ts` sources on boot.
      execFileAsync(tsNodeBin, ['-T', 'src/start/swagger.ts'], { cwd: backendDir }),
      ...appDefs.map(({ name, dir, outDir }) => {
        const buildEnv =
          name === 'wallet'
            ? {
                ...process.env,
                VITE_WALLET_TRIAL: 'true',
                FINANCIAL_RESPONSIBLE: '',
                VITE_APP_TREASURER_EMAIL: 'treasurer+wallet@example.test',
                VITE_APP_SECRETARY_EMAIL: 'secretary+wallet@example.test',
                VITE_APP_PRIVACY_EMAIL: 'privacy+wallet@example.test',
              }
            : name === 'backoffice'
              ? {
                  ...process.env,
                  VITE_WALLET_TRIAL: 'true',
                  FINANCIAL_RESPONSIBLE: '',
                  VITE_APP_TREASURER_EMAIL: 'treasurer+wallet@example.test',
                }
              : process.env;
        return execFileAsync(
          path.join(dir, 'node_modules', '.bin', 'vite'),
          ['build', '--bypass-lock', '--outDir', outDir, '--logLevel', 'error'],
          { cwd: dir, env: buildEnv },
        );
      }),
    ]);
    const failedBuild = builds.find((build) => build.status === 'rejected');
    if (failedBuild) throw failedBuild.reason;

    const seedDir = path.join(scratchDir, 'seed');
    fs.mkdirSync(seedDir, { recursive: true });
    const seedDbPath = path.join(seedDir, 'verify.sqlite');
    process.stdout.write(`[verify] seeding template SQLite DB (${seedDbPath})...\n`);
    const seedEnv = buildBackendEnv({
      backendPort: 3100,
      wsPort: 3101,
      walletUrl: 'http://127.0.0.1:5373',
      dbPath: seedDbPath,
      jwtKeyPath,
      gewiswebJwtSecret,
      gewisdbUrl: 'http://127.0.0.1:1',
      pdfUrl: pdfStub.url,
      redisPort: 1,
      smtpPort: 1,
      stripeProcessingFile: path.join(seedDir, 'stripe-processing'),
    });
    await execFileAsync(process.execPath, [scenarioJs, 'reset'], {
      cwd: seedDir,
      env: { ...seedEnv, SCENARIO_CHECKPOINT_WAL: '1' },
    });

    const needNoStripe = needsBackendWithoutStripe({ doctorOnly, targetArgs });

    process.stdout.write(
      `[verify] launching ${workerCount} isolated worker environment${workerCount === 1 ? '' : 's'}...\n`,
    );

    const workerEnvs = await Promise.all(
      Array.from({ length: workerCount }, async (_, index) => {
        const tag = `w${index}`;
        const workerDir = path.join(scratchDir, `worker-${index}`);
        const dataDir = path.join(workerDir, 'data');
        fs.mkdirSync(dataDir, { recursive: true });
        // Compiled backend imports `out/swagger.json` relative to `cwd`.
        fs.symlinkSync(path.join(backendDir, 'out'), path.join(workerDir, 'out'));

        const dbPath = path.join(workerDir, 'verify.sqlite');
        fs.copyFileSync(seedDbPath, dbPath);
        const stripeProcessingFile = path.join(workerDir, 'stripe-processing');

        const [
          gewisdbStub,
          smtpStub,
          staticFileServer,
          backendPort,
          wsPort,
          redisPort,
          noStripePort,
          noStripeWsPort,
        ] = await Promise.all([
          startGewisdbStub(),
          startSmtpStub(),
          startStaticFileServer(dataDir),
          getFreePort(),
          getFreePort(),
          getFreePort(),
          needNoStripe ? getFreePort() : Promise.resolve(0),
          needNoStripe ? getFreePort() : Promise.resolve(0),
        ]);

        const backendOrigin = `http://127.0.0.1:${backendPort}`;
        const backendUrl = `${backendOrigin}/v1`;
        const noStripeUrl = needNoStripe ? `http://127.0.0.1:${noStripePort}/v1` : '';

        const backofficeServer = await startAppPreviewServer({
          distDir: path.join(scratchDir, 'dist', 'backoffice'),
          basePath: '/backoffice/',
          wsTarget: `http://127.0.0.1:${wsPort}`,
          apiTarget: backendOrigin,
          staticTarget: staticFileServer.url,
        });
        const [walletServer, posServer] = await Promise.all([
          startAppPreviewServer({
            distDir: path.join(scratchDir, 'dist', 'wallet'),
            basePath: '/',
            apiTarget: backendOrigin,
            staticTarget: staticFileServer.url,
            backofficeTarget: backofficeServer.origin,
            wsTarget: `http://127.0.0.1:${wsPort}`,
          }),
          startAppPreviewServer({
            distDir: path.join(scratchDir, 'dist', 'pos'),
            basePath: '/',
            apiTarget: backendOrigin,
            wsTarget: `http://127.0.0.1:${wsPort}`,
            staticTarget: staticFileServer.url,
          }),
        ]);
        closers.push(
          () => gewisdbStub.close(),
          () => smtpStub.close(),
          () => staticFileServer.close(),
          () => walletServer.close(),
          () => posServer.close(),
          () => backofficeServer.close(),
        );

        const walletUrl = walletServer.origin;
        const posUrl = posServer.origin;
        const backofficeDirectUrl = `${backofficeServer.origin}/backoffice/`;
        const backofficeUrl = `${walletUrl}/backoffice/`;

        const workerBackendEnv = buildBackendEnv({
          backendPort,
          wsPort,
          walletUrl,
          dbPath,
          jwtKeyPath,
          gewiswebJwtSecret,
          gewisdbUrl: gewisdbStub.url,
          pdfUrl: pdfStub.url,
          redisPort,
          smtpPort: smtpStub.port,
          stripeProcessingFile,
        });

        startChild(
          `backend-${tag}`,
          process.execPath,
          ['-r', stripeFixtureCjs, backendIndexJs],
          { cwd: workerDir, env: workerBackendEnv },
        );

        const scenarioReady = startScenarioServer({
          label: `scenario-${tag}`,
          cwd: workerDir,
          env: workerBackendEnv,
          logFile,
          onExit: (code, signal) => onChildExit(`scenario-${tag}`, code, signal),
          track: (child) => spawned.push(child),
        });

        if (needNoStripe) {
          startChild(
            `unconfigured-backend-${tag}`,
            process.execPath,
            [backendIndexJs],
            {
              cwd: workerDir,
              env: {
                ...workerBackendEnv,
                HTTP_PORT: String(noStripePort),
                WEBSOCKET_PORT: String(noStripeWsPort),
                STRIPE_PUBLIC_KEY: '',
                STRIPE_PRIVATE_KEY: '',
                STRIPE_WEBHOOK_SECRET: '',
                STRIPE_RETURN_URL: '',
              },
            },
          );
        }

        const readiness = [
          waitForHttp(`${backendUrl}/ping`, `backend-${tag}`),
          waitForHttp(walletUrl, `wallet-${tag}`),
          waitForHttp(posUrl, `pos-${tag}`),
          waitForHttp(backofficeDirectUrl, `backoffice-${tag}`),
          waitForHttp(backofficeUrl, `backoffice-${tag} (proxied via wallet)`),
        ];
        if (needNoStripe) {
          readiness.push(waitForHttp(`${noStripeUrl}/ping`, `unconfigured-backend-${tag}`));
        }
        const [scenarioUrl] = await Promise.all([scenarioReady, ...readiness]);

        return {
          backendUrl,
          walletUrl,
          posUrl,
          backofficeUrl,
          gewisdbStubUrl: gewisdbStub.url,
          mailUrl: smtpStub.url,
          noStripeUrl,
          stripeProcessingFile,
          scenarioUrl,
          dataDir,
          proofDir,
        };
      }),
    );

    const primary = workerEnvs[0];
    process.stdout.write('[verify] running doctor checks (ping, local + admin mock auth, app readiness)...\n');
    await runDoctor(primary);
    process.stdout.write('[verify] doctor OK\n');

    if (!doctorOnly) {
      const pwArgs = ['test', ...pwArgsIn];
      process.stdout.write(`[verify] running Playwright (${pwArgs.join(' ')}, workers=${workerCount})...\n`);
      exitCode = await new Promise((resolve) => {
        const pw = spawn(playwrightBin, pwArgs, {
          cwd: e2eDir,
          stdio: 'inherit',
          env: {
            ...process.env,
            TZ: 'Europe/Amsterdam',
            LC_ALL: 'en_US.UTF-8',
            NODE_ENV: 'test',
            NODE_NO_WARNINGS: '1',
            NAME: 'sudosos-verify',
            CURRENCY_CODE: 'EUR',
            CURRENCY_PRECISION: '2',
            MIN_TOPUP: '1000',
            MAX_BALANCE: '15000',
            GEWISWEB_PUBLIC_TOKEN: 'sudosos-verify',
            GEWISWEB_JWT_SECRET: gewiswebJwtSecret,
            STRIPE_PUBLIC_KEY: process.env.STRIPE_PUBLIC_KEY ?? 'pk_test_sudosos_verify',
            STRIPE_PRIVATE_KEY: process.env.STRIPE_PRIVATE_KEY ?? 'sk_test_sudosos_verify',
            STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET ?? 'whsec_sudosos_verify',
            VERIFY_WORKERS: String(workerCount),
            VERIFY_WORKERS_JSON: JSON.stringify(workerEnvs),
            VERIFY_BACKEND_URL: primary.backendUrl,
            VERIFY_WALLET_URL: primary.walletUrl,
            VERIFY_POS_URL: primary.posUrl,
            VERIFY_BACKOFFICE_URL: primary.backofficeUrl,
            VERIFY_GEWISDB_STUB_URL: primary.gewisdbStubUrl,
            VERIFY_MAIL_URL: primary.mailUrl,
            VERIFY_NO_STRIPE: primary.noStripeUrl,
            VERIFY_STRIPE_PROCESSING_FILE: primary.stripeProcessingFile,
            VERIFY_SCENARIO_URL: primary.scenarioUrl,
            VERIFY_DATA_DIR: primary.dataDir,
            VERIFY_PROOF_DIR: proofDir,
            VERIFY_SCENARIO_JS: scenarioJs,
          },
        });
        pw.on('exit', (code) => resolve(code ?? 1));
      });
    }
  } catch (err) {
    exitCode = 1;
    process.stderr.write(`[verify] error: ${err instanceof Error ? err.message : String(err)}\n`);
  } finally {
    await cleanup();
  }

  process.stdout.write(`[verify] proof saved to ${proofDir}\n`);
  process.exit(exitCode);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
