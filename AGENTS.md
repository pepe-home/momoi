# AGENTS.md

自托管的 Web AI 智能体平台。Agent 修改代码前先读本文件与 `docs/ARCHITECTURE.md`，再按模块查 `docs/specs/`。

## 概述

- 本项目是什么：Momoi —— 用户通过密码 / Passkey（FIDO2）/ OIDC 登录后与 AI 对话，模型可按需调用内置工具、技能与 MCP；支持文件附件、多 Agent 群聊、世界模拟、TTS 语音、微信 / QQ 渠道、多设备 SSE 同步与管理员后台。
- 形态：pnpm monorepo（`apps/*` + `packages/*`），纯 workspace 协议，无外部编排工具。
- 文档职责：
  - `docs/PRD.md`：为什么做、做什么。
  - `docs/ARCHITECTURE.md`：系统如何组织（模块 / 关系 / 数据流 / 边界）。
  - `docs/DECISIONS.md`：关键技术 / 产品决策与备选方案。
  - `docs/specs/module-*.md`：各模块的验收标准、约束与源码锚点。
  - `docs/researches/`：仅在用户显式同意后，沉淀高复杂度研究。

## 边界与范围

- 范围内：
  - 自托管 Web 聊天与 Agent 工作台。
  - 内置工具、技能、MCP、多 Agent 群聊、世界模拟、生成式卡片。
  - 文件附件与沙盒工作区、TTS 语音、微信 / QQ 渠道、OIDC、后台配置。
  - SSE 实时同步与单实例部署。
- 非目标（明确排除，不要主动添加）：
  - ❌ RAG / 知识库
  - ❌ 工作流构建器 / 可视化编辑器
  - ❌ 移动应用
  - ❌ 企业 SSO
  - ❌ 实时协作
  - ❌ 浏览器端 WebSocket 实时通信（聊天流使用 SSE；QQ 机器人的 WS 网关属于 IM 渠道集成，不在本 Non-Goal 范围）

## Agent 操作指南

### 如何理解本项目

- 先读 `docs/ARCHITECTURE.md` 的「核心模块」表定位模块，再读对应 `docs/specs/module-*.md` 的验收标准。
- 行为以源码为准；文档与源码冲突时，先确认哪一侧正确，再同步修正文档或代码，不允许两边各说各话。
- 关键取舍先查 `docs/DECISIONS.md`，避免推翻已记录的结论。

### 全局规则 / 约定

- 仅做用户要求的事；未经授意不得自行扩展范围、顺手重构或做额外工作。
- 改动前若工作区已有用户修改，先用 `git stash` 保存，不得擅自覆盖、丢弃或混入。
- 多步骤任务在验证通过后提交一次；提交信息遵循 Conventional Commits（type / scope 用英文，描述用中文，subject ≤ 72 字符，细则写 body）。
- 下载依赖优先使用中国境内镜像。
- UI 通过视觉层级、空间关系、图标、颜色、状态与交互 affordance 传达信息，不滥用 subtitle / hint。
- 使用 ssh 连接其他设备时，总是将本机 ssh 公钥加入其信任列表。

### 开发与验证

```bash
pnpm dev          # Vite（5173）+ Hono（11408），tsx watch 热重载
pnpm build        # 先构建 server（vp pack），再 web（vp build）
pnpm check        # 全仓 lint（vp check --no-fmt，oxlint）
pnpm typecheck    # 全仓类型检查（tsc --noEmit）
pnpm start        # 运行生产构建（node apps/server/dist/index.js）
pnpm test         # 运行各包测试（server：提示词规则引擎单测 + 黄金快照）
```

### 代码规范

- UI 组件使用 shadcn/ui 模式（Radix + Tailwind + CVA）；基础组件在 `apps/web/src/components/ui/`。
- 材质：界面为「极光底 → 磨砂面板 → 玻璃控件」三层。玻璃控件一律用 `apps/web/src/components/liquid-glass/`（上游原样复制，**不改引擎 / 着色器**，只通过 props 与 `className` / `bg-*` / `text-*` / `--glass-tint` 定制）；面板、侧栏、对话框是普通元素 + `.panel`；设计令牌与材质变量集中在 `src/styles/globals.css`（Tailwind v4 CSS-first 配置，无 `tailwind.config.js`）。
- 业务组件按域放在 `apps/web/src/components/{chat,sidebar,settings,auth,admin,shell,docs,memory,cards}/`。
- React Hooks（`useChat` / `useAdminPanel` / `useDocsPanel` / `useMemoryPanel` 等）在 `apps/web/src/hooks/`。
- API 客户端在 `apps/web/src/lib/api.ts`；服务端路由在 `apps/server/src/routes/`。
- 共享类型以 `packages/shared/src/types.ts` 为唯一事实来源；提示词文本只在 `apps/server/src/prompts/`。
- 敏感配置经 `settings` 表 + `.env` 双层覆盖；OIDC / WorkBuddy 凭据使用 `lib/encrypted-settings.ts` 加密落库。
- 认证：homura auth（ADR-D78）——稳定 `users.id`；scrypt 密码（旧 PIN 透明迁移）+ Passkey/FIDO2 多密钥 + OIDC；session 为双 HttpOnly cookie（access + refresh rotate）。管理员由 `ADMIN` 环境变量名单授权。
- 数据库：默认 SQLite（node:sqlite，单文件 `data/momoi.db`，每 commit fsync）；`DATABASE_URL` + `DATABASE_USER` + `DATABASE_SECRET` 同时存在时切换 PostgreSQL。Schema 见 `docs/ARCHITECTURE.md` 的「数据库 Schema」。

### 技能契约

技能是 `skills/` 下的一个目录，包含 `SKILL.md`：YAML 前置元数据（`name`、`description`、可选 `version`）+ Markdown 正文（摘要注入系统提示词，完整内容经 `load_skill` 按需加载）。

## 目录速查

| 路径 | 职责 |
|---|---|
| `apps/server/src/index.ts` | 服务端入口：路由挂载、后台任务启动 |
| `apps/server/src/routes/` | API 路由（chat / conversations / admin / files / workspaces / worlds / oidc / wechat / qq …） |
| `apps/server/src/ai/` | Pi Agent Core 适配、群聊编排、中立 Agent、TTS、WorkBuddy 上游 |
| `apps/server/src/prompts/` | 提示词规则引擎（片段 / 配方 / 分层组装） |
| `apps/server/src/tools/` | 内置工具（文件 / HTTP / 文档 / 技能 / bash / 记忆 / 卡片）+ MCP 客户端 |
| `apps/server/src/im/` | 微信轮询与 QQ WS 网关连接 |
| `apps/server/src/skills/` | 技能加载与注册 |
| `apps/server/src/db/` | SQLite / PostgreSQL Schema 与迁移 |
| `apps/server/src/lib/` | 认证、配置、配额、限流、实时总线、统计、CDN 等 |
| `apps/server/src/middleware/` | 用户身份 401 判定 + 请求闸门 |
| `apps/web/src/` | React 前端（入口 `main.tsx`） |
| `apps/web/src/components/` | UI 与业务组件（含 `shell/` 对话框外壳、`admin/` 管理面板） |
| `apps/web/src/hooks/` | 聊天、面板、自动保存等 Hooks |
| `apps/web/src/lib/` | API 客户端与工具函数 |
| `apps/web/src/i18n/` | 中文 / 英文 / 日文文案 |
| `packages/shared/src/` | 共享类型与常量（零构建，源码直引） |
| `skills/` | 已安装技能（运行时，仓库根目录） |
| `data/` | SQLite 数据库、会话沙盒、TTS 音频（运行时，仓库根目录） |
