# ARCHITECTURE — 数据库 Schema

本文是 `docs/ARCHITECTURE.md` 的展开。SQLite DDL 见 `apps/server/src/db/ddl.ts`，Drizzle 定义见 `schema.sqlite.ts` / `schema.pg.ts`。

## 表结构

```sql
conversations
├── id TEXT PRIMARY KEY            -- UUID
├── user_id TEXT NOT NULL          -- 用户名（JWT sub）
├── title TEXT NOT NULL            -- 默认「新对话」
├── agent_id TEXT                  -- 直接对话关联的 Agent
├── type TEXT                      -- 'direct' | 'group' | 'world'
├── created_at / updated_at INTEGER
├── deleted_at INTEGER             -- 软删除时间戳
├── last_read_at INTEGER           -- 未读口径基准
├── workspace_id TEXT              -- 创建时锁定；NULL = 未分组
└── stats TEXT                     -- JSON ConversationStats（状态条快照）

messages
├── id INTEGER/SERIAL PRIMARY KEY
├── conversation_id TEXT FK        -- ON DELETE CASCADE
├── role TEXT                      -- user | assistant | system | tool
├── content TEXT
├── thinking TEXT
├── tool_calls TEXT                -- JSON 工具调用数组
├── trace TEXT                     -- JSON 生成式卡片 / 工具轨迹
├── tool_call_id TEXT
├── suggestions TEXT               -- JSON 建议数组
├── attachments TEXT               -- JSON 附件 / 产物数组
├── agent_id TEXT                  -- 群聊 / 世界发言者
└── created_at INTEGER

settings
├── key TEXT PRIMARY KEY
└── value TEXT
  常用键：
    app_name, app_favicon, app_background
    gateway_source, api_endpoint, api_key
    support_attachments, support_infinite_mode, allow_im_conversations
    show_github, use_external_image_hosting
    context_window
    recommended_questions, followup_questions
    oidc_providers, oidc_registration_open, direct_registration_open
    rate_limit_enabled, rate_limit_generate_per_min, rate_limit_rest_per_min
    instance_weekly_quota_mtok, default_new_user_quota_mtok
    tts_api_endpoint, tts_provider
    jwt_secret
    model, system_prompt             -- 旧版全局配置（已迁移至 agents）

agents
├── id TEXT PRIMARY KEY            -- neutral 角色固定 'neutral-agent'
├── name TEXT
├── model TEXT
├── system_prompt TEXT
├── avatar TEXT
├── standing_art TEXT              -- 立绘（单聊聊天区上半屏）
├── role TEXT                      -- 'default' | 'neutral'
├── created_at INTEGER
├── voice_enabled INTEGER/BOOLEAN
├── voice_sample_url TEXT
└── voice_settings TEXT            -- JSON {speed, pitch}

group_conversation_agents
├── conversation_id TEXT FK
├── agent_id TEXT FK
├── sort_order INTEGER
└── PRIMARY KEY (conversation_id, agent_id)

mcp_servers
├── id TEXT PRIMARY KEY
├── name TEXT
├── url TEXT
├── enabled INTEGER/BOOLEAN
└── created_at INTEGER

users
├── id TEXT                        -- 稳定身份 UUID（唯一索引）
├── username TEXT PRIMARY KEY
├── pin_hash TEXT                  -- 旧 PBKDF2，仅透明迁移
├── first_login_at / last_login_at INTEGER
├── last_active_at INTEGER
├── banned INTEGER/BOOLEAN
└── weekly_quota_mtok INTEGER      -- NULL/0 = 不限制

usage_ledger                       -- 周额度账本（纯追加）
├── id INTEGER PRIMARY KEY AUTOINCREMENT
├── user_id TEXT                   -- 空串 = 实例总额度
├── conversation_id TEXT
├── tokens INTEGER                 -- μtoken（1e6 μtoken = 1 token）
├── estimated INTEGER              -- 是否含字符估算
├── week_start INTEGER             -- 归属自然周周一 00:00（本地时区）
└── created_at INTEGER

oidc_identity_links
├── id TEXT PRIMARY KEY
├── user_id TEXT                   -- 稳定 user id
├── provider TEXT
├── provider_sub TEXT
├── raw_profile TEXT
├── created_at INTEGER             -- epoch ms
└── UNIQUE (provider, provider_sub)

passwords / webauthn_credentials / refresh_tokens
  -- homura auth 表；列名与 @homurajs/auth stores 原生 SQL 对齐（见 module-auth.md）

wechat_bindings
├── user_id TEXT PRIMARY KEY
├── bot_token TEXT
├── wechat_user_id TEXT
├── conversation_id TEXT
├── pending_conversation_id TEXT
├── updates_buf TEXT
├── session_expired INTEGER/BOOLEAN
└── created_at INTEGER

qq_bindings                        -- 与微信正交；按 (user, agent) 隔离
├── user_id TEXT
├── agent_id TEXT
├── app_id TEXT
├── app_secret TEXT                -- 明文，API 不回显
├── conversation_id TEXT
├── status TEXT                    -- 'connected' | 'error'
├── error TEXT
├── group_enabled INTEGER/BOOLEAN
├── created_at / updated_at INTEGER
└── PRIMARY KEY (user_id, agent_id)

qq_group_conversations
├── app_id TEXT
├── group_openid TEXT
├── conversation_id TEXT FK
├── created_at INTEGER
└── PRIMARY KEY (app_id, group_openid)

user_agent_memories
├── id TEXT PRIMARY KEY
├── user_id TEXT
├── agent_id TEXT
├── content TEXT                   -- 上限 4000 字符
├── source TEXT                    -- 'agent' | 'user'
└── created_at INTEGER

workspaces                         -- 会话分组（文件夹语义）
├── id TEXT PRIMARY KEY
├── user_id TEXT
├── name TEXT
└── created_at / updated_at INTEGER

worlds                             -- 与 conversations 1:1
├── conversation_id TEXT PRIMARY KEY FK ON DELETE CASCADE
├── laws TEXT                      -- 世界法则（每轮注入）
├── states TEXT                    -- JSON WorldStateDef[]
├── state_values TEXT              -- JSON {agentId: {属性: 值}}
└── created_at / updated_at INTEGER
```

## 索引

```sql
CREATE INDEX idx_messages_conv          ON messages(conversation_id, created_at);
CREATE INDEX idx_messages_agent         ON messages(agent_id);
CREATE INDEX idx_conversations_user     ON conversations(user_id, updated_at);
CREATE INDEX idx_group_conv_agents_conv ON group_conversation_agents(conversation_id);
CREATE INDEX idx_user_agent_memories    ON user_agent_memories(user_id, agent_id);
CREATE INDEX idx_usage_ledger_week      ON usage_ledger(week_start, user_id);
CREATE INDEX idx_usage_ledger_user      ON usage_ledger(user_id, created_at);
```

## 存储约束

- 默认 SQLite（node:sqlite）：单文件 `data/momoi.db`，`synchronous=FULL`，每次 commit 由 SQLite fsync；显式 `PRAGMA foreign_keys=OFF`，级联由路由层处理。
- PostgreSQL：`DATABASE_URL` + `DATABASE_USER` + `DATABASE_SECRET` 同时存在时启用；连接池 max 5；启动执行 `CREATE TABLE IF NOT EXISTS` + `ADD COLUMN IF NOT EXISTS` 增量迁移。
- 两套 Schema 导出统一的 `db` 对象与表定义，业务层不感知后端差异。
- 会话内容软删除；`workspace_id` 永不 UPDATE；工作区删除后成员会话的 `workspace_id` 可悬空，读取按未分组处理。
