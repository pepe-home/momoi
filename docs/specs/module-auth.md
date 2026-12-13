# Spec — 认证系统（Auth）

## 要构建什么

momoi 的认证内核已换装 `@homurajs/auth`（2026-12，ADR-D78）：

- **身份锚点**：`users.id`（稳定 UUID）。所有业务表 `user_id` 关联它；`username` 仅用于登录与展示，改名不再级联业务表。
- **登录方式**：密码（homura `PasswordProvider`，Node scrypt）+ Passkey/FIDO2（homura `WebAuthProvider`，支持多密钥与无用户名登录）+ OIDC（homura `OidcClient`，支持 HS256/JWKS 非对称验签）。
- **会话**：homura `SessionManager`（HS256 短 access JWT + opaque refresh rotate + family 复用检测），双 HttpOnly cookie `homura_at` / `homura_rt`。cookie 名与旧 `momoi_token` 不同，升级后所有用户需重登一次。
- **旧 PIN 透明迁移**：PBKDF2 `pin_hash` 仅在首次成功验证时使用一次，随即写成 scrypt 密码；之后永久走 `PasswordProvider`。新密码至少 8 位；旧 4-8 位 PIN 仍可登录（直到用户改密）。

## 架构与代码对应

| 文件 | 职责 |
|---|---|
| `apps/server/src/lib/auth.ts` | homura auth 薄封装：`getAuthBundle()`（SessionManager / PasswordProvider / stores 单例）、`momoiIdentityBridge`、`verifyUserSecret`、`loginUser`、`adminAuthMiddleware` |
| `apps/server/src/middleware/userAuth.ts` | session/bridge 之后的 401 判定（无 token → UNAUTHORIZED；有 token 但无效/封禁 → AUTH_INVALID_TOKEN） |
| `apps/server/src/db/migrate-auth.ts` | 启动期幂等迁移：users.id 回填、业务表 user_id 改写、旧 OIDC 绑定迁移、历史 rename 孤儿恢复 |
| `apps/server/src/routes/user.ts` | `/me`、`/methods`、`/status`、`/verify`、`/register`、`/change-password`、`/refresh`、`/logout`、`/rename`、OIDC bindings |
| `apps/server/src/routes/webauthn.ts` | `/api/user/webauthn/*` 薄路由（注册/登录/多密钥管理） |
| `apps/server/src/routes/oidc.ts` | 多 provider OIDC 登录/回调/注册（内部用 homura `OidcClient`） |
| `apps/server/src/index.ts` | 挂载顺序：error handler → sessionMiddleware → momoiIdentityBridge → restGate → routes |
| `apps/web/src/components/auth/LoginScreen.tsx` | 用户名 → 密码 / 注册 / Passkey / OIDC |
| `apps/web/src/components/settings/SecurityKeysDialog.tsx` | 多密钥列表 / 新增 / 改名 / 删除 |

## 数据模型

### users

| 列 | 说明 |
|---|---|
| `id` | 稳定 UUID（唯一索引 `users_id_uidx`）；auth 会话与所有业务关联都以它为准 |
| `username` | PK，登录名/展示名（可变） |
| `pin_hash` | 旧 PBKDF2 哈希；透明迁移后不再写入 |
| `first_login_at` / `last_login_at` / `last_active_at` / `banned` / `weekly_quota_mtok` | 原有字段不变 |

### auth 表（列名与 homura stores 的原生 SQL 对齐）

- `passwords(user_id PK, password_hash, created_at, updated_at)` —— scrypt，1:1
- `oidc_identity_links(id PK, user_id, provider, provider_sub, raw_profile, created_at)` —— 1:N
- `webauthn_credentials(id PK, user_id, public_key, counter, device_type, backed_up, transports, display_name, created_at, last_used_at)` —— 1:N
- `refresh_tokens(token_hash PK, family_id, sid, sub, expires_at, used_at, profile)` —— session refresh 链

> auth 表时间列为 epoch 毫秒；momoi 既有业务表仍用秒。`MomoiUserStore` 负责换算。

## 行为

### 登录

```
打开应用 → sessionMiddleware 验 access / 透明 rotate
  → momoiIdentityBridge 按 claims.sub 查 users、查封禁 → 注入 userId（稳定 id）/username
  → 无身份 → SPA 显示 LoginScreen
LoginScreen:
  - 用户名 → GET /api/user/status?username= → has_password / 注册开关
  - 已有密码 → POST /api/user/verify { username, password } → 双 cookie
  - 新用户且注册开放 → POST /api/user/register { username, password(≥8) }
  - Passkey → POST /api/user/webauthn/login/options → verify（无用户名 discoverable credential）
  - OIDC → GET /api/oidc/:provider/login
```

### 旧 PIN 透明迁移

`verifyUserSecret(username, secret)`：

1. `PasswordProvider.verify`（用户不存在/无密码记录时走假哈希，时序均衡）；
2. 若失败且无密码记录、`users.pin_hash` 存在且 PBKDF2 校验通过 → `password.setPassword(userId, secret)`；
3. 若已有密码记录，**绝不回退 PIN**（防降级）。

### 改密 / 登出 / 续期

- `POST /api/user/change-password { oldPassword, newPassword }`：旧密码（旧 PIN 可透传）校验 → 写新 scrypt → `revokeUser` 吊销全部 refresh 链 → 给当前会话重签。
- `POST /api/user/refresh`：从 `homura_rt` rotate；middleware 也会透明续期。
- `POST /api/user/logout`：`revokeSession(sid)` + 清双 cookie。
- 前端不再保留 14 天主动续期调度器；多 tab 并发 refresh 由 homura middleware 的单飞逻辑去重。

### 管理员

`ADMIN` env 用户名名单不变。`adminAuthMiddleware` 读 bridge 注入的 `username`；封禁即时生效（每请求查 banned）。配置导出/导入的步进校验改为“重新输入当前密码”（旧 PIN 可透传）。

### 单机模式

`--stand-alone` 下不挂载 OIDC/WebAuthn 路由，bridge 注入固定 `admin` 用户的稳定 id；`/api/user` 仍是极简 `stand-alone` 路由。

## 迁移

`initSqlite` / `initPg` 启动时执行 `migrateAuthV1`（事务、幂等）：

1. `users.id` 加列 + TS 侧 `randomUUID()` 回填 + 唯一索引；
2. 业务表 `user_id` 按 `users.username` 命中改写为 id；
3. 历史 rename 孤儿：`usage_ledger` 经 `conversation_id`、`workspaces` 经 `conversations.workspace_id` 回填；`user_agent_memories` 无关联键，只把无法归属的行数写日志；
4. 旧 `user_oidc_bindings` → `oidc_identity_links`（created_at 秒 → 毫秒），旧表保留作回滚。

> 首次升级后旧 `momoi_token` 不再被识别，所有用户需重登一次。

## 验收

- [x] 旧 PIN 首次登录透明迁移为 scrypt；后续走 PasswordProvider（`auth-password.test.ts`）
- [x] 注册/登录/改密/静默续期/登出
- [x] 封禁即时生效（`auth-ban.test.ts`：同 token 封禁后立刻 401，解封恢复）
- [x] 稳定 id 迁移、业务表改写、孤儿恢复、OIDC 绑定迁移、二次执行幂等（`auth-migration.test.ts`）
- [x] 真实 SQLite 存量库副本迁移通过
- [x] WebAuthn 多密钥/无用户名（homura `provider.real.test.ts` + `routes.test.ts`；momoi 薄路由待真实 authenticator 手测）
