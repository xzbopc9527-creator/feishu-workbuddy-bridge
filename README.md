# Feishu ↔ WorkBuddy Bridge

> 将 WorkBuddy AI 接入飞书，在飞书里直接与 AI 助手对话。

## 功能

- 💬 **飞书 ↔ WorkBuddy 双向对话** — 在飞书私聊或群聊 @机器人 直接与 WorkBuddy 对话
- 🤖 **完整 AI 能力** — 写作、分析、搜索、翻译、编程等，直接调用 WorkBuddy Gateway
- 🚀 **Zero-config** — `acp-caller.cjs` 自动发现 WorkBuddy ACP 端口（扫描 62000-65000），无需手动配置端口
- 🔄 **独立 Bot** — 不影响现有飞书机器人（如 Claude Code）
- 📦 **零配置扫码** — 支持扫码自动创建飞书应用

## 架构

```
飞书用户 → @机器人发消息
  → 飞书云 ←WebSocket 长连接→ bridge.mjs (本地)
      → spawn acp-caller.cjs (子进程，端口自动发现)
          → ACP 协议 → WorkBuddy Code HTTP Server → AI 处理
      ← stdout 读取回复
  → 飞书 API 发送回复到群聊/私聊
```

## 快速开始

### 前置要求

- Node.js >= 20
- [WorkBuddy](https://workbuddy.cn/) 已安装并登录
- 飞书 App（用于扫码）

### 一键安装

```bash
# 1. 克隆仓库
git clone https://github.com/你的用户名/feishu-workbuddy-bridge.git
cd feishu-workbuddy-bridge

# 2. 安装依赖
npm install

# 3. 扫码创建飞书应用（或手动配置）
node install.mjs
```

### 手动配置

如果扫码不成功，可以手动创建飞书应用：

1. 打开 [飞书开放平台](https://open.feishu.cn/app)
2. 创建企业自建应用 → 开启「机器人」能力
3. 添加权限：`im:message`、`im:message.group_at_msg`、`im:message.p2p_msg`
4. 添加事件：`im.message.receive_v1` → 交付方式选 **WebSocket 长连接**
5. 发布应用
6. 复制 **App ID** 和 **App Secret**

```bash
node setup.mjs <APP_ID> <APP_SECRET>
```

### 启动桥接

```bash
# 启动桥接（acp-caller 会自动发现 ACP 端口，无需额外配置）
node bridge.mjs
```

> 💡 如果 WorkBuddy 不在默认路径或端口，acp-caller 会自动扫描 62000-65000 端口发现 ACP 服务，无需手动设置 `GATEWAY_PORT`。

## 命令

| 命令 | 说明 |
|------|------|
| `npm start` | 启动桥接（前台运行） |
| `node install.mjs` | 扫码安装向导 |
| `node setup.mjs <id> <secret>` | 手动配置凭证 |

## 与 WorkBuddy MCP 配合

项目还包含 WorkBuddy 的 MCP 配置（`~/.workbuddy/mcp.json`），让 WorkBuddy 能主动操作飞书（发消息、读文档等）。

```json
{
  "mcpServers": {
    "feishu-mcp": {
      "command": "npx",
      "args": ["-y", "@larksuiteoapi/lark-mcp", "mcp", "-a", "YOUR_APP_ID", "-s", "YOUR_APP_SECRET"]
    }
  }
}
```

## 文件说明

| 文件 | 说明 |
|------|------|
| `bridge.mjs` | 主桥接脚本 — 监听飞书 WebSocket，spawn 子进程调用 AI |
| `acp-caller.cjs` | 子进程 — 通过 ACP 协议调用 WorkBuddy AI |
| `install.mjs` | 扫码安装向导 |
| `setup.mjs` | 手动配置脚本 |
| `start-all.mjs` | 一键启动桥接 + 自动回复 |

## 截图

_（添加你的截图）_

## License

MIT
