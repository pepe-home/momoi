# ARCHITECTURE — 模块与组件

本文是 `docs/ARCHITECTURE.md` 的展开，只记录依赖关系与前端组件树；模块职责与边界以主文档为准。

## 后端模块依赖

```
routes/chat.ts
  ├── ai/pi-adapter.ts（Pi Agent Core 适配层）
  │     ├── prompts/（片段注册表 + 分层组装）
  │     ├── @earendil-works/pi-agent-core（runAgentLoop）
  │     ├── @earendil-works/pi-ai（流式事件）
  │     ├── @sinclair/typebox（工具参数 schema）
  │     ├── ai/provider.ts（OpenAI 兼容客户端；workbuddy 时委托内置上游）
  │     ├── ai/tools.ts → tools/registry.ts（内置工具）
  │     ├── skills/registry.ts（技能注册表）
  │     └── lib/config.ts（Agent 配置）
  ├── ai/group-orchestrator.ts（群聊编排）
  │     ├── ai/pi-adapter.ts
  │     ├── tools/group-mention-tool.ts（@mention）
  │     └── ai/neutral-agent.ts（发言调度）
  ├── ai/neutral-agent.ts（追问 / 建议 / 世界结算）
  ├── files/parser.ts（附件解析）
  ├── db/index.ts + db/schema.*.ts
  ├── lib/realtime.ts（多设备广播）
  ├── lib/stats-store.ts + ai/conversation-stats.ts + ai/tokens.ts（状态条）
  ├── ai/tts.ts（TTS 合成）
  ├── lib/quota.ts + middleware/requestGate.ts（额度 / 限流）
  └── middleware/userAuth.ts

routes/group.ts
  ├── db/index.ts（group_conversation_agents）
  └── middleware/userAuth.ts

routes/worlds.ts
  ├── db/index.ts（worlds）
  ├── lib/world-state.ts（状态定义 / 值归化）
  └── middleware/userAuth.ts

routes/conversations.ts
  ├── db/index.ts（conversations, messages, wechat/qq bindings）
  ├── lib/unread.ts（未读口径）
  ├── lib/realtime.ts（会话同步广播）
  └── middleware/userAuth.ts

routes/admin.ts
  ├── lib/auth.ts（homura session + ADMIN 名单）
  ├── lib/config.ts（配置 + Agent CRUD + MCP CRUD + TTS）
  ├── lib/config-transfer.ts（YAML 导入导出 + 密码二次校验）
  ├── prompts/（目录 / 单片段 / 预览）
  ├── ai/workbuddy/（扫码登录 / 凭证状态 / 退出）
  ├── ai/models.ts（上游模型目录聚合）
  ├── lib/encrypted-settings.ts（上游凭证 AES-256-GCM）
  └── skills/loader.ts（技能注册表）

routes/prompts.ts
  ├── prompts/registry.ts（目录）
  ├── prompts/preview.ts（上下文归化）
  └── lib/auth.ts（管理员鉴权）

routes/app.ts → lib/config.ts（公开品牌信息）

routes/files.ts（会话文件下载 / 目录列表；/api/workspace 为永久别名）
  ├── tools/workspace.ts（SandboxFS）
  ├── db/index.ts（会话归属校验）
  └── middleware/userAuth.ts

routes/workspaces.ts（分组工作区 CRUD + 成员会话列表）
  ├── db/index.ts（workspaces, conversations）
  ├── lib/realtime.ts（conv_sync）
  └── middleware/userAuth.ts

routes/upload.ts → middleware/userAuth.ts + 附件落盘

routes/user.ts
  ├── lib/auth.ts（homura PasswordProvider / SessionManager / bridge）
  ├── db/index.ts（users, passwords）
  ├── lib/rateLimiter.ts（登录失败封禁）
  └── lib/quota.ts（周额度）

routes/oidc.ts
  ├── lib/auth.ts（loginUser, verifyUserSecret, getAuthBundle）
  ├── lib/oidc-discovery.ts + @homurajs/auth OidcClient
  ├── db/index.ts（users, oidc_identity_links）
  └── lib/config.ts（oidc_providers, oidc_registration_open）

routes/voice.ts → middleware/userAuth.ts + lib/config.ts（Agent 声音配置）
routes/assets.ts → 静态文件服务（data/voice 等）

routes/wechat.ts
  ├── db/index.ts（conversations, wechat_bindings）
  ├── middleware/userAuth.ts
  └── qrcode（二维码生成）

routes/qq.ts
  ├── db/index.ts（conversations, qq_bindings, qq_group_conversations）
  ├── middleware/userAuth.ts
  ├── im/locks.ts（绑定串行化）
  └── im/qq/api.ts + manager.ts（凭证校验 / 连接重启）

routes/events.ts
  ├── middleware/userAuth.ts
  └── lib/realtime.ts（subscribeRealtime）

routes/docs.ts → 仓库 docs/（站内文档读取）
routes/memories.ts → db/index.ts（user_agent_memories）

im/wechat/chat.ts（微信 → AI 桥接）
  ├── db/index.ts
  ├── ai/pi-adapter.ts
  └── im/wechat/ilink.ts

im/wechat/poller.ts
  ├── db/index.ts（wechat_bindings）
  ├── im/wechat/ilink.ts
  └── im/wechat/chat.ts

im/qq/gateway.ts（WS 网关状态机）
  ├── im/qq/api.ts（token / gateway URL）
  └── ws

im/qq/manager.ts（per-user 连接注册表）
  ├── db/index.ts（qq_bindings）
  ├── im/qq/gateway.ts + chat.ts
  └── im/locks.ts

im/qq/chat.ts（QQ → AI 桥接 + 流式回发）
  ├── db/index.ts
  ├── ai/pi-adapter.ts
  ├── im/qq/api.ts（sendC2CText, sendStreamFrame）
  └── im/locks.ts（withUserImLock）

lib/realtime.ts（进程内事件总线）
  └── 纯内存 Map<userId, Set<RealtimeSubscriber>>
```

