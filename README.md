<div align="center">

# QJchat

**一款克制、温暖、多端同步的自托管 AI 工作台客户端**

面向 **Open WebUI** 构建 · 覆盖 **Web / Windows 桌面端 / Android 手机端** · 支持**离线云端容灾与自动回流同步**

![React 19](https://img.shields.io/badge/React-19-2D2A26?style=flat-square&logo=react&logoColor=FAF8F5)
![TypeScript 5](https://img.shields.io/badge/TypeScript-5-2D2A26?style=flat-square&logo=typescript&logoColor=FAF8F5)
![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-2D2A26?style=flat-square&logo=tailwindcss&logoColor=FAF8F5)
![Tauri v2](https://img.shields.io/badge/Tauri-v2-2D2A26?style=flat-square&logo=tauri&logoColor=FAF8F5)
![Cloudflare Workers](https://img.shields.io/badge/Cloudflare_Workers-Edge-2D2A26?style=flat-square&logo=cloudflare&logoColor=FAF8F5)

</div>

---

## 为什么做 QJchat？

自托管 **Open WebUI** 功能强大，但在日常跨设备使用中常遇到几个痛点：桌面与手机端缺乏统一的高颜值原生客户端、WebView 容易触发 Open WebUI 0.14+ 的 CSRF / 跨域拦截、本地主机关机后手机端彻底失联。

**QJchat** 以固定暖米白纸张视觉（`#FAF8F5` 画布 / `#F2EFE9` 侧栏 / `#2D2A26` 墨炭强调）重构了整个交互体验，并通过 **Tauri v2 原生鉴权 + Cloudflare 边缘离线容灾网关**，让自托管 AI 真正达到「开箱即用、多端统一、主机离线不中断」的日常可用状态。

---

## 核心特性

### 1. 专注阅读与深度对话
- **暖米白纸张体系**：单一克制配色，无刺眼对比，兼顾桌面宽屏与手机窄屏。
- **高可用流式对话**：SSE 实时输出、停止生成、断流保留正文与一键续写、6 档模型思考强度（按模型独立记忆）与可折叠思考过程（支持 `reasoning_content` / `<think>`）。
- **专业排版与复制**：CJK 中文边界加粗修复、KaTeX 数学公式、可横向滚动与一键复制的 Markdown 表格、双 MIME 剪贴板（粘贴至纯文本自动去标记，粘贴至 Word/WPS 保留完整排版）。
- **多模态与互动渲染**：安全沙箱内联渲染互动图解（`interactive-html` / `html` / `svg` / `mermaid`）、对话内画图与全屏灯箱、双引擎语音朗读与语音转文字、显式文件解析守卫（`上传中 → 解析中 → 已就绪 / 失败`）。

### 2. 多工作流与白盒记忆
- **聊天 / 工作双模式**：首页居中 `[ 聊天 | 工作 ]` 快速切换，工作模式自动注入任务拆解与成品交付指令。
- **侧边分支会话（Side Chat）**：右侧分屏继承当前主线上下文发散追问，不污染主线记录，支持一键转为主对话或切入工作模式。
- **写作画布（Canvas）**：预览区直接划选带格式文字，精准反向映射 Markdown 源码进行局部 AI 精修、批量精修与撤销/重做。
- **项目工作区 & 学习笔记本**：兼容 Open WebUI 文件夹与子文件夹，支持绑定专属资料与指令；学习模式提供「来源面板 + 启发对话 + 持久化笔记」三栏联动。
- **白盒记忆 & 跨端云同步**：透明管理与一键导出 `.json` / `.md` 记忆；偏好设置通过 Open WebUI `user.settings.ui.qjchat` 自动跨端同步。

### 3. 全平台原生体验与离线容灾
- **原生直连与自动保持登录**：Tauri v2 端内置 Rust 原生鉴权命令（`reqwest` + `rustls-tls`，零 `Origin` 头绕过 Open WebUI `0.14.2` CSRF 拦截），配合持久化 Cookie Jar 与 `401` 静默重登，离/在线切换无感续期。
- **移动端深度适配**：支持主页**从左往右滑动切出历史对话**、抽屉**左滑收起**、后台切回前台自动探活，以及 Android 系统状态栏与手势条安全区完整避让。
- **独立云端离线容灾网关（可选）**：配套 Cloudflare Workers + D1 网关源码。主机在线时透明代理并异步镜像记忆与近期对话；主机关机时自动切至云端 OpenAI 兼容模型（DeepSeek / MiMo / 中转 API）继续对话，开机后通过 D1 原子锁无重复回流同步回 Open WebUI。

---

## 多端生态架构

```mermaid
flowchart LR
  subgraph Clients["多端客户端（QJchat）"]
    Web["Web 网页端\nCloudflare Workers"]
    Win["Windows 桌面端\nTauri v2 NSIS"]
    And["Android 手机端\nTauri v2 ARM64 APK"]
  end

  subgraph Edge["Cloudflare 边缘层"]
    GW["独立离线容灾网关\nWorker + D1"]
    CF["Cloudflare Tunnel\ncloudflared"]
  end

  subgraph Home["本地主机 / 24x7 NAS"]
    OW["Open WebUI (0.14.2)\n统一对话与白盒记忆"]
  end

  subgraph CloudLLM["云端备用大模型"]
    LLM["OpenAI 兼容接口"]
  end

  Web --> GW
  Win --> GW
  And --> GW
  GW -- "主机在线：代理 + 异步快照" --> CF
  CF --> OW
  GW -- "主机离线：云端直连 + 暂存回流" --> LLM
```

---

## 形态与部署方式

| 形态 | 适用场景 | 部署 / 获取方式 |
| :--- | :--- | :--- |
| **Web 网页端** | 任意浏览器即开即用 | `npm run build && npx wrangler deploy` 部署至 Cloudflare Workers |
| **Windows 桌面端** | 日常主力办公、快捷键与原生窗口 | GitHub Actions 自动构建 `QJchat-Setup.exe` |
| **Android 手机端** | 移动端随时对话、手势交互与离线使用 | GitHub Actions 自动构建 `QJchat-android-arm64.apk` |
| **离线容灾网关** | 本地电脑关机时不断联、开机自动同步 | 见 [`docs/offline-gateway/SETUP.md`](docs/offline-gateway/SETUP.md) |

---

## 快速开始

### 前置条件
- Node.js 18+
- 本地或远程运行中的 **Open WebUI** 实例（推荐 `0.14.2`，默认本地端口 `8080`）

### 本地开发

```bash
npm install
npm run dev
```

访问 `http://127.0.0.1:5173`，开发服务器默认通过 Vite 将 `/api` 与 `/openai` 代理至 `http://127.0.0.1:8080`。

### 类型检查与构建

```bash
npm run typecheck
npm run build
```

### 部署网页版至 Cloudflare Workers

```bash
npm run build
npx wrangler deploy
```

部署后在 Cloudflare Worker 环境变量中设置 `OPEN_WEBUI_ORIGIN`（指向你的 Open WebUI 隧道地址或离线容灾网关地址）即可。

---

## 快捷键与手势

| 操作 | 说明 |
| :--- | :--- |
| `Ctrl + K` | 全局搜索对话与内容 |
| `Ctrl + B` | 折叠 / 展开左侧边栏 |
| `Ctrl + Shift + O` | 新建聊天 |
| `Ctrl + 滚轮 / + / - / 0` | 界面缩放与重置 |
| `Esc` | 停止生成或关闭当前浮层 / 面板 |
| 空输入框按 `↑` | 快速编辑上一条用户消息 |
| 手机端主页 **右滑** / 抽屉 **左滑** | 打开 / 收起历史对话侧边栏 |

---

## 项目结构与延伸文档

```text
├── .github/workflows/      # Windows NSIS 安装包与 Android ARM64 APK 自动构建流水线
├── cloudflare-worker/      # Cloudflare Workers 静态托管代理入口与配对解析器
├── docs/
│   ├── ARCHITECTURE_AND_DEVLOG.md  # 多端生态架构、Open WebUI 统一记忆/离线同步方案与开发记录
│   └── offline-gateway/            # 脱敏版独立云端离线容灾网关源码（Worker + D1 + 部署指南）
├── public/                 # PWA manifest 与应用图标
├── src/
│   ├── api/                # 统一后端请求封装（鉴权、静默重登、流式、文件、记忆、云同步）
│   ├── components/         # 对话流、写作画布、侧边会话、学习笔记本、项目区、设置中心
│   └── utils/              # 双 MIME 剪贴板、导出、Markdown 选区映射、语音与本地存储
├── src-tauri/              # Tauri v2 桌面端与移动端原生工程（含 Rust 原生鉴权命令）
├── vite.config.ts          # 开发代理与生产分包配置
└── wrangler.jsonc          # Cloudflare Workers 静态资源与路由配置
```

进一步阅读：
- [完整架构方案、Open WebUI 多端记忆体系与开发记录 (`docs/ARCHITECTURE_AND_DEVLOG.md`)](docs/ARCHITECTURE_AND_DEVLOG.md)
- [独立云端离线容灾网关部署指南 (`docs/offline-gateway/SETUP.md`)](docs/offline-gateway/SETUP.md)
