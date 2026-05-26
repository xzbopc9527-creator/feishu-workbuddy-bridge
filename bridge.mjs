/**
 * Feishu ↔ WorkBuddy Bridge — Full AI mode
 *
 * Capabilities:
 * - Simple conversations: instant rule-based replies
 * - Feishu API actions (create doc, etc.)
 * - Complex AI tasks: calls WorkBuddy ACP API for full AI response
 *
 * Architecture:
 *   bridge.mjs (WebSocket listener + action executor + ACP client)
 *     ↓ instant replies for simple messages
 *     → Feishu API calls for known actions
 *     → ACP protocol → WorkBuddy AI → reply to Feishu
 */

import * as Lark from '@larksuiteoapi/node-sdk';
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// ─── Config ──────────────────────────────────────────────────────

const APP_ID = process.env.FEISHU_APP_ID;
const APP_SECRET = process.env.FEISHU_APP_SECRET;
const DATA_DIR = path.join(os.homedir(), '.workbuddy', 'feishu_bridge');

// ─── Helpers ─────────────────────────────────────────────────────

function ensureDir(dir) { if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true }); }
const uuid = () => crypto.randomUUID();
ensureDir(DATA_DIR);

const inboxFile = path.join(DATA_DIR, 'inbox.jsonl');
const pendingFile = path.join(DATA_DIR, 'pending.json');
const GATEWAY_HOST = process.env.GATEWAY_HOST || '127.0.0.1';
const GATEWAY_PORT = process.env.GATEWAY_PORT || '';

// ─── Validate ────────────────────────────────────────────────────

if (!APP_ID || !APP_SECRET) {
  console.error('[FATAL] FEISHU_APP_ID and FEISHU_APP_SECRET required');
  process.exit(1);
}

// ─── Feishu SDK setup ────────────────────────────────────────────

const sdkConfig = {
  appId: APP_ID,
  appSecret: APP_SECRET,
  domain: Lark.Domain.Feishu,
  appType: Lark.AppType.SelfBuild,
};

const client = new Lark.Client(sdkConfig);
const wsClient = new Lark.WSClient({ ...sdkConfig, loggerLevel: Lark.LoggerLevel.info });

// ─── Dedup ───────────────────────────────────────────────────────

const seen = new Map();
const SEEN_TTL_MS = 10 * 60 * 1000;

function isDuplicate(messageId) {
  const now = Date.now();
  for (const [k, ts] of seen) { if (now - ts > SEEN_TTL_MS) seen.delete(k); }
  if (!messageId) return false;
  if (seen.has(messageId)) return true;
  seen.set(messageId, now);
  return false;
}

// ─── Feishu API helpers ──────────────────────────────────────────

function getToken() {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({ app_id: APP_ID, app_secret: APP_SECRET });
    const req = https.request({
      hostname: 'open.feishu.cn', port: 443,
      path: '/open-apis/auth/v3/tenant_access_token/internal',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) },
    }, (res) => {
      let buf = ''; res.on('data', c => buf += c);
      res.on('end', () => { try { resolve(JSON.parse(buf)); } catch { resolve(buf); } });
    });
    req.on('error', reject); req.write(data); req.end();
  });
}

async function sendMessage(chatId, text) {
  const tokenRes = await getToken();
  if (tokenRes.code !== 0) throw new Error('Auth failed');
  const payload = { receive_id: chatId, msg_type: 'text', content: JSON.stringify({ text }) };
  const data = JSON.stringify(payload);
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'open.feishu.cn', port: 443,
      path: '/open-apis/im/v1/messages?receive_id_type=chat_id',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tokenRes.tenant_access_token, 'Content-Length': Buffer.byteLength(data) },
    }, (res) => {
      let buf = ''; res.on('data', c => buf += c);
      res.on('end', () => { try { resolve(JSON.parse(buf)); } catch { resolve(buf); } });
    });
    req.on('error', reject); req.write(data); req.end();
  });
}

// ─── Image download from Feishu ─────────────────────────────────

async function downloadImage(messageId, imageKey) {
  const tokenRes = await getToken();
  if (tokenRes.code !== 0) throw new Error('Auth failed');
  const imgDir = path.join(DATA_DIR, 'images');
  ensureDir(imgDir);
  const imgPath = path.join(imgDir, `${imageKey}.jpg`);
  return new Promise((resolve, reject) => {
    const req = https.request({
      hostname: 'open.feishu.cn', port: 443,
      path: `/open-apis/im/v1/messages/${messageId}/resources/${imageKey}?type=image`,
      method: 'GET',
      headers: { 'Authorization': 'Bearer ' + tokenRes.tenant_access_token },
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        fs.writeFileSync(imgPath, Buffer.concat(chunks));
        resolve(imgPath);
      });
    });
    req.on('error', reject);
    req.end();
  });
}

