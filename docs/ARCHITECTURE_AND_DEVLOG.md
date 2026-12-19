# QJchat 多端 AI 架构方案、Open WebUI 统一记忆体系与开发记录

> 本文档整理了 QJchat 项目的完整技术架构、Open WebUI 多端记忆与离线容灾同步方案，以及从前端重构到跨端客户端（Web / Windows / Android）落地的核心开发记录。所有域名、账号与密钥均已脱敏为通用占位符，便于日后复现、迁移（如迁移至 24/7 家用 NAS）或二次开发。

## 一、整体多端自托管 AI 生态架构

整套方案围绕 **“本地算力/数据主权 + Cloudflare 边缘接入 + 多端原生体验 + 离线不中断”** 四个目标设计，无需 VPN 即可在电脑、手机与浏览器间无缝切换。

```mermaid
flowchart LR
  subgraph Clients["多端客户端（QJchat）"]
    Web["Web 网页端\n(Cloudflare Workers Static Assets)"]
    Win["Windows 桌面端\n(Tauri v2 + NSIS 安装包)"]
    And["Android 手机端\n(Tauri v2 ARM64 APK)"]
  end

  subgraph Edge["Cloudflare 边缘层"]
    GW["独立离线容灾网关\n(Worker + D1: OFFLINE_DB)"]
    CF["Cloudflare Zero Trust Tunnel\n(cloudflared)"]
  end

  subgraph Home["本地主机 / 24/7 NAS"]
    OW["Open WebUI (0.14.2)\n本地端口 8080 + 独立 DATA_DIR"]
  end

  subgraph CloudLLM["云端备用大模型 (OpenAI 兼容)"]
    LLM["DeepSeek / MiMo / 中转 API"]
  end

  Web --> GW
  Win --> GW
  And --> GW
  GW -- "主机在线：透明反向代理\n+ 异步快照写入 D1" --> CF
  CF --> OW
  GW -- "主机离线：自动降级\n读取 D1 快照 & 暂存新对话/记忆" --> LLM
```

### 核心组件分工

| 组件 | 部署形态 | 职责 |
| :--- | :--- | :--- |
| **Open WebUI (`0.14.2`)** | 本地 Windows 主机或未来 24/7 NAS（如 fnOS） | 统一事实源：保存完整历史对话、白盒记忆、知识库文件、项目文件夹、多模型接口与用户偏好。 |
| **Cloudflare Zero Trust Tunnel** | 本地 `cloudflared` 常驻服务 | 无公网 IP / 无 VPN 安全暴露本地 `8080` 端口至 `https://ai.example.com`。 |
| **离线容灾网关 (`docs/offline-gateway/`)** | Cloudflare Worker + D1 (`OFFLINE_DB`) | 统一 API 入口（`https://api.example.com`）。主机在线时透明代理并异步做快照；主机离线时自动切至云端大模型继续服务，并在主机恢复在线后自动回流同步。 |
| **QJchat Web** | Cloudflare Workers Static Assets (`wrangler.jsonc` + `cloudflare-worker/web-entry.js`) | 托管 `dist/` 静态资源，并将 `/api/*` 与 `/openai/*` 代理至上游网关（`OPEN_WEBUI_ORIGIN`）。 |
| **QJchat 桌面端 / 手机端** | Tauri v2 (`src-tauri/`) + GitHub Actions 自动构建 | 提供原生窗口、离线自动重登、无 CORS/CSRF 阻碍的直连请求、Android 状态栏安全区与手势交互。 |

---

## 二、Open WebUI 多端统一记忆与离线同步方案

### 1. 多端数据统一层
- **白盒记忆（White-box Memory）**：前端通过 `MemoryProvider` 抽象对接 Open WebUI 原生 `/api/v1/memories/` 接口，支持随时查看、编辑、删除、开关注入以及一键导出 `.json` / `.md`。对话时自动将开启状态下的记忆片段注入系统提示词，确保手机、电脑、网页共享同一份个人背景。
- **跨端偏好云同步**：将工具栏插件定义、分模型思考强度、界面缩放与 TTS 偏好统一持久化到 Open WebUI 的 `user.settings.ui.qjchat` 字段下，换设备登录即同步（刻意排除本地服务器地址，避免多环境互串）。