## 前端组件树

```
App
├── LoginScreen
│     ├── 密码登录（用户名 + 密码输入 / 注册）
│     ├── Passkey 登录（无用户名）
│     └── OIDC 登录（/api/oidc/providers）
├── Sidebar
│     ├── 工作区列表（每个列表首项为「新建」）
│     ├── 会话列表（直接 / 群聊 / 世界模拟，含 Agent 数与未读）
│     ├── 会话搜索对话框
│     └── 用户菜单（关于 / 语言 / 主题 / 后台 / 文档 / 记忆 / 改密 / 登出）
├── ChatPanel
│     ├── MessageList
│     │     └── MessageBubble[]
│     │           ├── AgentAvatar / StandingArt
│     │           ├── ThinkingBlock
│     │           ├── ToolCallsPanel
│     │           ├── AttachmentCard[]
│     │           ├── CardRenderer（chart / stat / table / diagram / form / app / character / state）
│     │           ├── MessageContent（Markdown + Mermaid）
│     │           ├── QuestionBar（ask_user）
│     │           ├── VoicePlayButton
│     │           └── SuggestionChips
│     └── InputBar（+ 菜单：附件 / 工作区 / 无限模式 / 工作流；上下文占比；发送 / 停止）
├── WorkspacePanel（右栏 · 工作区产物文件树）
├── TabbedDialog（文档 / 记忆 / 设置共用外壳）
│     ├── DocsSidebar + DocsViewer
│     ├── MemorySidebar + MemoryManager
│     └── AdminPanelMain（8 个标签页）
│           ├── ConfigTransfer
│           ├── GatewaySettings
│           ├── ExperienceSettings
│           ├── AgentManager
│           ├── McpManager
│           ├── SkillManager
│           ├── UserManager（standAlone 下隐藏）
│           └── ReviewPanel
├── AboutDialog
├── IntroductionDialog（首次使用引导）
├── NewWorkflowDialog（群聊 / 世界模拟配置草稿）
├── LawsEditor / WorldStatesFields（世界编辑）
├── ConversationSearchDialog
├── ImBindDialog → WechatBindPanel / QqBindPanel
├── ChangePinDialog / ChangeUsernameDialog / LinkedAccountsDialog
└── Toast / ErrorBoundary
```

## 关系说明

- 左栏始终是会话列表；文档、记忆、设置、关于、引导与绑定都改为对话框，不再占据主内容区。
- 右栏产物面板直接读会话沙盒（同工作区会话共享 `ws-<id>/`），与聊天内容解耦。
- 管理面板经 `useAdminPanel` 一次性懒加载 `admin/panel` chunk；各标签页共用 `FormField` 与 `useAutoSave`。
- 前端所有状态与数据请求经 `hooks/` + `lib/api.ts`；共享类型来自 `@momoi/shared/types`。
