# Spec — 安全密钥 / Passkey（FIDO2）

## 要构建什么

momoi 的 Passkey / FIDO2 登录与密钥管理，内部使用 `@homurajs/auth/webauthn` 的
`WebAuthProvider`，路由保持 momoi 的 `/api/user/webauthn/*` 薄封装与错误信封。

- 同一用户可绑定多把密钥（1:N）
- 支持无用户名（discoverable credential / passkey）登录
- 密钥可列表 / 改名 / 删除；删除最后一把时检查是否还有密码/OIDC
- 登录 challenge 绑定稳定 HttpOnly cookie `momoi_wa_bind`（防登录 CSRF）

## 配置

**默认开启，不通过环境变量配置。** RP 上下文按请求推导：

| 字段 | 取值 |
|---|---|
| `rpId` | 访问域名（`Host` / `X-Forwarded-Host`，去掉端口），如 `momoi.example.com` |
| `rpName` | 注册用户的用户名（系统钥匙串里可区分同实例的不同账号） |
| `origin` | 当前站点（`X-Forwarded-Proto` + `Host`）；生产只认该 origin |

- dev / 本机（`NODE_ENV !== 'production'` 或 host 为 `localhost` / `127.0.0.1`）放宽：
  额外接受 `http(s)://localhost:5173`、`http(s)://localhost:11408` 与请求 `Origin` 头，
  兼容 Vite 代理（`changeOrigin`）导致 Host 与浏览器 origin 不一致。
- 浏览器不接受 IP 作为 rpId：dev 请用 `localhost`（而非 `127.0.0.1`）；
  通过裸 IP（如 `http://10.0.0.10:11408`）访问时 Passkey 不可用，部署在 HTTPS 域名后即可正常使用。
- challenge 存储为进程内单例，provider 按请求新建（rpId / origin 各自不同），
  options 与 verify 命中同一份 challenge。

客户端依赖：`@simplewebauthn/browser`（web）；服务端 `@simplewebauthn/server`（server）。
注册策略：`residentKey: 'required'`、`userVerification: 'preferred'`、`attestationType: 'none'`。

## 路由（JSON）

| 方法 | 路径 | 认证 | 说明 |
|---|---|---|---|
| POST | `/api/user/webauthn/register/options` | 需登录 | 返回 registration options + `challengeKey` |
| POST | `/api/user/webauthn/register/verify` | 需登录 | body `{ response, displayName?, challengeKey? }` |
| POST | `/api/user/webauthn/login/options` | 匿名 | 返回 authentication options + `challengeKey`，下发 bind cookie |
| POST | `/api/user/webauthn/login/verify` | 匿名 | body `{ response, challengeKey?, userId? }`；成功签发双 cookie |
| GET | `/api/user/webauthn/credentials` | 需登录 | 列表（displayName/deviceType/backedUp/createdAt/lastUsedAt） |
| POST | `/api/user/webauthn/credentials/rename` | 需登录 | body `{ credentialId, displayName }` |
| POST | `/api/user/webauthn/credentials/delete` | 需登录 | body `{ credentialId }`；最后一把且无其它登录方式 → 409 |

错误码：`WEBAUTHN_FAILED`（`params.detail`）、`WEBAUTHN_LAST_CREDENTIAL`。

## 存储

`webauthn_credentials`（与 homura 列名一致，momoi 手写 DDL）：
`id / user_id / public_key / counter / device_type / backed_up / transports / display_name / created_at / last_used_at`；
索引 `webauthn_creds_user_idx (user_id)`。

## UI

- 登录页：`使用通行密钥登录`（无用户名；`startAuthentication`）
- 侧栏用户菜单 → 「安全密钥」：列表 / 添加（`startRegistration`）/ 改名 / 删除

## 验收

- [x] 服务端 provider 真实 ceremony（homura `provider.real.test.ts`）
- [x] homura 路由 bind cookie / Origin / 最后一把守卫（homura `routes.test.ts`）
- [ ] momoi 薄路由 + 真实 authenticator 手测（Chrome Virtual Authenticator：注册两把、无用户名登录、改名、删除）
- [ ] 旧库升级后管理页可正常列出/新增密钥