### 2. 在线快照机制（主机开机时）
当请求经由离线网关透明转发至 Open WebUI 且返回成功时，网关利用 Cloudflare Workers 的 `ctx.waitUntil()` 在后台异步更新 D1 数据库，不拖慢主请求延迟：
- **记忆快照**：同步最新全量记忆列表到 `kv_snapshots`（`key = 'memories'`）。
- **设置快照**：缓存用户设置与模型偏好。
- **历史对话缓存**：缓存最近对话列表（`recent_chats`）、置顶对话（`pinned_chats`）以及最近 8 条热门对话的完整消息体（`chat_cache:<id>`），保证电脑关机后手机仍可翻看近期上下文。
- **凭证摘要缓存**：对有效登录态的 Bearer Token 做哈希快照，供离线降级瞬间无缝承接已有会话。

### 3. 离线降级与回流同步（主机关机 ↔ 重新开机）
当本地主机关机或隧道断开（上游返回 `502/503/504/52x/530` 或超时）时：
1. **自动切换云端模式**：网关在响应头写入 `X-QJchat-Mode: cloud-fallback` 与 `X-QJchat-Pending-Sync`，前端顶部弹出暖琥珀色状态条，并自动刷新模型列表为 `CLOUD_LLM_PROVIDERS` 中配置的云端模型（如 DeepSeek、MiMo、中转站模型）。
2. **离线记忆读写与对话暂存**：
   - 离线期间读取记忆时，返回 D1 中最新快照并合并离线新增/修改/删除队列（`pending_memories`）。
   - 离线期间的新对话实时写入 D1 的 `offline_chats` 表（`synced = 0`），并立即可在历史列表顶部查看与续聊。
3. **主机开机自动回流（防重复并发设计）**：
   - 主机恢复在线后，客户端与网关会自动触发离线数据回写至 Open WebUI。
   - 为防止前端并行请求 `GET /api/v1/chats/list` 和 `GET /api/v1/memories/` 同时触发两次同步导致重复记录，网关采用**三层防重保护**：
     1. **D1 原子行锁**：每条待同步对话先执行 `UPDATE offline_chats SET synced = 2 WHERE id = ? AND synced = 0`，仅当 `meta.changes === 1` 时才向 Open WebUI 写入，成功后再置为 `synced = 1`（失败回滚为 `0`）。
     2. **Isolate 进程内互斥锁**：`inFlightOfflineSync` 合并同实例内的并发触发。
     3. **读写分流触发**：`/chats/list` 与 `/api/offline/sync` 负责同步对话，`/memories/` 负责同步记忆变更队列。

---

## 三、核心技术攻关与完整开发记录（Devlog）

### 阶段一：暖米白极简前端与核心工作流
- 确立固定暖米白纸张配色体系（`#FAF8F5` 画布、`#F2EFE9` 侧栏、`#FFFFFF` 卡片、`#2D2A26` 主强调色），不做深浅色切换，兼顾阅读舒适度与信息密度。
- 完成核心对话体验：SSE 流式输出、断流续写、6 档思考强度与可折叠思考过程、KaTeX 公式、双 MIME 剪贴板复制、划词追问、换模型重答与版本切换、文件解析守卫、双引擎 TTS/STT、互动 HTML/SVG/Mermaid 图解沙箱、对话内生图与全屏灯箱。
- 落地多工作流：首页居中 `[ 聊天 | 工作 ]` 模式切换、右侧分屏写作画布（预览区划选反向映射 Markdown 源码局部精修）、侧边分支会话（不污染主线且可一键转为主对话）、项目工作区与学习笔记本。

