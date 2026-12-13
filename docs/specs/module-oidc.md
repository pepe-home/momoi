# Spec — OIDC 第三方登录

## 要构建什么

OIDC 模块提供第三方身份提供商（IdP）登录能力，使用标准 **OpenID Connect Authorization Code Flow**。
协议与验签由 `@homurajs/auth` 的 `OidcClient` 负责；momoi 保留多 provider 动态配置、
SPA 注册流程、错误码与 `?oidc_error_code=` 信封。

三种场景：

1. **已有绑定直接登录**：`oidc_identity_links` 中已有 (provider, provider_sub) → 直接给本地用户签发 homura session。
2. **已登录绑定新账号**：当前请求已有 session（`c.get('userId')`）→ 自动把该 OIDC 身份绑定到当前稳定 user id。
3. **全新 OIDC 用户注册**：无绑定且未登录 → 若 `oidc_registration_open` 打开，callback 生成一次性
   pending 票据（TtlKv，10min），跳 `/?oidc_register=<token>`；SPA 引导「绑定已有账户」或「创建新账户」。

职责边界：服务端负责 OIDC 协议、验签、绑定与 session；前端负责注册 UI。

## 架构与代码对应

| 文件 | 职责 |
|---|---|
| `apps/server/src/routes/oidc.ts` | 登录发起、回调、注册完成；构造 homura `OidcClient` |
| `apps/server/src/lib/oidc-discovery.ts` | discovery（1h 缓存）、issuer 一致性、端点解析（含覆盖项） |
| `@homurajs/auth` `OidcClient` | id_token 验签（HS256 或 JWKS 非对称）、userinfo、sub 交叉核对 |
| `apps/server/src/db/schema.sqlite.ts` / `schema.pg.ts` | `oidc_identity_links`（homura 表形状） |
| `apps/server/src/lib/config.ts` | `oidc_providers` + `oidc_registration_open` |
| `apps/server/src/db/migrate-auth.ts` | 旧 `user_oidc_bindings` → `oidc_identity_links`（秒→毫秒） |
| `apps/web/src/components/auth/OidcRegisterScreen.tsx` | 注册 UI（link / create，密码而非 PIN） |
| `packages/shared/src/types.ts` | `OidcProvider` 类型 |

## OidcProvider 配置

`oidc_providers` 以 JSON 存在 `settings` 表，`getConfig()` 返回：

```typescript
interface OidcProvider {
  id: string              // 路由路径与绑定记录里的 provider
  name: string            // 前端展示名
  issuer: string          // discovery 基座
  client_id: string
  client_secret: string   // 服务端保管；HS256 同时作验签密钥
  scopes: string          // 默认 openid；服务端补齐 openid
  authorize_url?: string  // 可选覆盖（非标 Provider）
  token_url?: string
  userinfo_url?: string
}
```

## 流程

### 登录发起 `GET /api/oidc/:providerId/login`

1. 从 settings 找 provider；`resolveEndpoints` 拉 discovery。
2. SPA origin：`APP_ORIGIN` 白名单优先，否则回退 `Origin`/`Referer`，最后请求 origin。
3. `redirectUri = <spaOrigin>/api/oidc/callback`。
4. 构造 `OidcClient`：
   - `endpoints` 来自 discovery；`signingAlgs` / `jwksUri` 直接透传（支持 RS256/ES256）；
   - 兼容旧行为：`requireIdToken:false`、`requireUserinfo:false`、按 discovery 选择
     `client_secret_post` / `client_secret_basic`；
   - `mapUser`：`sub←sub / nickname←name / avatarUrl←picture`。
5. `state` 存 TtlKv（一次性、5min），`returnTo` 只接受同源绝对 URL 或 `/` 开头路径（防开放重定向）。
6. 下发短期 HttpOnly cookie：`momoi_oidc_provider`、`momoi_oidc_origin`，302 到 IdP。

### 回调 `GET /api/oidc/callback`

1. 校验 `error` / `state` / `code` / provider cookie。
2. `client.callback({ code, state })`：消费 state → code 换 token → id_token 验签 →
   userinfo（若需要）→ sub 交叉核对。
3. 绑定决策：
   - 已有 link → 查 user、查 banned → `loginUser` → 302 `returnTo`。
   - 已登录（bridge 注入 `userId`）→ `linkStore.create` 绑定当前 user → 302 `returnTo`。
   - 未登录 → 注册开放则生成 pending 票据并 302 到 SPA；否则 `OIDC_REGISTRATION_CLOSED`。
4. 失败统一 `fail()`：清理临时 cookie，302 `/?oidc_error_code=<CODE>&oidc_error_detail=...`。
   `OidcError` 映射：`invalid_state`→`OIDC_INVALID_STATE`、`token_failed`→`OIDC_TOKEN_EXCHANGE_FAILED`、
   `id_token_invalid`/`missing_id_token`/`sub_mismatch`→`OIDC_ID_TOKEN_INVALID` 等。

### 注册 `POST /api/oidc/register`

body `{ token, action: 'link' | 'create', username, password }`：

- `token` 一次性消费（TtlKv），得到 provider/provider_sub/name/picture；伪造/过期 → `OIDC_INVALID_PENDING`。
- `link`：`verifyUserSecret(username, password)`（旧 PIN 可透传）→ 建 link → 登录。
  验密失败时把票据放回，允许重试。
- `create`：注册开关校验 → `userStore.create` → `password.setPassword`（≥8）→ 建 link → 登录。
- 重复绑定 → `OIDC_ALREADY_LINKED`。

## 身份绑定模型

- 表：`oidc_identity_links(id, user_id, provider, provider_sub, raw_profile, created_at)`；
  UNIQUE `(provider, provider_sub)`；`user_id` 是稳定 id。
- 旧 `user_oidc_bindings` 启动迁移后保留作回滚，新代码不再读取。
- 前端绑定列表 API 仍输出 `provider_id` 字段（映射自 `provider`），时间已是毫秒。

## 安全要点

- id_token 验签是信任锚；算法白名单显式传给 `jwtVerify`（防 `alg:none` 降级）。
- HS256 用 clientSecret；非对称用 discovery 的 `jwks_uri`。
- userinfo 与 id_token 同时存在时交叉核对 `sub`。
- 注册 pending 票据替代旧的 query `provider_user_id`（旧流程可被篡改伪造）。
- `returnTo` / SPA origin 做同源校验；`APP_ORIGIN` 白名单可显式锁定。
- 封禁用户登录前检查 `users.banned`。

## 验收

- [x] 已有绑定登录 / 已登录自动绑定 / 新用户 pending 注册
- [x] 旧 PIN 透传的 link 注册
- [x] HS256 与非对称 JWKS 验签（homura `OidcClient` 单测）
- [x] state 一次性消费、错误码信封、banned 拦截
- [x] 旧 `user_oidc_bindings` 迁移到 `oidc_identity_links`（含秒→毫秒）
- [ ] 真实第三方 IdP（非标 provider）手测
