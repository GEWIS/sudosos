#!/usr/bin/env node
/**
 * Isolated runtime verification CLI (`pnpm verify`) per deslop-repo Mode 4.
 *
 * Lifecycle:
 *   1. Isolate: temp SQLite DB + temp RSA JWT key + dedicated ports (never touches dev DB).
 *   2. Launch:  compile the backend once for the Scenario CLI, reset + dev-seed, build
 *               apps/{wallet,pos,backoffice} and serve them with `vite preview`, boot backend.
 *   3. Doctor:  confirm backend `/v1/ping`, dev-seed local and admin mock auth, and HTTP 200 on every app.
 *   4. Drive:   run Playwright behavioral specs against live apps & backend.
 *   5. Evidence: write report + screenshots into `e2e/proof/<runId>/`.
 *   6. Cleanup: kill only processes started by this run and delete scratch DB; preserve proof.
 *
 * Usage:
 *   pnpm verify                      # run all Playwright specs in e2e/specs/
 *   pnpm verify smoke/harness        # run one slice or spec path
 *   pnpm verify doctor               # launch + health/auth/seed check only, then clean up
 *   pnpm verify --shard=1/4          # flags go straight to `playwright test` (CI runs four shards)
 *
 * The apps run as production builds, so a `pnpm dev:wallet` server can stay up meanwhile.
 */

import { spawn, execFile } from 'node:child_process';
import { startStaticFileServer } from './verify-static-server.mjs';
import { startGewisdbStub } from './verify-gewisdb-stub.mjs';
import { startPdfStub } from './verify-pdf-stub.mjs';
import { startSmtpStub } from './verify-smtp-stub.mjs';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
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
const tsNodeBin = path.join(backendDir, 'node_modules', '.bin', 'ts-node');
const tscBin = path.join(backendDir, 'node_modules', '.bin', 'tsc');
// Compiled once per run: `ts-node` spends about two seconds compiling the backend on every
// Scenario call, and the specs make hundreds of them.
const scenarioJs = path.join(backendDir, 'out', 'verify', 'cli', 'scenario.js');
const playwrightBin = path.join(e2eDir, 'node_modules', '.bin', 'playwright');

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close(() => reject(new Error('Failed to acquire free TCP port')));
        return;
      }
      const { port } = addr;
      server.close(() => resolve(port));
    });
  });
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
    await new Promise((r) => setTimeout(r, 300));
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

