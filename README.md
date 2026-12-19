# QJchat

一个简洁、高速、仿 ChatGPT 体验的米白色多端 AI 对话前端，基于 **React + TypeScript + Vite + Tailwind CSS v4** 构建，对接自托管 **Open WebUI** 后端（支持本地代理、公网域名与多配置档切换，支持部署至 Cloudflare Pages 或后续打包桌面端）。

## 核心特性

- **固定米白色视觉体系**：单一温暖纸张配色（`#FAF8F5` 画布、`#F2EFE9` 侧栏、`#FFFFFF` 卡片、`#2D2A26` 主强调色），无深浅色切换，兼顾桌面宽屏与 `390×844` 手机窄屏。
- **核心对话体验**：
  - SSE 流式输出、停止生成、断流/超时保留正文与一键继续生成；
  - 6 档模型思考强度（按模型独立记忆）+ 可折叠思考过程卡片（支持 `reasoning_content` / `<think>`）；
  - 中文 CJK 边界加粗修复、可横向滚动与一键复制的 Markdown 表格、KaTeX 公式、代码高亮与一键复制；
  - 合并双 MIME 复制（`text/plain` 为去标记纯文本、`text/html` 保留 Word/WPS 排版）、划词追问、换模型重答（`< 1 / N >` 版本切换）、联网搜索引用胶囊；
  - 显式文件上传解析守卫（`上传中 → 解析中 → 已就绪 / 失败`）、空文本警告、原文搜索与「检索 / 全文直读」切换；
  - 双引擎语音朗读（后端高清 TTS 优先 + 浏览器高清中文音色回退）与语音转文字（Web Speech API / Open WebUI 音频转写）；
  - 互动图解（`interactive-html` / `html` / `svg` / `mermaid`）安全沙箱预览、自适应无滚动条高度与长对话视口休眠保护；
  - 对话内画图与自动画图意图识别、全屏缩放灯箱与引用原图修改。
- **多工作流与模式**：
  - **首页居中 `[ 聊天 | 工作 ]` 切换**：工作模式自动注入任务拆解与成品交付导向提示词，支持 Markdown 任务进度清单；
  - **侧边分支会话**：右侧分屏继承当前主线上下文发散讨论（不污染主线），支持切换全新独立、转为主对话或切入工作模式；
  - **写作画布（Canvas）**：默认进入「预览」模式，支持直接划选带样式文字（含跨加粗）精准映射回 Markdown 源码进行局部 AI 精修、失焦保持高亮、连续多次精修、暂存多处批量精修与撤销/重做；
  - **项目工作区（Projects）**：兼容 Open WebUI 文件夹与子文件夹、项目专属指令与资料绑定；
  - **学习笔记本（Study Notebook）**：左侧可折叠学习来源、中间启发教学对话、右侧持久化学习笔记（支持摘录、画布精修与导出）；
  - **资料库 & 白盒记忆**：统一文件/知识库检索管理；透明可见的记忆增删改查、注入开关及一键导出 `.json` / `.md`。
- **极简设置中心与云同步**：
  - 普通用户：通用与个性化（含 TTS 与自定义指令）、多后端连接配置档、记忆管理；
  - 管理员（严格 GET-merge-POST）：模型与接口、文档与阅读、画图与联网（含 TTS 引擎）、安全与访问；
  - 基于 Open WebUI `user.settings.ui.qjchat` 的跨端偏好云同步（工具栏、思考强度、缩放、TTS 等，不含本地服务器地址）。
- **快捷键**：`Ctrl+K` 全局搜索、`Ctrl+B` 折叠侧边栏、`Ctrl+Shift+O` 新聊天、`Ctrl + 滚轮 / +/-/0` 界面缩放、`Esc` 停止生成或关闭面板/弹窗、空输入框按 `↑` 编辑上一条用户消息。

## 目录结构

```text
├── cloudflare-worker/      # Cloudflare Workers 静态托管入口代理与配对解析器
├── docs/
│   ├── ARCHITECTURE_AND_DEVLOG.md  # 多端生态架构、Open WebUI 统一记忆/离线同步方案与开发记录
│   └── offline-gateway/            # 脱敏版独立云端离线容灾网关（Worker + D1 建表 + 部署指南）
├── public/                 # PWA manifest、应用图标等静态资源
├── src/
│   ├── api/                # 统一后端请求封装与 TypeScript 接口（鉴权、静默重登、会话、流式、文件、项目、记忆、音频、生图、管理配置、云同步）
│   ├── components/         # UI 组件（Sidebar、TopBar、Composer、MessageItem、CanvasPanel、SideChatPanel、StudySourcesPane、StudyNotesPanel、SummaryPopover、ProjectHomeView、LibraryView、SettingsModal、AdminSettingsPanels 等）
│   ├── utils/              # 工具函数（剪贴板双 MIME、对话导出、Markdown 选区映射、语音、本地存储、工具注册表、格式化）
│   ├── App.tsx             # 应用主状态、移动端手势与布局编排
│   ├── index.css           # Tailwind CSS v4 入口、移动端安全区与米白色排版/高亮样式
│   └── main.tsx            # 应用挂载入口
├── src-tauri/              # Tauri v2 桌面端（Windows）与移动端（Android）原生工程
├── index.html
├── package.json
└── vite.config.ts          # 开发代理（/api、/openai -> 127.0.0.1:8080）与生产分包配置
```

## 架构方案与开发记录

完整的多端部署架构、Open WebUI 统一记忆与云端离线回流同步方案，以及 Tauri 跨端开发记录，详见：
- [架构方案与开发记录 (`docs/ARCHITECTURE_AND_DEVLOG.md`)](docs/ARCHITECTURE_AND_DEVLOG.md)
- [独立云端离线容灾网关部署指南 (`docs/offline-gateway/SETUP.md`)](docs/offline-gateway/SETUP.md)

## 快速开始

### 前置条件
- Node.js 18+
- 本地或远程运行中的 Open WebUI 实例（默认 `http://127.0.0.1:8080`）

### 安装依赖与本地开发

```bash
npm install
npm run dev
```

启动后访问 `http://127.0.0.1:5173`。开发服务器默认通过 Vite 代理将 `/api` 和 `/openai` 转发至 `http://127.0.0.1:8080`。

### 类型检查与生产构建

```bash
npm run typecheck
npm run build
```

构建产物输出至 **`dist/`** 目录（纯静态文件，已关闭 sourcemap 并按 vendor 拆分 chunk）。本地预览构建产物：

```bash
npm run preview
```

### 部署到 Cloudflare Pages

- **Build command**: `npm run build`
- **Build output directory**: `dist`
- 首次访问时在登录页或「设置 → 连接配置档」中填写你的 Open WebUI 公网地址即可（需确保后端允许对应前端域名的 CORS 与 Cookie/API Key 访问）。
