/**
 * Wrapper that starts both bridge.mjs and auto-respond.mjs
 * with the correct proxy and environment variables.
 * 
 * Usage: node start-all.mjs
 */

import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { homedir } from 'node:os';

const BASE = resolve(homedir(), '.workbuddy', 'skills', 'feishu-bridge');
const NODE = 'D:/Node.js/node.exe';
const PROXY = 'http://127.0.0.1:4780';

// Proxy settings — only set if not already configured
const envOverrides = {};
if (!process.env.HTTP_PROXY) envOverrides.HTTP_PROXY = PROXY;
if (!process.env.HTTPS_PROXY) envOverrides.HTTPS_PROXY = PROXY;

if (!process.env.FEISHU_APP_ID || !process.env.FEISHU_APP_SECRET) {
  console.error('[FATAL] FEISHU_APP_ID and FEISHU_APP_SECRET are required.');
  console.error('Set them as environment variables before running this script.');
  console.error('Example: FEISHU_APP_ID=xxx FEISHU_APP_SECRET=xxx node start-all.mjs');
  process.exit(1);
}

const ENV = {
  ...process.env,
  ...envOverrides,
};

function startProcess(name, script) {
  const proc = spawn(NODE, [resolve(BASE, script)], {
    cwd: BASE,
    env: ENV,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });

  proc.stdout.on('data', (data) => {
    console.log(`[${name}] ${data.toString().trim()}`);
  });

  proc.stderr.on('data', (data) => {
    console.error(`[${name}] ${data.toString().trim()}`);
  });

  proc.on('error', (err) => console.error(`[${name}] Failed:`, err.message));
  proc.on('exit', (code) => console.log(`[${name}] Exited with code ${code}`));

  return proc;
}

console.log('Starting Feishu services...\n');

const bridge = startProcess('BRIDGE', 'bridge.mjs');
const responder = startProcess('AUTO', 'auto-respond.mjs');

console.log('Bridge PID:', bridge.pid);
console.log('Auto-Responder PID:', responder.pid);

// Prevent the parent from waiting
process.on('SIGINT', () => {
  bridge.kill();
  responder.kill();
  process.exit();
});

process.on('SIGHUP', () => {});
