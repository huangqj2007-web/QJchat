# QJchat Project Rules

## Product Overview
`QJchat` is a clean, fast, ChatGPT-like AI chat web client inside `E:\我的网站\QJchat`, connecting to a self-hosted **Open WebUI** backend (default `http://127.0.0.1:8080`, configurable at runtime for domain/production access).

### Implemented Scope (Web Release)
- Responsive Web + PWA (desktop & `390×844` mobile narrow viewport).
- **Core Chat**: SSE streaming, stop/interrupt recovery with partial-content preservation, 6-level per-model reasoning effort + collapsible thinking card, Markdown (CJK bold fix, scrollable/copyable tables, KaTeX, highlight.js), merged dual-MIME copy (`text/plain` stripped + `text/html` styled), quote reply, switch-model retry with `< 1 / N >` variant guard, web search citations, dual-engine TTS, STT voice input, image generation + lightbox, and sandboxed inline previews (`interactive-html` / `html` / `svg` / `mermaid`) with off-screen `IntersectionObserver` sleep.
- **Workspaces & Modes**: Centered blank-home `[ 聊天 | 工作 ]` switcher (pure cloud task/deliverable Work Mode with checklist progress), mutually exclusive right split-pane (`SideChatPanel` branch chat, `CanvasPanel` preview-mode direct AI refinement with persistent highlight & staged batch edits, `StudyNotesPanel`), Projects (Open WebUI folders), Study Notebook (reusing project/library sources + excerpting to persistent notes), Library, and White-box Memory (CRUD + `.json`/`.md` export).
- **Settings & Sync**: Left-sidebar Settings Center (role-isolated admin tabs using strict GET-merge-POST), multi-backend profiles (local-only), customizable bottom toolbar/plugins, and `user.settings.ui.qjchat` cloud preference sync.

## Tech Stack & Architecture
- **Stack**: React 19 + TypeScript + Vite 6 + Tailwind CSS v4.
- **API Boundary**: Keep ALL backend requests inside `src/api/` with clean TypeScript interfaces (`apiRawFetch` / `apiFetch` with `credentials: 'include'`, optional `Authorization: Bearer`, and deduplicated 401 refresh). UI components must never use bare `fetch()` or couple directly to Open WebUI private schemas.
- **Build**: `npm run typecheck` (`tsc --noEmit`), `npm run build` (`tsc -b && vite build` -> static `dist/` with `sourcemap: false` and vendor `manualChunks`), `npm run dev` (`http://127.0.0.1:5173`).

## Visual Design System (Warm Off-White / 米白色, Fixed Single Theme)
- Do **NOT** add a light/dark mode toggle.
- Do **NOT** use OpenAI trademarks or loud brand logos; use the minimal typographic wordmark `QJchat` only.
- Color tokens:
  - Canvas background: `#FAF8F5`
  - Sidebar / drawer surface: `#F2EFE9`
  - Floating composer & modals: `#FFFFFF` with border `#E6E1D8`
  - User message bubble: `#EFECE6`
  - Code block background: `#F3F0EA` with border `#E4DFD5`
  - Primary text: `#24221F`, Secondary text: `#6E6961`
  - Primary accent (send button, active pills): `#2D2A26`
  - Status indicators: Success `#2E7D5B`, Processing `#B07D2B`, Error `#C44536`

## Open WebUI Backend Integration Rules
- **Dev proxy**: Vite proxies `/api` (with `ws: true`) and `/openai` to `http://127.0.0.1:8080`.
- **Auth**: Support email+password login (`POST /api/v1/auths/signin`, supporting HttpOnly cookie sessions on Open WebUI v0.14.2+ as well as Bearer JWT) and optional manual API Key (`sk-...`). Never hardcode credentials.
- **Streaming chat**: Call `POST /api/chat/completions` with `stream: true`. **CRITICAL**: Omit `chat_id`, `id`, `parent_id`, and `session_id` from the streaming completion payload so Open WebUI streams standard SSE chunks directly; persist chat history separately via chat CRUD endpoints.
- **Anti-"fake upload" file guard**: When uploading via `POST /api/v1/files/`, always poll `GET /api/v1/files/{id}/process/status` until `completed` or `failed`. Display explicit chip states (`上传中 -> 解析中 -> 已就绪 / 解析失败`), block sending with unready files, warn if extracted text is empty, and allow previewing extracted text.
- **Admin config writes**: Always perform strict GET-merge-POST (fetch full existing config, merge only modified fields, then POST) to avoid overwriting backend defaults.