async function main() {
  const rawArgs = process.argv.slice(2);
  const doctorOnly = rawArgs[0] === 'doctor';
  const pwArgsIn = doctorOnly ? [] : rawArgs;
  const targetArgs = pwArgsIn.filter((arg) => !arg.startsWith('-'));

  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  const scratchDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sudosos-verify-'));
  const dbPath = path.join(scratchDir, 'verify.sqlite');
  const jwtKeyPath = path.join(scratchDir, 'jwt.key');
  const proofDir = path.join(e2eDir, 'proof', runId);
  fs.mkdirSync(path.join(proofDir, 'screenshots'), { recursive: true });

  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  });
  fs.writeFileSync(jwtKeyPath, privateKey, { mode: 0o600 });

  const [backendPort, wsPort, walletPort, posPort, backofficePort, redisPort] = await Promise.all([
    getFreePort(),
    getFreePort(),
    getFreePort(),
    getFreePort(),
    getFreePort(),
    getFreePort(),
  ]);

  const gewisdbStub = await startGewisdbStub();
  const pdfStub = await startPdfStub();
  const smtpStub = await startSmtpStub();
  const invoicePdfDir = path.join(backendDir, 'data', 'invoices');
  const preExistingInvoicePdfs = new Set(
    fs.existsSync(invoicePdfDir) ? fs.readdirSync(invoicePdfDir) : [],
  );
  const payoutPdfDir = path.join(backendDir, 'data', 'payout_requests');
  const preExistingPayoutPdfs = new Set(
    fs.existsSync(payoutPdfDir) ? fs.readdirSync(payoutPdfDir) : [],
  );
  const sellerPayoutPdfDir = path.join(backendDir, 'data', 'seller_payouts');
  const preExistingSellerPayoutPdfs = new Set(
    fs.existsSync(sellerPayoutPdfDir) ? fs.readdirSync(sellerPayoutPdfDir) : [],
  );
  const backendOrigin = `http://127.0.0.1:${backendPort}`;
  const backendUrl = `${backendOrigin}/v1`;
  const walletUrl = `http://127.0.0.1:${walletPort}`;
  const posUrl = `http://127.0.0.1:${posPort}`;
  const backofficeOrigin = `http://127.0.0.1:${backofficePort}`;
  const backofficeDirectUrl = `${backofficeOrigin}/backoffice/`;
  const backofficeUrl = `${walletUrl}/backoffice/`;

  const backendEnv = {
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
    CURRENCY_CODE: 'EUR', CURRENCY_PRECISION: '2', MIN_TOPUP: '1000', MAX_BALANCE: '15000',
    RESET_TOKEN_COOLDOWN_SECONDS: '0',
    STRIPE_PUBLIC_KEY: process.env.STRIPE_PUBLIC_KEY ?? 'pk_test_sudosos_verify',
    STRIPE_PRIVATE_KEY: process.env.STRIPE_PRIVATE_KEY ?? 'sk_test_sudosos_verify',
    STRIPE_WEBHOOK_SECRET: process.env.STRIPE_WEBHOOK_SECRET ?? 'whsec_sudosos_verify',
    STRIPE_RETURN_URL: process.env.STRIPE_RETURN_URL ?? walletUrl,
    // Test-only GEWIS Web app: specs sign their own HS512 tokens with this secret.
    GEWISWEB_PUBLIC_TOKEN: 'sudosos-verify',
    GEWISWEB_JWT_SECRET: randomBytes(32).toString('hex'),
    ENABLE_LDAP: 'false',
    GEWISDB_API_KEY: 'sudosos-verify-gewisdb',
    GEWISDB_API_URL: gewisdbStub.url,
    HTML_PDF_GEN_URL: pdfStub.url,
    // Nothing listens on the Redis port, so the backend sends mail straight to the SMTP stub.
    REDIS_PORT: String(redisPort),
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(smtpStub.port),
    SMTP_FROM: 'sudosos-verify@example.test',
    SMTP_TLS: 'false',
    SMTP_USERNAME: '',
    SMTP_PASSWORD: '',
    VERIFY_STRIPE_PROCESSING_FILE: path.join(scratchDir, 'stripe-processing'),
    LOG_LEVEL: 'error',
  };

  const spawned = [];
  let staticFileServer;
  let cleaningUp = false;
  const logFile = fs.openSync(path.join(proofDir, 'services.log'), 'a');

  function startChild(label, command, args, options) {
    const child = spawn(command, args, {
      ...options,
      stdio: ['ignore', logFile, logFile],
    });
    child.on('exit', (code, signal) => {
      if (!cleaningUp && code !== null && code !== 0 && signal !== 'SIGTERM' && signal !== 'SIGKILL') {
        process.stderr.write(`[verify] ${label} exited unexpectedly (code ${code})\n`);
      }
    });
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
    await staticFileServer?.close();
    staticFileServer = undefined;
    await gewisdbStub.close();
    await pdfStub.close();
    await smtpStub.close();
    if (fs.existsSync(invoicePdfDir)) {
      for (const entry of fs.readdirSync(invoicePdfDir)) {
        if (!preExistingInvoicePdfs.has(entry)) {
          fs.rmSync(path.join(invoicePdfDir, entry), { force: true });
        }
      }
    }
    if (fs.existsSync(payoutPdfDir)) {
      for (const entry of fs.readdirSync(payoutPdfDir)) {
        if (!preExistingPayoutPdfs.has(entry)) {
          fs.rmSync(path.join(payoutPdfDir, entry), { force: true });
        }
      }
    }
    if (fs.existsSync(sellerPayoutPdfDir)) {
      for (const entry of fs.readdirSync(sellerPayoutPdfDir)) {
        if (!preExistingSellerPayoutPdfs.has(entry)) {
          fs.rmSync(path.join(sellerPayoutPdfDir, entry), { force: true });
        }
      }
    }
    fs.closeSync(logFile);
    fs.rmSync(scratchDir, { recursive: true, force: true });
  }

  let exitCode = 0;
  try {
    process.stdout.write('[verify] compiling the backend for the Scenario CLI and building the apps...\n');
    const appPorts = { wallet: walletPort, pos: posPort, backoffice: backofficePort };
    const apps = Object.entries(appPorts).map(([name, port]) => ({
      name,
      port,
      dir: path.join(repoRoot, 'apps', name),
      outDir: path.join(scratchDir, name),
    }));
    // Let every build exit before cleanup can remove its output directory.
    const builds = await Promise.allSettled([
      execFileAsync(tscBin, ['-p', 'tsconfig.verify.json'], { cwd: backendDir }).then(() => {
        // Production copies static/ next to the build; the compiled code resolves it the same way.
        const link = path.join(backendDir, 'out', 'verify', 'static');
        if (!fs.existsSync(link)) fs.symlinkSync(path.join('..', '..', 'static'), link);
      }),
      ...apps.map(({ name, dir, outDir }) => {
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
          ['build', '--outDir', outDir, '--logLevel', 'error'],
          { cwd: dir, env: buildEnv },
        );
      }),
    ]);
    const failedBuild = builds.find((build) => build.status === 'rejected');
    if (failedBuild) throw failedBuild.reason;

    process.stdout.write(`[verify] seeding isolated SQLite DB (${dbPath})...\n`);
    await execFileAsync(process.execPath, [scenarioJs, 'reset'], {
      cwd: backendDir,
      env: backendEnv,
    });

    staticFileServer = await startStaticFileServer(path.join(backendDir, 'data'));

    process.stdout.write(`[verify] launching backend (${backendUrl}) and apps...\n`);
    startChild('backend', tsNodeBin, ['-T', '-r', path.join(e2eDir, 'fixtures/stripe.cjs'), 'src/index.ts'], {
      cwd: backendDir,
      env: backendEnv,
    });

    // S11 exercises actual route registration without Stripe settings, not a mocked 404.
    if (!doctorOnly && (!targetArgs.length || targetArgs.some(arg => arg.includes('balance-and-topup') || arg.includes('payment-requests')))) {
      const port = await getFreePort();
      const noStripe = `http://127.0.0.1:${port}/v1`;
      await waitForHttp(`${backendUrl}/ping`, 'backend');
      startChild('unconfigured backend', tsNodeBin, ['-T', 'src/index.ts'], {
        cwd: backendDir,
        env: { ...backendEnv, HTTP_PORT: String(port), WEBSOCKET_PORT: String(await getFreePort()),
          STRIPE_PUBLIC_KEY: '', STRIPE_PRIVATE_KEY: '', STRIPE_WEBHOOK_SECRET: '', STRIPE_RETURN_URL: '' },
      });
      await waitForHttp(`${noStripe}/ping`, 'unconfigured backend');
      backendEnv.VERIFY_NO_STRIPE = noStripe;
    }

    for (const { name, dir, outDir, port } of apps) {
      const viteBin = path.join(dir, 'node_modules', '.bin', 'vite');
      startChild(name, viteBin, ['preview', '--outDir', outDir, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
        cwd: dir,
        env: {
          ...process.env,
          VITE_API_TARGET: backendOrigin,
          VITE_STATIC_TARGET: staticFileServer.url,
          ...(name === 'wallet' ? { VITE_BACKOFFICE_TARGET: backofficeOrigin } : {}),
        },
      });
    }

    await Promise.all([
      waitForHttp(`${backendUrl}/ping`, 'backend'),
      waitForHttp(walletUrl, 'wallet'),
      waitForHttp(posUrl, 'pos'),
      waitForHttp(backofficeDirectUrl, 'backoffice'),
      waitForHttp(backofficeUrl, 'backoffice (proxied via wallet)'),
    ]);

    process.stdout.write('[verify] running doctor checks (ping, local + admin mock auth, app readiness)...\n');
    await runDoctor({ backendUrl, walletUrl, posUrl, backofficeUrl });
    process.stdout.write('[verify] doctor OK\n');

    if (!doctorOnly) {
      const pwArgs = ['test', ...pwArgsIn];
      process.stdout.write(`[verify] running Playwright (${pwArgs.join(' ')})...\n`);
      exitCode = await new Promise((resolve) => {
        const pw = spawn(playwrightBin, pwArgs, {
          cwd: e2eDir,
          stdio: 'inherit',
          env: {
            ...backendEnv,
            VERIFY_BACKEND_URL: backendUrl,
            VERIFY_WALLET_URL: walletUrl,
            VERIFY_POS_URL: posUrl,
            VERIFY_BACKOFFICE_URL: backofficeUrl,
            VERIFY_GEWISDB_STUB_URL: gewisdbStub.url,
            VERIFY_MAIL_URL: smtpStub.url,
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

main();
