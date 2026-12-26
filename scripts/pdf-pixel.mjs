#!/usr/bin/env node
/**
 * Run the PDF pixel-comparison suite against a pinned pdf-compiler container.
 *
 * Usage:
 *   pnpm pdf:test        # compare generated PDFs against the stored references
 *   pnpm pdf:reference   # regenerate the stored references locally (--refresh)
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(scriptDir, '..');
export const backendDir = path.join(repoRoot, 'backend');
export const IMAGE = 'ghcr.io/gewis/pdf-compiler@sha256:37440f4f28092e361d2106b280da91a769fd5c4fc62a00ff00c4c16f13593c81';

const artifactDir = path.join(backendDir, 'reports', 'pdf-pixel');
const vitestBin = path.join(backendDir, 'node_modules', '.bin', 'vitest');
const healthTimeoutMs = 90_000;

function formatDockerFailure(result) {
  const details = [result.stderr, result.stdout].filter(Boolean).join('\n').trim();
  if (details) return details;
  if (result.error) return result.error.message;
  return `docker exited with status ${result.status ?? 'unknown'}`;
}

function printContainerLogs(containerId) {
  const logs = spawnSync('docker', ['logs', '--tail', '100', containerId], { encoding: 'utf8' });
  const output = [logs.stdout, logs.stderr].filter(Boolean).join('\n').trim();
  if (!output) {
    console.error(`No container logs available for ${containerId}.`);
    return;
  }
  const tail = output.split(/\r?\n/).slice(-50).join('\n');
  console.error(`Last container logs (${containerId}):\n${tail}`);
}

function parsePublishedPort(output) {
  const line = output.split(/\r?\n/).map((entry) => entry.trim()).find(Boolean);
  if (!line) return null;
  const port = Number.parseInt(line.slice(line.lastIndexOf(':') + 1), 10);
  return Number.isInteger(port) && port > 0 ? port : null;
}

async function waitForHealth(port) {
  const url = `http://127.0.0.1:${port}/api/v1/health`;
  const deadline = Date.now() + healthTimeoutMs;
  let lastFailure = 'no response';

  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (response.status === 200) return true;
      lastFailure = `HTTP ${response.status}`;
      await response.arrayBuffer().catch(() => {});
    } catch (error) {
      lastFailure = error instanceof Error ? error.message : String(error);
    }

    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(1000, remaining)));
  }

  console.error(`pdf-compiler did not become healthy at ${url} within 90s (${lastFailure}).`);
  return false;
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const refresh = argv.includes('--refresh');

  if (refresh && env.CI) {
    console.error('PDF pixel references can only be refreshed locally; refusing to run --refresh under CI.');
    return 1;
  }

  fs.rmSync(artifactDir, { recursive: true, force: true });

  let containerId = null;
  let child = null;
  let cleanedUp = false;

  const stopContainer = () => {
    if (cleanedUp || !containerId) return;
    cleanedUp = true;
    spawnSync('docker', ['rm', '-f', containerId], { encoding: 'utf8' });
  };

  const onSignal = (signal) => {
    if (child && child.exitCode === null) {
      child.kill(signal);
    }
    stopContainer();
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };

  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    const started = spawnSync(
      'docker',
      ['run', '--rm', '-d', '--platform', 'linux/amd64', '-p', '127.0.0.1::80', IMAGE],
      { encoding: 'utf8' },
    );
    if (started.error || started.status !== 0) {
      console.error(`Failed to start the pdf-compiler container (${IMAGE}).`);
      console.error(formatDockerFailure(started));
      return 1;
    }

    containerId = started.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).pop() ?? null;
    if (!containerId) {
      console.error('docker run did not print a container ID.');
      return 1;
    }

    const portResult = spawnSync('docker', ['port', containerId, '80/tcp'], { encoding: 'utf8' });
    if (portResult.error || portResult.status !== 0) {
      console.error(`Failed to determine the published port for container ${containerId}.`);
      console.error(formatDockerFailure(portResult));
      return 1;
    }

    const port = parsePublishedPort(portResult.stdout);
    if (port === null) {
      console.error(`Could not parse the published port from "docker port": ${portResult.stdout.trim()}`);
      return 1;
    }

    if (!(await waitForHealth(port))) {
      printContainerLogs(containerId);
      return 1;
    }

    const childEnv = {
      ...env,
      TZ: 'Europe/Amsterdam',
      HTML_PDF_GEN_URL: `http://127.0.0.1:${port}/api/v1`,
    };
    if (refresh) {
      childEnv.PDF_PIXEL_UPDATE = '1';
    } else {
      delete childEnv.PDF_PIXEL_UPDATE;
    }

    child = spawn(vitestBin, ['run', '--config', 'vitest.config.pdf.mts'], {
      cwd: backendDir,
      stdio: 'inherit',
      env: childEnv,
    });

    const exitCode = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code) => resolve(code ?? 1));
    });
    return exitCode;
  } catch (error) {
    console.error(`[pdf-pixel] ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  } finally {
    stopContainer();
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
