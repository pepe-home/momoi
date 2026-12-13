# ARCHITECTURE — 数据流

本文是 `docs/ARCHITECTURE.md` 的展开。SSE 事件与接口的权威契约见 `docs/specs/module-chat.md`。

## 聊天消息流（SSE · 直接对话）

```
用户输入 → POST /api/chat
  → userAuthMiddleware 验证 JWT
  → 生成桶限流 / 周额度检查（lib/quota.ts + requestGate）
  → 确定 Agent（agent_id 参数或默认 Agent）
  → 草稿态：服务端创建会话；已有会话直接使用
  → 保存用户消息到 DB
  → 加载历史消息（最近 20 条）
  → 解析附件
  → runPiAgentLoop()
    → 加载跨会话用户记忆（最近 30 条；中立 Agent / 身份未知 / QQ 群聊时跳过）
    → buildChatSystemPrompt()（人设 + 记忆 + 规则 + 场景 + 环境 + 技能摘要）
    → createToolAdapter()（内置工具 → Pi AgentTool；按上下文增删）
    → createStreamFn()（ai/provider.ts 或 WorkBuddy）
    → runAgentLoop()（Pi 原生循环，工具并行执行）
      → SSE：token / thinking / tool_call / tool_result / card / stats
      → suggestions 围栏扣留
      → done（完整回复 + 建议）
  → 保存助手消息与统计快照
  → 无限模式：generateNeutralFollowUp() → follow_up → 重新加载历史 → 新一轮
```

## 群聊消息流（SSE）

```
用户输入 → POST /api/chat（conversation_type: 'group'）
  → 创建 / 获取群聊会话与成员
  → orchestrateGroupChat()
    → 中立 Agent 裁决本轮参与成员（用户点名者强制参与）
    → 随机打乱未点名 Agent 顺序
    → 每个 Agent 依次：
      → prepareGroupHistory()（前序回复以 user 角色 + 名字前缀注入）
      → runPiAgentLoop()
      → SSE：agent_start → token/thinking/tool_call → agent_done
      → @mention 拦截：被点名 Agent 立即应答
    → SSE：group_done
```

## 世界模拟流

```
创建 / 编辑世界 → POST/PATCH /api/worlds
  → 法则写入 worlds.laws
  → 状态定义写入 worlds.states，当前值写入 worlds.state_values
对话轮次：
  → 每轮把法则 + 当前状态注入系统提示
  → 角色可经 update_state 工具即时修改自身或他人状态
  → 轮末由中立 Agent 以「世界裁决者」身份复核补结算
  → 变更以 state 卡（引擎合成）呈现，并持久化到消息 trace
```

## 微信消息流（轮询器 + 桥接）

```
startWechatPoller()（启动时自动开始）
  → 遍历 wechat_bindings，检查 updates_buf
  → 新消息 → handleWechatMessage()
    → messageId 去重（5 分钟窗口）
    → 用户级并发锁（同一用户串行）
    → 校验 sender（绑定的 wechat_user_id）
    → 处理 /clear /new /reset
    → 加载绑定会话 → 保存用户消息 → 加载历史
    → runPiAgentLoop()（无 SSE 输出）
    → 保存助手回复
    → sendMessage()（iLink，指数退避重试）
      → errcode=-14 → 标记 session_expired
      → 失败 → 写入系统消息
```

## QQ 消息流（WS 网关 + 流式桥接）

```
initQqBots()（启动时恢复所有绑定连接）
  → im/qq/manager.ts per-user 注册表（幂等启停，锁串行化）
  → QQGatewayConnection
    → getAccessToken + /gateway → WS 出站连接
    → HELLO / 心跳 / IDENTIFY / RESUME；4914/4915 致命停连
    → DISPATCH: C2C_MESSAGE_CREATE / GROUP_AT_MESSAGE_CREATE → handleQqMessage()
      → messageId 去重
      → 跨渠道用户级锁（withUserImLock，与微信共享）
      → 新鲜度守卫：重读绑定行，app_id 不符即丢弃
      → 处理内置命令
      → runPiAgentLoop()（token 增量喂 QqStreamSender，网页端同步）
      → 保存助手回复
      → 流式回发；失败降级分片 / 一次性发送
```

## OIDC 认证流

```
用户打开应用
  → LoginScreen 显示提供商（GET /api/oidc/providers）
  → GET /api/oidc/:providerId/login
    → 生成 state + HttpOnly Cookie
    → 重定向授权页
  → 回调 GET /api/oidc/callback?code&state
    → 校验 state
    → discovery 解析端点 → OidcClient code 换 token → id_token 验签（HS256/JWKS）→ userinfo
    → 查询 oidc_identity_links
      ├── 已绑定 → 签发 homura session cookie → 回 SPA
      ├── 已登录未绑定 → link 到当前稳定 user id
      └── 新用户 → 检查 oidc_registration_open
            ├── 开放 → 注册页（link / create，一次性 pending 票据）
            └── 关闭 → 错误
  → POST /api/oidc/register
    → action=link：验证已有账号密码（旧 PIN 透传）+ 绑定 + 签发 session
    → action=create：创建用户（稳定 id）+ 设置密码 + 绑定 + 签发 session
```

