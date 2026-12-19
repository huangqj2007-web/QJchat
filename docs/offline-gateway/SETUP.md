# QJchat 独立离线 AI 容灾网关部署指南

本目录存放与 `QJchat` 配套的 Cloudflare Worker 离线容灾网关源码（`worker.js`）与 D1 建表脚本（`schema.sql`）。所有敏感配置均通过 Cloudflare Secrets 注入，仓库中不含任何个人域名、数据库 ID 或 API 密钥。

## 1. 准备工作目录与配置文件

建议将本目录单独复制到独立部署目录，或直接在当前目录将 `wrangler.jsonc.example` 复制为 `wrangler.jsonc`（注意不要将含真实 `database_id` 的 `wrangler.jsonc` 提交至公开仓库）。

## 2. 创建并初始化 Cloudflare D1 数据库

```powershell
npx wrangler d1 create qjchat-offline-db
```

将命令行输出的 `database_id` 填入 `wrangler.jsonc`，然后初始化表结构：

```powershell
npx wrangler d1 execute qjchat-offline-db --remote --file=schema.sql
```

也可在 Cloudflare 控制台进入该 Worker 的 **Settings → Bindings → Add → D1 database**，将变量名设为 `OFFLINE_DB` 并绑定 `qjchat-offline-db`。

## 3. 配置 Cloudflare Worker Secrets（加密环境变量）

在 **Settings → Variables and Secrets** 中添加以下 5 个 **Secret**：

| 变量名 | 说明 |
| :--- | :--- |
| `OPEN_WEBUI_ORIGIN` | 本地 Open WebUI 隧道域名（例如 `https://ai.example.com`） |
| `CLOUD_LLM_PROVIDERS` | JSON 数组，配置 DeepSeek、MiMo、中转站等 OpenAI 兼容接口 |
| `OFFLINE_AUTH_EMAIL` | 主机离线时允许登录云端模式的邮箱 |
| `OFFLINE_AUTH_PASSWORD` | 主机离线时允许登录云端模式的密码 |
| `OFFLINE_JWT_SECRET` | 随机长字符串，用于签发云端离线 JWT |

### `CLOUD_LLM_PROVIDERS` 示例

```json
[
  {
    "id": "deepseek",
    "name": "DeepSeek",
    "baseUrl": "https://api.deepseek.com/v1",
    "apiKey": "sk-your-deepseek-key",
    "models": [
      { "id": "deepseek-chat", "name": "DeepSeek V3" },
      { "id": "deepseek-reasoner", "name": "DeepSeek R1" }
    ]
  },
  {
    "id": "relay",
    "name": "OpenAI Compatible Relay",
    "baseUrl": "https://relay.example.com/v1",
    "apiKey": "sk-your-relay-key",
    "models": [
      { "id": "gemini-2.5-pro", "name": "Gemini 2.5 Pro" }
    ]
  }
]
```

## 4. 部署上线

```powershell
npx wrangler deploy
```

部署完成后，在 Cloudflare 控制台绑定自定义域名（例如 `https://api.example.com`），并将：
- QJchat 网页端 Worker 的 `OPEN_WEBUI_ORIGIN` 指向该域名；
- QJchat Windows 桌面端 / Android 客户端的「后端服务器地址」设为该域名。
