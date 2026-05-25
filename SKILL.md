---
name: feishu-bridge
description: "将 WorkBuddy 接入飞书。扫码创建应用，自动配置，在飞书里直接与 WorkBuddy 对话。支持私聊、群聊 @、完整 AI 能力。"
---

# Feishu ↔ WorkBuddy Bridge

> 将 WorkBuddy AI 接入飞书，在飞书里直接与 AI 助手对话。

## 功能

- 💬 在飞书私聊或群聊 @机器人 直接与 WorkBuddy 对话
- 🤖 完整 AI 能力（写作、分析、搜索、翻译、编程等）
- ⚡ 实时回复，无需轮询
- 🔄 独立 Bot，不影响现有飞书机器人
- 📦 支持扫码一键创建飞书应用

## 架构

```
飞书用户 → @机器人发消息
  → 飞书云 ←WebSocket→ bridge.mjs (本地)
      → spawn acp-caller.cjs (子进程，端口自动发现)
          → ACP → WorkBuddy Code HTTP Server → AI 回复
      ← stdout 读取回复
  → 飞书 API 发送回复
```

## 快速开始

### 前提条件
- Node.js >= 20
- WorkBuddy 已安装并登录
- 飞书 App

### 1. 安装依赖

```bash
cd ~/.workbuddy/skills/feishu-bridge
npm install
```

### 2. 创建飞书应用

**方式 A：扫码自动创建（推荐）**

```bash
node install.mjs
```
终端会显示二维码，用飞书 App 扫码即可自动创建应用并获取凭证。

**方式 B：手动创建**

1. 打开 [https://open.feishu.cn/app](https://open.feishu.cn/app)
2. 创建企业自建应用 → 开启「机器人」能力
3. 添加权限：`im:message`、`im:message.group_at_msg`、`im:message.p2p_msg`
4. 添加事件：`im.message.receive_v1` → 交付方式选 **WebSocket 长连接**
5. 发布应用
6. 复制 App ID 和 App Secret

```bash
node setup.mjs <APP_ID> <APP_SECRET>
```

### 3. 启动桥接

```bash
export FEISHU_APP_ID=<你的 App ID>
export FEISHU_APP_SECRET=<你的 App Secret>

# 启动桥接（acp-caller 会自动发现 ACP 端口，无需设置 GATEWAY_PORT）
node bridge.mjs
```

启动后即可在飞书中与机器人对话。

## 配置

### 环境变量

| 变量 | 必填 | 说明 |
|------|:---:|------|
| `FEISHU_APP_ID` | ✅ | 飞书应用 App ID |
| `FEISHU_APP_SECRET` | ✅ | 飞书应用 App Secret |
| `GATEWAY_PORT` | ❌ | ACP 端口，不设置时 acp-caller 自动扫描 62000-65000 发现 |

### MCP 配置（可选）

让 WorkBuddy 能主动操作飞书（如发送消息、读取文档），需配置 `~/.workbuddy/mcp.json`：

```json
{
  "mcpServers": {
    "feishu-mcp": {
      "command": "npx",
      "args": [
        "-y",
        "@larksuiteoapi/lark-mcp",
        "mcp",
        "-a", "YOUR_APP_ID",
        "-s", "YOUR_APP_SECRET"
      ]
    }
  }
}
```

## 文件结构

```
feishu-bridge/
├── bridge.mjs        # 主桥接 — WebSocket 监听 + 子进程 AI 调用
├── acp-caller.cjs    # ACP 调用器（子进程）
├── install.mjs       # 扫码一键安装
├── setup.mjs         # 手动配置
├── start-all.mjs     # 一键启动桥接
├── package.json      # 依赖配置
├── SKILL.md          # 本文件
└── README.md         # 项目说明
```