// ─── ACP Client via subprocess ───────────────────────────────────

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CALLER_SCRIPT = resolve(__dirname, 'acp-caller.cjs');

async function askWorkBuddy(message, imagePath) {
  const args = imagePath ? [CALLER_SCRIPT, message, imagePath] : [CALLER_SCRIPT, message];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, HTTP_PROXY: undefined, HTTPS_PROXY: undefined },
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (data) => { stdout += data.toString(); });
    child.stderr.on('data', (data) => { stderr += data.toString(); });

    const timeout = setTimeout(() => {
      child.kill();
      resolve('(处理超时，请稍后再试)');
    }, 120000);

    child.on('close', (code) => {
      clearTimeout(timeout);
      if (code === 0 && stdout.trim()) {
        resolve(stdout.trim());
      } else if (stdout.trim()) {
        resolve(stdout.trim());
      } else {
        resolve('(处理完成)');
      }
    });

    child.on('error', () => {
      clearTimeout(timeout);
      resolve('抱歉，AI 暂时不可用');
    });
  });
}

// ─── Save to inbox ───────────────────────────────────────────────

function saveToInbox(chatId, text, messageId, chatType, mentions, status, replyText) {
  const entry = {
    id: uuid(), messageId, chatId, chatType, text,
    mentions: mentions || [],
    receivedAt: new Date().toISOString(),
    status, // 'replied_instant' | 'action_taken' | 'pending_workbuddy'
    replyText,
  };
  fs.appendFileSync(inboxFile, JSON.stringify(entry) + '\n', 'utf8');
}

// ─── Save pending request for WorkBuddy ──────────────────────────

function savePending(chatId, text, messageId, chatType) {
  const entry = { id: uuid(), messageId, chatId, chatType, text, receivedAt: new Date().toISOString() };
  fs.writeFileSync(pendingFile, JSON.stringify(entry, null, 2), 'utf8');
  console.log(`[PENDING] Saved for WorkBuddy: "${text.slice(0, 60)}..."`);
  return entry;
}

// ─── Feishu API actions ──────────────────────────────────────────

