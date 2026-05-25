#!/usr/bin/env node

/**
 * Feishu Bridge — 一键安装脚本
 * 
 * 用法:
 *   node install.mjs
 * 
 * 流程:
 *   1. 检查环境 (Node.js >= 20)
 *   2. 引导用户扫码创建飞书应用 (用 lark-channel-bridge 的扫码向导)
 *   3. 自动读取凭证
 *   4. 配置 WorkBuddy MCP
 *   5. 完成
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';

const BRIDGE_DIR = path.join(os.homedir(), '.workbuddy', 'skills', 'feishu-bridge');
const SECRETS_DIR = path.join(os.homedir(), '.workbuddy', 'feishu_bridge');
const MCP_FILE = path.join(os.homedir(), '.workbuddy', 'mcp.json');
const BRIDGE_LOG = path.join(SECRETS_DIR, 'bridge.log');

// ─── ANSI colors ────────────────────────────────────────────────
const C = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  cyan: '\x1b[36m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
};

function println(s = '') { console.log(s); }
function info(s) { println(`  ${C.cyan}ℹ${C.reset} ${s}`); }
function success(s) { println(`  ${C.green}✓${C.reset} ${s}`); }
function warn(s) { println(`  ${C.yellow}⚠${C.reset} ${s}`); }
function err(s) { println(`  ${C.red}✗${C.reset} ${s}`); }
function title(s) { println(`\n${C.bold}${s}${C.reset}`); }

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

// ─── Step 1: Check environment ──────────────────────────────────

function checkEnvironment() {
  title('步骤 1/5: 检查环境');

  // Node.js version
  const nodeVer = process.version;
  const major = parseInt(nodeVer.slice(1));
  if (major < 20) {
    err(`Node.js 版本过低: ${nodeVer}，需要 >= 20`);
    println('  请升级 Node.js: https://nodejs.org/');
    process.exit(1);
  }
  success(`Node.js ${nodeVer}`);

  // Check if npm/npx available
  try {
    execSync('npx --version', { stdio: 'pipe' });
    success('npx 可用');
  } catch {
    err('npx 不可用，请确保 npm 已正确安装');
    process.exit(1);
  }

  return true;
}

// ─── Step 2: QR code wizard ─────────────────────────────────────

function runQRWizard() {
  title('步骤 2/5: 创建飞书应用');
  println('');
  println(`  ${C.bold}需要扫码创建一个飞书机器人应用。${C.reset}`);
  println(`  用飞书 App 扫描下方二维码即可自动创建。`);
  println(`  创建后，凭证会自动保存到 ~/.lark-channel/config.json`);
  println('');
  println(`  ${C.dim}按回车键开始扫码向导...${C.reset}`);

  // Wait for user to press enter (WorkBuddy will handle this)
  // Actually, let's just run the command directly
  println('  运行扫码向导...\n');

  try {
    execSync('npx -y lark-channel-bridge@latest run', {
      cwd: os.homedir(),
      stdio: 'inherit',
      timeout: 120000, // 2 minutes
    });
    success('扫码向导完成');
    return true;
  } catch (e) {
    // User might have just exited the wizard, check if config exists
    warn('扫码向导退出（或未完成），继续尝试读取已有配置...');
    return false;
  }
}

// ─── Step 3: Load credentials ───────────────────────────────────

function loadCredentials() {
  title('步骤 3/5: 读取凭证');

  // Try multiple config locations
  const configPaths = [
    path.join(os.homedir(), '.lark-channel', 'config.json'),
    path.join(os.homedir(), '.clawdbot', 'clawdbot.json'),
    path.join(SECRETS_DIR, 'feishu_app_secret'),
  ];

  let appId = '';
  let appSecret = '';

  // Try lark-channel-bridge config (best path)
  const larkConfig = path.join(os.homedir(), '.lark-channel', 'config.json');
  if (fs.existsSync(larkConfig)) {
    try {
      const cfg = JSON.parse(fs.readFileSync(larkConfig, 'utf8'));
      appId = cfg.appId || '';
      appSecret = cfg.appSecret || '';
      if (appId && appSecret) {
        success(`从 ~/.lark-channel/config.json 读取凭证成功`);
        return { appId, appSecret };
      }
    } catch {}
  }

  // Try reading from secrets dir
  const secretsFile = path.join(SECRETS_DIR, 'feishu_app_secret');
  if (fs.existsSync(secretsFile)) {
    appSecret = fs.readFileSync(secretsFile, 'utf8').trim();
  }

  // Prompt user if not found
  if (!appId || !appSecret) {
    warn('未找到已有凭证');
    println('');
    println(`  ${C.bold}请手动输入飞书应用的凭证：${C.reset}`);
    println(`  (可以在 https://open.feishu.cn/app 查看)`);
    println('');

    // For non-interactive mode, we'll show a prompt
    return null;
  }

  return { appId, appSecret };
}

// ─── Step 4: Configure MCP ──────────────────────────────────────

function configureMCP(appId, appSecret) {
  title('步骤 4/5: 配置 WorkBuddy MCP');

  ensureDir(SECRETS_DIR);

  // Save credentials
  fs.writeFileSync(path.join(SECRETS_DIR, 'feishu_app_secret'), appSecret, 'utf8');
  try { fs.chmodSync(path.join(SECRETS_DIR, 'feishu_app_secret'), 0o600); } catch {}

  // Update mcp.json
  let mcpConfig = { mcpServers: {} };
  if (fs.existsSync(MCP_FILE)) {
    try { mcpConfig = JSON.parse(fs.readFileSync(MCP_FILE, 'utf8')); } catch {}
  }

  mcpConfig.mcpServers['feishu-mcp'] = {
    command: 'npx',
    args: ['-y', '@larksuiteoapi/lark-mcp', 'mcp', '-a', appId, '-s', appSecret],
  };

  fs.writeFileSync(MCP_FILE, JSON.stringify(mcpConfig, null, 2), 'utf8');
  success(`MCP 配置已写入 ${MCP_FILE}`);
  success(`凭证已保存到 ${SECRETS_DIR}`);
}

// ─── Step 5: Done ───────────────────────────────────────────────

function showSummary(appId) {
  title('步骤 5/5: ✅ 配置完成！');
  println('');
  println(`  ${C.bold}飞书桥接已准备就绪！${C.reset}`);
  println('');
  println(`  App ID:     ${C.green}${appId}${C.reset}`);
  println('');
  println(`  ${C.cyan}启动桥接（在前台运行）：${C.reset}`);
  println(`    cd ${BRIDGE_DIR}`);
  println(`    FEISHU_APP_ID=${appId} node bridge.mjs`);
  println('');
  println(`  ${C.cyan}启动桥接（后台守护）：${C.reset}`);
  println(`    cd ${BRIDGE_DIR}`);
  println(`    nohup node bridge.mjs > ${BRIDGE_LOG} 2>&1 &`);
  println('');
  println(`  ${C.cyan}检查新消息：${C.reset}`);
  println(`    node process-messages.mjs`);
  println('');
  println(`  ${C.dim}提示：配置完记得重启 WorkBuddy 以加载 Feishu MCP 工具${C.reset}`);
  println('');
  println(`  ${C.yellow}然后告诉我 "检查飞书消息" 我就能处理啦！${C.reset}`);
  println('');
}

// ─── Interactive credential gathering ───────────────────────────

async function promptForCredentials() {
  // We can't do stdin in this context, so we'll write a helper
  title('需要手动输入凭证');

  println('  请按以下步骤操作：');
  println('');
  println(`  1. 打开 ${C.cyan}https://open.feishu.cn/app${C.reset}`);
  println(`  2. 创建企业自建应用 → 开启「机器人」能力`);
  println(`  3. 在「凭证与基础信息」中查看 App ID 和 App Secret`);
  println(`  4. 添加事件 → im.message.receive_v1 → 选择 WebSocket`);
  println(`  5. 发布应用`);
  println(`  6. 告诉我 App ID 和 App Secret 即可`);
  println('');

  return null;
}

// ─── Main flow ──────────────────────────────────────────────────

async function main() {
  println('');
  println(`╔══════════════════════════════════════════╗`);
  println(`║   ${C.bold}飞书 ↔ WorkBuddy 桥接 一键安装${C.reset}   ║`);
  println(`╚══════════════════════════════════════════╝`);
  println('');

  checkEnvironment();

  // Try QR wizard for lark-channel-bridge
  runQRWizard();

  // Try to load credentials
  let creds = loadCredentials();

  if (!creds) {
    await promptForCredentials();
    println('');
    warn('请提供 App ID 和 App Secret 后再运行 setup.mjs');
    println('');
    println(`  直接运行：node ${path.join(BRIDGE_DIR, 'setup.mjs')} <AppID> <AppSecret>`);
    println('');
    process.exit(0);
  }

  // Configure MCP
  configureMCP(creds.appId, creds.appSecret);

  // Show summary
  showSummary(creds.appId);
}

main().catch(e => {
  err(`安装失败: ${e.message}`);
  process.exit(1);
});