### 阶段二：Tauri v2 跨端客户端与 GitHub Actions 自动构建
- **解决 Open WebUI `0.14.2` CSRF 拦截（`Invalid request origin.`）**：
  - WebView 与 `@tauri-apps/plugin-http` 在登录请求中会自带 `Origin: http://tauri.localhost`，被 Open WebUI 0.14.2 拒绝。
  - 在 `src-tauri/src/lib.rs` 中新增原生 Rust 命令 `native_auth_post`（基于 `reqwest 0.12` + `rustls-tls`，不依赖 OpenSSL 以确保 Android ARM64 交叉编译通过），零 `Origin` / `Referer` / `Cookie` 直连 `/api/v1/auths/signin` 与 `/signup`，稳定获取长效 JWT。
- **跨端持久化会话与自动重登**：
  - 在 `src/api/client.ts` 实现基于 `localStorage` 的 Per-Origin Cookie Jar（`qjchat_tauri_cookies_v1`）。
  - 在登录页新增「自动保持登录」选项（`qjchat_saved_creds_v1`），在 `apiRawFetch` 中接入 `registerSilentReloginHandler`：无论冷启动还是离/在线切换触发 `401`，均在后台静默重登并自动重试原请求，用户无感知。
- **统一 CI 构建流水线（`.github/workflows/build-apps.yml`）**：
  - 自动构建 Windows NSIS 安装包（内置 `uv.exe` 边车与可选的本地 Open WebUI 一键配置向导）以及 Android ARM64 APK（支持 `qjchat://pair?...` 扫码/配对链接与自定义暗炭米白 `"Q"` 应用图标）。

### 阶段三：独立云端离线容灾网关与移动端体验打磨
- 将离线容灾网关从客户端主仓库解耦，确保客户端代码库零个人域名、零密钥、零账号硬编码。
- **移动端离线与切换加固**：
  - 监听 `gatewayState.mode` 变化，在线/离线切换时自动刷新模型列表、历史对话、项目与记忆。
  - 增加 `visibilitychange` 回前台探活（30 秒节流），解决手机锁屏后再打开时状态滞后的问题。
  - 窄屏精简离线模式提示条，避免顶部多行挤压内容区。
- **移动端手势与安全区修复**：
  - 在 `src/index.css` 中定义 `--qj-safe-top` / `--qj-safe-bottom` 与 `.qj-mobile-safe-overlay` / `.qj-mobile-safe-top-bar` / `.qj-mobile-safe-bottom-bar`，修复手机端侧边会话（`SideChatPanel`）、分屏画布（`CanvasPanel`）与学习笔记（`StudyNotesPanel`）全屏打开时与系统状态栏/手势条重叠的问题。
  - 主页支持从左往右滑动切出历史对话抽屉（自动避开代码块、表格、输入框及横向滚动区域），抽屉打开后支持从右往左滑动顺手收起。

---

## 四、从零复现与部署清单

1. **本地 / NAS 运行 Open WebUI**：
   - 固定版本 `0.14.2`，指定独立 `DATA_DIR`，关闭公开注册，通过 `cloudflared` 映射至 `https://ai.example.com`。
2. **部署独立离线容灾网关**：
   - 参考 `docs/offline-gateway/SETUP.md`，复制 `wrangler.jsonc.example` 为 `wrangler.jsonc` 并填入自己的 D1 `database_id`，初始化 `schema.sql`，在 Cloudflare 后台配置 5 个加密 Secret，执行 `npx wrangler deploy` 并绑定 `https://api.example.com`。
3. **部署 QJchat 网页端**：
   - 在项目根目录运行 `npm install && npm run build && npx wrangler deploy`，在 Cloudflare Worker 环境变量中将 `OPEN_WEBUI_ORIGIN` 指向 `https://api.example.com`（或直接指向 Open WebUI 隧道域名）。
4. **构建桌面端与 Android APK**：
   - 推送代码至 GitHub，在 **Actions → Build Apps** 下载自动编译好的 Windows `.exe` 与 Android `.apk`。
   - 手机/桌面客户端首次登录时将服务器地址设为 `https://api.example.com`（或网页端域名），勾选「自动保持登录」即可实现在线直连 + 离线无缝切换。