async function createFeishuDoc(title, chatId) {
  try {
    const tokenRes = await getToken();
    const payload = { title: title || '未命名文档' };
    const data = JSON.stringify(payload);
    const result = await new Promise((resolve, reject) => {
      const req = https.request({
        hostname: 'open.feishu.cn', port: 443,
        path: '/open-apis/docx/v1/documents',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tokenRes.tenant_access_token, 'Content-Length': Buffer.byteLength(data) },
      }, (res) => {
        let buf = ''; res.on('data', c => buf += c);
        res.on('end', () => { try { resolve(JSON.parse(buf)); } catch { resolve(buf); } });
      });
      req.on('error', reject); req.write(data); req.end();
    });
    if (result.code === 0) {
      const docId = result.data?.document?.document_id;
      const url = `https://bytedance.feishu.cn/docx/${docId}`;
      return { success: true, url, docId };
    }
    return { success: false, error: result.msg };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

// ─── Intent detection & action dispatch ─────────────────────────

async function handleMessage(text, chatId, messageId, chatType, mentions, imagePath) {
  const t = text.trim().toLowerCase();

  // ─── Simple replies (instant) ──────────────────────────────────

  if (/^(你好|哈喽|hello|hi|你好呀|您好|hey)\b/.test(t)) {
    const reply = '你好！我是码奇（WorkBuddy），一个 AI 助手。有什么可以帮你的吗？';
    await sendMessage(chatId, reply);
    saveToInbox(chatId, text, messageId, chatType, mentions, 'replied_instant', reply);
    return;
  }

  if (/你是谁|你叫什么/i.test(t)) {
    const reply = '我是码奇，一个 AI 助手。我可以帮你处理飞书消息、生成文档、分析信息、搜索内容等等。有什么需求尽管说！';
    await sendMessage(chatId, reply);
    saveToInbox(chatId, text, messageId, chatType, mentions, 'replied_instant', reply);
    return;
  }

  if (/你能做什么|你可以干什么|你有什么能力/i.test(t)) {
    const reply = '我能帮你：\n📝 生成飞书文档\n📊 数据分析和整理\n📄 信息检索和总结\n💬 智能对话\n🔍 搜索信息\n试试跟我说具体需求吧！';
    await sendMessage(chatId, reply);
    saveToInbox(chatId, text, messageId, chatType, mentions, 'replied_instant', reply);
    return;
  }

  if (/谢谢|感谢/i.test(t)) {
    await sendMessage(chatId, '不客气！随时找我 😊');
    saveToInbox(chatId, text, messageId, chatType, mentions, 'replied_instant', '不客气');
    return;
  }

  // ─── Complex actions (bridge handles via Feishu API) ──────────

  // Generate / create document
  const docMatch = t.match(/生成|创建|新建|建立.*(文档|doc|文件)/i);
  if (docMatch) {
    await sendMessage(chatId, '📄 正在为你创建空白文档...');
    const titleMatch = text.match(/(?:标题|名叫|名为?)[""「」【】『』《》]?(.+?)[""」】』》]?$/i);
    const title = titleMatch ? titleMatch[1].trim() : undefined;
    const result = await createFeishuDoc(title, chatId);
    if (result.success) {
      await sendMessage(chatId, `✅ 文档已创建！\n标题: ${title || '未命名'}\n链接: ${result.url}`);
    } else {
      await sendMessage(chatId, `❌ 创建文档失败：${result.error}。我帮你记录下来，稍后处理。`);
      savePending(chatId, text, messageId, chatType);
    }
    saveToInbox(chatId, text, messageId, chatType, mentions, 'action_taken', '');
    return;
  }

  // ─── Complex / unknown → call WorkBuddy AI via ACP ───────────

  // Any complex task → send to WorkBuddy AI via ACP
  await sendMessage(chatId, '🤔 正在思考，请稍候...');

  try {
    const aiReply = await askWorkBuddy(text, imagePath);
    const trimmed = aiReply.trim();
    if (trimmed) {
      // Send AI reply in chunks (max 3 messages for long replies)
      await sendMessage(chatId, trimmed.slice(0, 1500));
      if (trimmed.length > 1500) {
        await sendMessage(chatId, trimmed.slice(1500, 3000));
      }
    } else {
      await sendMessage(chatId, '处理完成！有什么需要继续的吗？');
    }
    saveToInbox(chatId, text, messageId, chatType, mentions, 'acp_replied', trimmed.slice(0, 100));
    console.log(`[ACP] Replied to ${chatId}`);
  } catch (e) {
    console.error('[ACP] Error:', e.message);
    await sendMessage(chatId, '抱歉，AI 处理暂时不可用。你可以稍后再试。');
    saveToInbox(chatId, text, messageId, chatType, mentions, 'acp_failed', e.message);
  }
}

// ─── Group chat intelligence ─────────────────────────────────────

function shouldRespondInGroup(text, mentions) {
  if (mentions && mentions.length > 0) return true;
  if (/[？?]$/.test(text)) return true;
  const verbs = ['帮', '麻烦', '请', '能否', '可以', '解释', '看看', '排查', '分析', '总结', '查', '写', '做'];
  if (verbs.some(k => text.includes(k))) return true;
  return false;
}

// ─── Message handler ─────────────────────────────────────────────

const dispatcher = new Lark.EventDispatcher({}).register({
  'im.message.receive_v1': async (data) => {
    try {
      const { message } = data;
      const chatId = message?.chat_id;
      if (!chatId) return;

      if (isDuplicate(message?.message_id)) return;

      const msgType = message?.message_type;
      if (!msgType || !message?.content) return;

      const chatType = message?.chat_type || 'p2p';
      const mentions = Array.isArray(message?.mentions) ? message.mentions : [];
      let text = '';
      let imagePath = '';

      if (msgType === 'text') {
        text = (JSON.parse(message.content)?.text || '').trim();
        if (!text) return;
      } else if (msgType === 'image') {
        const content = JSON.parse(message.content);
        const imageKey = content?.image_key;
        if (!imageKey) return;
        try {
          imagePath = await downloadImage(message.message_id, imageKey);
          var imgSize = fs.statSync(imagePath).size;
          var imgSizeKb = (imgSize / 1024).toFixed(1);
          text = `用户发来一张图片 (${imgSizeKb}KB)。请识别图片内容并回复用户。`;
          console.log(`[IMG] Downloaded ${imageKey} (${imgSizeKb}KB) -> ${imagePath}`);
        } catch (e) {
          console.error('[IMG] Download failed:', e.message);
          await sendMessage(chatId, '抱歉，图片下载失败了，请重试');
          return;
        }
      } else {
        return; // ignore other message types
      }

      // Group chat: only respond when @-mentioned
      if (chatType === 'group') {
        text = text.replace(/@_user_\d+\s*/g, '').trim();
        if (!text || !shouldRespondInGroup(text, mentions)) return;
      }

      console.log(`[MSG] ${chatType}/${msgType} from ${chatId}: "${text.slice(0, 80)}..."`);
      await handleMessage(text, chatId, message.message_id, chatType, mentions, imagePath);

    } catch (e) {
      console.error('[ERROR] message handler:', e);
      try {
        await sendMessage(data?.message?.chat_id, '抱歉，我遇到了一个错误，请稍后再试。');
      } catch {}
    }
  },
});

// ─── Start ───────────────────────────────────────────────────────

console.log(`[OK] Feishu Bridge started (appId=${APP_ID}) — Hybrid intelligent mode`);
console.log(`[OK] Pending queue: ${pendingFile}`);
wsClient.start({ eventDispatcher: dispatcher });