## 多设备实时同步流（SSE 事件通道）

```
设备 A：GET /api/events?device_id=xxx（SSE 长连接）
  → userAuthMiddleware → subscribeRealtime(userId, deviceId)
  → 15s keepalive

设备 B：POST /api/chat（同一 userId）
  → broadcastStream(userId, originDeviceId, data)
    → publish() 跳过来源设备
    → 设备 A 收到 { type: 'stream', conversation_id, event }

会话操作广播：
  → broadcastConversationSync → conv_sync → 刷新侧栏
  → broadcastConversationChanged → conv_changed → 重新拉取消息
  → broadcastGroupMembers → group_members → 同步成员
  → broadcastUnreadUpdate → unread_update → 更新未读数
```

## SSE 事件类型（常用）

```typescript
type ServerMessage =
  | { type: 'conversation_id'; id: string }
  | { type: 'user_message_id'; id: number }
  | { type: 'token'; text: string; agent_id?: string; agent_name?: string }
  | { type: 'thinking'; text: string; round?: number; agent_id?: string; agent_name?: string }
  | { type: 'tool_call'; id?: string; name: string; input: Record<string, unknown>; agent_id?: string; agent_name?: string }
  | { type: 'tool_execution_start'; id?: string; name: string; input: Record<string, unknown>; agent_id?: string; agent_name?: string }
  | { type: 'tool_result'; id?: string; name: string; summary: string; artifacts?: Array<{ filename: string; displayName: string; mimeType: string; downloadUrl: string }>; agent_id?: string; agent_name?: string }
  | { type: 'card'; id?: string; card: CardDescriptor; agent_id?: string; agent_name?: string }
  | { type: 'agent_start'; agent_id: string; agent_name: string }
  | { type: 'agent_done'; agent_id: string; agent_name: string; reply: string; suggestions: string[] }
  | { type: 'group_start'; agent_ids: string[] }
  | { type: 'group_done'; infinite?: boolean }
  | { type: 'follow_up'; text: string }
  | { type: 'infinite_mode_off' }
  | { type: 'done'; reply: string; suggestions: string[]; agent_id?: string; agent_name?: string; infinite?: boolean }
  | { type: 'stats'; stats: ConversationStats }
  | { type: 'voice_segment'; message_id: number; index: number; total: number; url: string }
  | { type: 'voice_done'; message_id: number; total_segments: number }
  | { type: 'error'; code: string; params?: Record<string, string | number>; agent_id?: string; agent_name?: string }

// GET /api/events 实时事件
| { type: 'stream'; conversation_id: string; event: ServerMessage }
| { type: 'conv_sync' }
| { type: 'conv_changed'; conversation_id: string }
| { type: 'group_members'; conversation_id: string }
| { type: 'unread_update'; conversation_id: string; unread_count: number }
```

## 配置数据流

```
环境变量 (.env)
  ↓ 启动时读取
lib/config.ts → env 对象（不可热更新）
  ADMIN, JWT_SECRET, OPENAI_BASE_URL, OPENAI_API_KEY, OPENAI_MODEL, PORT
  ↓ 作为默认值
SQLite / PostgreSQL settings 表（可热更新）
  ↓ 管理员通过 PUT /api/admin/config 修改
getConfig() → 运行时配置（DB 优先）
  ↓
AppConfig：
  app_name, app_favicon, app_background
  gateway_source, api_endpoint, api_key
  context_window, support_attachments, support_infinite_mode
  allow_im_conversations, show_github, use_external_image_hosting
  recommended_questions, followup_questions
  oidc_providers, oidc_registration_open, direct_registration_open
  rate_limit_enabled, rate_limit_generate_per_min, rate_limit_rest_per_min
  instance_weekly_quota_mtok, default_new_user_quota_mtok

Agent 级配置（agents 表）：
  model, system_prompt, avatar, standing_art,
  voice_enabled, voice_sample_url, voice_settings

TTS 配置（settings 表）：tts_api_endpoint, tts_provider
```

## 用户认证流

```
用户打开应用
  → sessionMiddleware 验 access / 透明 rotate
  → momoiIdentityBridge 按 claims.sub 查 users、查封禁 → 注入 userId/username
  → 无身份 → LoginScreen
    → 输入用户名
    → GET /api/user/status → 有密码（含旧 PIN）？
      → 有 → POST /api/user/verify → Set-Cookie homura_at/homura_rt
      → 无 → POST /api/user/register → Set-Cookie
    → 或 Passkey：/api/user/webauthn/login/options → verify → Set-Cookie
  → 客户端仅存 username（非机密）；不再有 expires_at 调度器
```

## 管理员鉴权流

```
管理员登录（普通用户密码 / Passkey / OIDC）→ homura session
  → adminAuthMiddleware：userId 存在 + isAdmin(username)
  → 名单内放行；无效/封禁 token 401；名单外 403
客户端入口：GET /api/user/me → { username, is_admin }
  → 管理面板经 useAdminPanel 打开 #/settings/{tab}
  → 非管理员直输 #/settings 被路由守卫遣返
```
