# ADR-D78：认证内核换装 homura auth——稳定 user id + password/OIDC/FIDO2

- 日期：2026-12-13
- 状态：已采纳
- 背景：ADR-D63 第二部分曾评估「换装 homura app-kit/auth」并结论不换装，理由之一是 homura auth
  当时没有本地凭据能力、且 momoi 用可变 `username` 当主键。此后 homura auth 补齐了
  `PasswordProvider`（scrypt）、多凭证 WebAuthn（1:N + 多密钥/无用户名）、OIDC JWKS 非对称验签；
  momoi 又需要 FIDO2 硬密钥登录。原先的拒绝前提已不成立。
- 考虑过的方案：
  - ❌ 继续自管 PIN + 自研 OIDC，仅旁挂 WebAuthn：认证逻辑三套并存，长期维护成本最高。
  - ❌ 保留 username 当身份 id：改名需级联 auth 表并强制重登，且与 homura `session.sub` 语义冲突。
  - ✅ 稳定 `users.id` + 全量换装 homura provider/session/store：业务表关联 id，username 仅展示。
- 决策：
  1. `users.id`（UUID，唯一索引）成为身份锚点；`conversations`/`user_oidc_bindings`/
     `wechat_bindings`/`qq_bindings`/`user_agent_memories`/`usage_ledger`/`workspaces`
     的 `user_id` 全部迁移为 id；`/rename` 只改 `users.username`。
  2. 密码：homura `PasswordProvider`（scrypt）。旧 PBKDF2 PIN **透明迁移**——首次成功验证后
     以同一 secret 写 scrypt，此后只认密码；已有密码记录时绝不回退 PIN。新密码至少 8 位。
  3. 会话：homura `SessionManager` 双 cookie（`homura_at`/`homura_rt`）+ 全局
     `sessionMiddleware`；`momoiIdentityBridge` 把 claims.sub → `userId`/`username` 并逐请求查 banned。
  4. OIDC：保留 momoi 多 provider 动态配置与 SPA 注册流程；协议/验签用 homura `OidcClient`
     （discovery 驱动 HS256/JWKS），注册 pending 票据防伪造。非标 provider 通过
     `requireIdToken:false`/`requireUserinfo:false` 保持兼容。
  5. FIDO2：新增 `webauthn_credentials` 表与 `/api/user/webauthn/*` 薄路由；支持多密钥、
     无用户名登录、密钥改名/删除；challenge 绑定稳定 HttpOnly cookie；删除最后一把前检查
     密码/OIDC。
  6. 迁移：`migrateAuthV1` 在启动时事务化、幂等执行；历史 rename 孤儿按 conversation 关联
     尽量回填，无关联键的 memories 只记录数量。
  7. 依赖：直接引用 npm 上已发布的 `@homurajs/{core,db,auth}@26.12.13`；不再使用本地 tarball。
- 为什么选这个：
  - 一套认证内核（scrypt/refresh rotate/WebAuthn ceremony/OIDC 验签）已被 homura 单测覆盖，
    momoi 只保留 UI/错误码/限流/注册开关等产品策略，符合「机制下沉、策略留 App」。
  - 稳定 id 让改名不再影响会话与业务关联，补上 ADR-D63 明确列出的换装前置条件 ③。
- 后果：
  - 旧 `momoi_token` 不再识别，升级后所有用户需重登一次。
  - `users`/业务表需跑一次启动迁移；旧 `user_oidc_bindings` 保留作回滚。
  - 旧 4-8 位 PIN 仍可作为密码登录（透明迁移），但新设/修改密码要求 ≥8 位。
  - `ADMIN` 名单仍按 username；管理员改名需同步 env。
- 何时重新审视：
  - 需要多实例共享 session/challenge（当前单实例内存 TtlKv）；
  - 需要企业 attestation 合规、或放弃 password/OIDC 只保留 passkey；
  - homura auth 提供稳定 ID 迁移工具后，可清理旧 `user_oidc_bindings` 与 `pin_hash` 列。
