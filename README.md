# Momoi

轻量级、可自托管的 Web AI 智能体平台：密码 / Passkey（FIDO2）/ OIDC 登录后与 AI 对话，模型可调用工具、技能与 MCP，支持文件附件、多 Agent 群聊、世界模拟、TTS 语音、微信 / QQ 渠道与多设备实时同步。

## 这是什么？

- 定位：单进程自托管的 AI 智能体工作台，默认 SQLite 零外部依赖，可选 PostgreSQL。
- 解决的核心问题：把模型接入、工具沙盒、技能注入、多 Agent 协作、IM 渠道和后台配置收敛到一个可私有部署的 Web 应用里，数据与密钥都留在自己的机器上。

## 为什么存在？

- 背景 / 动机：现成 SaaS 助手难以自托管、难以自由更换 OpenAI 兼容上游，也不方便把内部工具、技能和 IM 渠道接进来。
- 目标是让个人或小团队用一条 `pnpm build && pnpm start` 就拥有一套可控、可改、可观测的 AI 助手，而不是维护一堆旁挂服务。

## 如何安装和运行？

- 前置要求：Node.js 24（见 `.nvmrc`）、pnpm、可选 PostgreSQL（远程模式）。
- 安装步骤：
  1. `pnpm install`
  2. `cp .env.example .env`
  3. 填入 `OPENAI_BASE_URL` / `OPENAI_API_KEY` / `OPENAI_MODEL`，按需填写 `ADMIN` 管理员名单。
- 运行 / 启动：
  - 开发：`pnpm dev`（Vite `:5173` + Hono `:11408`）。
  - 生产：`pnpm build` → `pnpm start`。
  - 单机模式：`pnpm dev:standalone` / `pnpm start:standalone`（固定 `admin` 用户、无鉴权，仅限本机或可信内网）。

管理后台通过侧栏设置入口进入，仅 `ADMIN` 名单内用户可见。

> Passkey 需要配置 `WEBAUTHN_RP_ID` / `WEBAUTHN_ORIGIN`（见 `.env.example`）。

## 当前状态

- 阶段：开发中（`0.1.0`），功能持续演进。
- 已知限制：
  - 显式单实例架构，不做横向扩展（见 `docs/DECISIONS.md` 的 D76）。
  - 单机模式不做任何鉴权，不可暴露到公网。
  - 聊天实时通信使用 SSE，不使用浏览器端 WebSocket；QQ 渠道的 WS 网关连接仅用于 IM 集成。

## 核心技术

- 语言 / 框架：TypeScript、React 19、Hono 4、Vite 8 / vp（Vite+）、Tailwind CSS + shadcn/ui。
- 关键依赖：Pi Agent Core（Agent 循环与工具执行）、Drizzle ORM、SQLite（node:sqlite）/ PostgreSQL、SSE、homura auth（scrypt 密码 + Passkey/FIDO2 + OIDC + refresh rotate）、GPT-SoVITS / CosyVoice。
- 模块与数据流见 `docs/ARCHITECTURE.md`；功能定位见 `docs/PRD.md`；技术决策见 `docs/DECISIONS.md`；模块契约见 `docs/specs/`。
