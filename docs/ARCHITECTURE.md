# ARCHITECTURE — Momoi

## 系统概述

```
┌──────────────────────────────────────────────────────────────────────┐
│ 浏览器（React 19 + Vite SPA）                                          │
│  Sidebar（会话 / 工作区）  ChatPanel  WorkspacePanel（右栏产物）        │
│  TabbedDialog：文档 / 记忆 / 设置     AboutDialog / 引导 / 绑定对话框    │
│  hooks：useChat / useAdminPanel / useDocsPanel / useMemoryPanel        │
└───────────────────────────┬──────────────────────────────────────────┘
                            │ SSE（POST /api/chat、GET /api/events）+ REST
                            │ HttpOnly Cookie JWT
┌───────────────────────────┴──────────────────────────────────────────┐
│ Hono 4（Node.js，单进程）                                               │
│  routes/       chat · conversations · group · worlds · files ·        │
│                workspaces · admin · prompts · oidc · wechat · qq ·     │
│                voice · events · docs · memories · assets · upload ·    │
│                app · user                                              │
│  middleware/   userAuth（用户 JWT）+ requestGate（分桶限流）             │
│  ai/           pi-adapter · group-orchestrator · neutral-agent ·       │
│                provider · tokens · conversation-stats · tts ·          │
│                workbuddy（内置上游）                                     │
│  tools/        file · http · document · skill · bash · ask_user ·      │
│                memory · ui-cards · mcp-client                          │
│  prompts/      片段 / 配方 / 分层组装（全部提示词文本）                   │
│  im/           wechat（iLink 轮询）· qq（WS 网关）                       │
│  lib/          auth · config · quota · rateLimiter · realtime ·        │
│                stats-store · unread · cdn · encrypted-settings        │
│  db/           SQLite（node:sqlite + Drizzle）/ PostgreSQL              │
└───────────────────────────┬──────────────────────────────────────────┘
                            │
        data/momoi.db · data/workspaces/{conv|ws-*} · data/voice/
```

## 核心模块

| 模块 | 职责 |
|------|------|
| `routes/chat.ts` | 聊天 SSE 入口：附件拼装、会话创建、无限模式、生成桶限流、TTS 与卡片事件 |
| `routes/conversations.ts` | 会话列表 / 搜索 / 详情 / 未读 / 删除 / 重命名 |
| `routes/group.ts` / `routes/worlds.ts` | 群成员管理 / 世界模拟创建与状态维护 |
| `routes/files.ts` / `routes/workspaces.ts` | 会话沙盒文件下载与目录列表 / 分组工作区 CRUD |
| `routes/admin.ts` / `routes/prompts.ts` | 管理员配置、Agent / MCP / 技能 / 用户 / 统计、提示词目录与预览 |
| `routes/oidc.ts` / `routes/user.ts` | OIDC 登录与绑定 / PIN 登录、续期、改密、状态 |
| `routes/wechat.ts` / `routes/qq.ts` | IM 绑定与凭证管理 |
| `routes/events.ts` | 多设备实时事件 SSE 通道 |
| `routes/voice.ts` / `routes/assets.ts` | TTS 片段查询 / 语音与静态资源服务 |
| `routes/docs.ts` / `routes/memories.ts` | 站内文档读取 / 跨会话记忆 CRUD |
| `ai/pi-adapter.ts` | Pi Agent Core 适配：提示词构建、工具适配、流式映射、Agent 循环 |
| `ai/group-orchestrator.ts` / `ai/neutral-agent.ts` | 群聊串行编排 / 中立 Agent（追问、建议、发言调度、世界结算） |
| `ai/provider.ts` / `ai/workbuddy/` | OpenAI 兼容上游客户端 / WorkBuddy 内置上游与凭证轮换 |
| `ai/tts.ts` / `ai/conversation-stats.ts` / `ai/tokens.ts` | TTS 合成 / 会话统计口径 / token 估算 |
| `tools/` | 内置工具注册表、MCP 客户端、沙盒工作区、生成式卡片工具 |
| `prompts/` | 提示词规则引擎：片段注册、目标配方、分层组装、预览与黄金快照 |
| `im/wechat/` / `im/qq/` | 微信 iLink 轮询桥接 / QQ WS 网关与流式桥接 |
| `lib/config.ts` / `lib/config-transfer.ts` | 双层配置读写 / YAML 导入导出 |
| `lib/auth.ts` / `lib/quota.ts` / `lib/rateLimiter.ts` / `middleware/requestGate.ts` | JWT / 周额度 / PIN 失败封禁 / 分桶限流 |
| `lib/realtime.ts` / `lib/unread.ts` / `lib/stats-store.ts` | 进程内事件总线 / 未读口径 / 状态条落库 |
| `db/` | SQLite / PostgreSQL Schema、DDL 与统一 `db` 导出 |
| `apps/web/src/components/shell/` | `TabbedDialog`（文档 / 记忆 / 设置共用）、`AboutDialog`、`WorkspacePanel` |
| `apps/web/src/components/admin/` | 对话框式管理面板：8 个标签页与统一表单组件 |

## 模块关系

