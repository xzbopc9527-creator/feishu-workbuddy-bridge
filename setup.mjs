/**
 * One-time setup script for Feishu Bridge
 * Usage: node setup.mjs <your_app_id> <your_app_secret>
 * 
 * This will:
 *   1. Store credentials
 *   2. Update mcp.json with Feishu MCP
 *   3. Create the startup command
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const appId = process.argv[2];
const appSecret = process.argv[3];

if (!appId || !appSecret) {
  console.error('Usage: node setup.mjs <your_app_id> <your_app_secret>');
  console.error('');
  console.error('Steps:');
  console.error('  1. Go to https://open.feishu.cn/app');
  console.error('  2. Create a self-built app → Enable Bot capability');
  console.error('  3. Enable permissions: im:message, im:message.group_at_msg, im:message.p2p_msg');
  console.error('  4. Add event: im.message.receive_v1 with WebSocket delivery');
  console.error('  5. Publish the app');
  console.error('  6. Copy App ID and App Secret from "凭证与基础信息"');
  console.error('  7. Run this script with those credentials');
  process.exit(1);
}

const bridgeDir = path.join(os.homedir(), '.workbuddy', 'skills', 'feishu-bridge');
const secretsDir = path.join(os.homedir(), '.workbuddy', 'feishu_bridge');
const inboxDir = secretsDir;

// Ensure directories
if (!fs.existsSync(secretsDir)) fs.mkdirSync(secretsDir, { recursive: true });

// 1. Write secrets
const secretsFile = path.join(secretsDir, 'feishu_app_secret');
fs.writeFileSync(secretsFile, appSecret, 'utf8');
fs.chmodSync(secretsFile, 0o600);

// 2. Update mcp.json
const mcpFile = path.join(os.homedir(), '.workbuddy', 'mcp.json');
let mcpConfig = { mcpServers: {} };
if (fs.existsSync(mcpFile)) {
  try { mcpConfig = JSON.parse(fs.readFileSync(mcpFile, 'utf8')); } catch {}
}
mcpConfig.mcpServers['feishu-mcp'] = {
  command: 'npx',
  args: ['-y', '@larksuiteoapi/lark-mcp', 'mcp', '-a', appId, '-s', appSecret],
};
fs.writeFileSync(mcpFile, JSON.stringify(mcpConfig, null, 2), 'utf8');

console.log('');
console.log('=== FEISHU BRIDGE SETUP COMPLETE ===');
console.log('');
console.log(`App ID:     ${appId}`);
console.log(`Secret:     saved to ${secretsFile}`);
console.log(`MCP config: updated in ${mcpFile}`);
console.log('');
console.log('=== TO START THE BRIDGE ===');
console.log(`cd ${bridgeDir}`);
console.log(`FEISHU_APP_ID=${appId} FEISHU_APP_SECRET=${appSecret} node bridge.mjs`);
console.log('');
console.log('=== NEXT STEPS ===');
console.log('1. Start the bridge (command above) — it will connect to Feishu WebSocket');
console.log('2. Restart WorkBuddy to load the Feishu MCP tools');
console.log('3. Tell me "帮我检查飞书消息" when you want to check for new messages');
console.log('');