- `routes/chat.ts` → `ai/pi-adapter.ts` → `prompts/` + `tools/` + `skills/` + `ai/provider.ts` + `lib/config.ts`；旁路 `ai/tts.ts`、`lib/realtime.ts`、`lib/stats-store.ts`。
- `ai/group-orchestrator.ts` → `ai/pi-adapter.ts` + `tools/group-mention-tool.ts`；`ai/neutral-agent.ts` 提供追问、建议、发言调度与世界轮结算。
- `im/wechat/chat.ts` 与 `im/qq/chat.ts` → 同一个 `runPiAgentLoop`，共享 `im/locks.ts` 的 per-user 串行锁。
- `routes/admin.ts` → `lib/config.ts` + `lib/config-transfer.ts` + `prompts/` + `ai/workbuddy/` + `ai/models.ts` + `skills/loader.ts`。
- 前端 `useChat` → `lib/api.ts`；`App` 组合 `Sidebar` / `ChatPanel` / `WorkspacePanel` 与 `TabbedDialog` 面板；管理面板经 `useAdminPanel` 懒加载一个 chunk。
- 详细依赖树与前端组件树见 `docs/architecture/modules.md`。

## 数据流

- 直接对话：`POST /api/chat` → 认证 / 配额 / 限流 → 建会话（草稿态首条消息）→ 保存用户消息 → 加载历史与附件 → `runPiAgentLoop`（提示词、工具、技能、记忆）→ SSE `token/thinking/tool_*/card/done` → 保存助手消息 → 无限模式追加 `follow_up`。
- 群聊：`conversation_type=group` → `orchestrateGroupChat` → 逐 Agent 串行回复（前序回复以 user 角色注入）→ `agent_start/agent_done` → `group_done`。
- IM：微信轮询 / QQ WS 推送 → 去重与跨渠道锁 → 同一聊天引擎 → 回复经 iLink / QQ API 回发。
- 实时同步：`GET /api/events` 订阅进程内总线；聊天流按 `deviceId` 跳过来源设备，广播 `conv_sync` / `conv_changed` / `group_members` / `unread_update`。
- 配置与认证：`.env` 默认值 + `settings` 表热更新；PIN / OIDC 签发 HttpOnly JWT，管理员按 `ADMIN` 名单判定。
- 详细流程图、SSE 事件表与配置字段见 `docs/architecture/data-flows.md`。

## 外部系统

| 外部系统 | 接入方式 | 说明 |
|---|---|---|
| OpenAI 兼容上游 | `ai/provider.ts` | Chat Completions 流式接口，可配端点 / 密钥 / 模型 |
| WorkBuddy | `ai/workbuddy/` | 内置上游：纯 HTTP 网页登录换票、自动轮换、模型目录 |
| OIDC 提供商 | `lib/oidc-discovery.ts` / `oidc-verify.ts` | discovery + state 校验 + id_token 验签 |
| 微信 iLink | `im/wechat/ilink.ts` | 扫码绑定、轮询消息、发送回复 |
| QQ 开放平台 | `im/qq/api.ts` / `gateway.ts` | AppID + AppSecret、WS 网关、C2C / 群消息 |
| MCP 服务器 | `tools/mcp-client.ts` | HTTP + SSE / JSON-RPC，工具命名空间 `{server}/{tool}` |
| TTS 引擎 | `ai/tts.ts` | GPT-SoVITS / CosyVoice HTTP API |
| 外部图床 | `lib/cdn.ts` | 可选转存 `cloudflareimg.cdn.sn` |

## 重要技术边界

- 实时通信仅用 SSE；浏览器端不建 WebSocket（D1）。QQ 的 WS 是出站 IM 网关，不属于聊天实时通道。
- 单实例是显式架构约束，不做横向扩展（D76）；进程内内存态包括实时总线、无限模式状态、IM 锁与限流桶。
- 默认 SQLite（node:sqlite，`data/momoi.db`，每 commit fsync，`synchronous=FULL`）；`DATABASE_URL` + `DATABASE_USER` + `DATABASE_SECRET` 同时存在时切换 PostgreSQL（D39 / D61）。
- 会话软删除；`conversations.workspace_id` 创建时锁定、永不 UPDATE；工作区删除后成员会话悬空但沙箱仍锚定原目录（D50）。
- 工具在会话沙盒 `data/workspaces/` 内执行；同工作区会话共享 `ws-<id>/`，未分组会话独享 `<convId>/`。
- 提示词文本只在 `prompts/`，由片段注册表 + 分层组装生成；变更必须在黄金快照中显形（D47）。
- 认证：homura auth（ADR-D78）——稳定 `users.id`，业务表一律关联 id；密码 scrypt + 旧 PIN 透明迁移；SessionManager 双 HttpOnly cookie（access + refresh rotate）；OIDC 走 homura `OidcClient`（state 存 TtlKv）；Passkey/FIDO2 多密钥与无用户名登录；管理员按 `ADMIN` username 名单。
- 配额：生成入口按分桶限流 + 周 token 账本（μtoken 整数存储）拦截；账本纯追加，积分由 tokens 实时推算（D77）。
- 数据库 Schema 见 `docs/architecture/database.md`；前端外壳见 `docs/architecture/frontend.md`；部署形态见 `docs/architecture/deployment.md`。
