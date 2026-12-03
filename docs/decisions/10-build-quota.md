# DECISIONS

> 分组：构建、单实例与额度。

> 本文件是 `docs/DECISIONS.md` 的展开。字段：日期 / 状态 / 背景 / 考虑过的方案 / 决策 / 为什么选这个 / 为什么不选其他 / 后果 / 何时重新审视。

## ADR-D71：构建与检查统一收敛到 vp（Vite+ 1.4），并按 node-app-starter monorepo 形态对齐

- 日期：2026-10-29
- 状态：已采纳
- 背景（遇到了什么问题）：
  项目已是 pnpm workspace 三包布局（`apps/server` / `apps/web` / `packages/shared`），但工具链仍是拼装式：server 用 tsup、web 用 vite、测试用 vitest、lint 用 ESLint（仅 web），根目录没有统一的 `check`。每个工具各自一套配置文件与版本，接入新包要重复拼装。
- 考虑过的方案：
  未单独记录
- 决策：
  采用 `node-app-starter` 的 node-monorepo 路线约定——构建与检查统一走 vp，同时保持本项目既有的业务形态不变：

  | 项 | 变更前 | 变更后 |
  |---|---|---|
  | server 构建 | `tsup.config.ts` | `apps/server/vite.config.ts` 的 `pack` 块（tsdown），`vp pack` |
  | web 构建/开发 | `vite` 命令 | `vp build` / `vp dev` |
  | 测试 | `vitest run` | `vp test run` |
  | 全仓检查 | 无 | 根 `vite.config.ts`（fmt/lint）+ 各包 `vp check --no-fmt` |
  | 运行时版本 | 无声明 | 根 `.nvmrc` = 24 |
  | `packageManager` 字段 | 无 | 保持无（由 vp 依 lockfile 自动检测） |
- 为什么选这个：
  - 一个 CLI 覆盖 dev / build / pack / test / check，减少四套工具版本与配置漂移
  - vp 自带 oxfmt + oxlint，新增包无需再搭 ESLint 轮子
  - 与 starter 路线保持同构，后续扩展（CLI、子应用）照抄即可
- 为什么不选其他：
  未单独记录。
- 后果：
  - `package.json`×4：新增 `check` 脚本、`vite-plus` 开发依赖；删除 `tsup`、`vitest`、`vite` 直接依赖
  - 新增：根 `vite.config.ts`、`apps/server/vite.config.ts`、`.nvmrc`；删除 `apps/server/tsup.config.ts`
  - `apps/web/tsconfig.json`：类型引用 `vite/client` → `vite-plus/client`
  - 文档：`README.md`、`AGENTS.md`、`docs/ARCHITECTURE.md` 同步构建命令
- 何时重新审视：
  未定义。
- 取舍与偏离：
  - **不做全仓重排**：既有代码按 prettier 风格书写，首次接入 oxfmt 若对全仓 `--fix` 会产出数千行纯格式 diff，淹没真实改动。因此 `check` 统一执行 `vp check --no-fmt`（lint + 类型感知关闭），格式化作为可选动作（`vp check --fix`）渐进引入。
  - **oxlint 仅报错不阻塞**：既有代码在 oxlint 下约 50 条 warning（未用变量、风格类），当前全部为 warning、零 error，CI 不会被卡住；后续逐条清理。
  - **web 的 ESLint 配置保留**：其 rules-of-hooks 是历史白屏事故（bde107b）的护栏，oxlint 的等价规则行为尚未验证，故先并存，不删除。
  - **`deps.neverBundle` 取代 `external`**：tsdown 已弃用 `external`，`pg` / `ws` 改为 `deps.neverBundle`；`@momoi/shared/**` 用 `alwaysBundle` 通配内联（子路径导入 `@momoi/shared/constants` 等也需内联，只写包名会漏）。
  - **`vp test` 不接受 `--passWithNoTests`**：改为 `vp test run`，与既有 `vitest run` 语义一致。

---
## ADR-D72：OAuth2 改造为 OIDC，推翻 D35 的「否决 OIDC」结论

- 日期：2026-10-29
- 状态：已采纳
- 背景（遇到了什么问题）：
  D35 当初把「OIDC 严格模式」列为否决方案，理由是「大量国内/私有 OAuth 提供商不兼容」。
  但该实现留下了四个真实问题：

  1. **无身份断言**：\`provider_user_id\` 靠 \`sub → id → user_id → randomUUID()\` 链式猜测。
     \`randomUUID()\` 兜底意味着非标 Provider 的同一用户**每次登录都生成新 ID**，永远走不进「已有绑定」分支。
  2. **无签名校验**：身份完全取自 userinfo 端点的裸 JSON，一旦该端点被降级或中间人篡改，攻击者可冒充任意用户。
  3. **端点变更靠人工**：IdP 升级后管理员需手工改三个 URL。
  4. **配置面过大**：6 个字段里 3 个可由 discovery 自动获取。

  与此同时，自建的 \`../oidc-dingtalk\`（原 \`oauth2-dingtalk\`）已升级为标准 OIDC Provider：
  暴露 discovery 文档，签发 HS256 签名、\`sub\` = 企业 userid 的 \`id_token\`。
  「不兼容」的顾虑失去了现实基础——我们有了一个标准锚点。
- 考虑过的方案：
  - ❌ 只支持 HS256：实现更简单，但与 Google / Keycloak 等只用 RS256 的 IdP 不兼容。改为双路径后两种 Provider 都能接
  - ❌ 彻底删掉手填 URL：会让不发 discovery 的非标 Provider 无法接入。保留为覆盖项，且 \`authorize_url\` + \`token_url\` 同时存在时**完全跳过 discovery**（不发网络请求）
  - ⚠️ **nonce 不做校验**：\`oidc-dingtalk\` 无状态，无法把 nonce 绑进 id_token（其 README 明确声明）。CSRF 由 state 独立承担；\`aud\` + 签名 + 全链 TLS 对自用场景足够
  - ⚠️ HS256 下 \`client_secret\` 既是凭据又是验签密钥，要求 Provider 与 RP 共享同一秘密。对第三方 IdP 应优先用非对称算法
- 决策：
  全面改用 OIDC，废弃 OAuth2。

  | 维度 | 决策 |
  |---|---|
  | 配置 | 主填 \`issuer\` + 凭证；三个 URL 降为可选覆盖项 |
  | 端点 | discovery 自动获取，进程内缓存 1h，校验 \`doc.issuer\` 一致 |
  | 身份 | **验签后的 id_token.sub**；无 id_token 时回退 userinfo，二者都无 \`sub\` 则报错（不再 randomUUID） |
  | 验签 | HS256 → clientSecret 作对称密钥；RS256/ES256 → JWKS 公钥。按 discovery 声明自动选择 |
  | 命名 | 表名 / 错误码 / 路由 / i18n / 文案全部 OAuth2 → OIDC |
- 为什么选这个：
  - id_token 的 iss / aud / exp 由密码学校验，比「信任 userinfo 裸 JSON」强度高一个数量级
  - \`sub\` 语义唯一确定，消除了 randomUUID 造成的重复注册
  - discovery 让 IdP 升级对 RP 透明
  - \`algorithms\` 白名单显式传入 \`jwtVerify\`，杜绝 \`alg: none\` 降级
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - 共享层：\`OidcProvider\` 类型；\`OAUTH_*\` → \`OIDC_*\`（含新增 \`OIDC_ID_TOKEN_INVALID\`）
  - 服务端：新增 \`lib/oidc-discovery.ts\`、\`lib/oidc-verify.ts\`；\`routes/oauth.ts\` → \`routes/oidc.ts\`
  - 前端：\`OidcRegisterScreen\`；管理端供应商表单由三 URL 输入合并为 issuer 输入
  - 测试：新增 \`oidc-verify.test.ts\`（密钥 / iss / aud / 过期 / 算法降级）、\`oidc-discovery.test.ts\`（缓存 / issuer 校验 / 覆盖项）
  - 文档：\`module-oauth.md\` → \`module-oidc.md\` 全文重写；D35 同步修订
- 何时重新审视：
  未定义。
- 迁移策略：
  - **数据库**：SQLite 启动时幂等执行 \`INSERT OR IGNORE INTO user_oidc_bindings SELECT * FROM user_oauth_bindings\`；
    **旧表保留不删**，已部署实例可回退。PG 需手动 \`ALTER TABLE ... RENAME TO\`
  - **配置键**：读取时优先新键、回退旧键（\`oidc_providers\` ← \`oauth_providers\`，\`oidc_registration_open\` ← \`oauth_registration_open\`），
    写入只写新键——升级实例配置不丢，首次保存后自然迁移
  - **升级影响**：旧 \`oauth_providers\` 里存的是三个 URL 而没有 \`issuer\`，迁移后这些条目需要管理员补填 issuer 才能使用

---
## ADR-D73：内置上游登录改用纯 HTTP，服务器不再需要浏览器

- 日期：未记录
- 状态：已采纳
- 背景（遇到了什么问题）：
  WorkBuddy 的扫码登录此前依赖 `playwright-core` 拉起无头系统浏览器
  打开腾讯登录页截获微信二维码。`playwright-core` **不自带浏览器**，服务器上通常
  也没有 Edge / Chrome，因此部署到服务器后在「获取二维码」这一步必然失败。项目定位
  是自托管服务器部署，这条依赖等于让核心功能在生产环境不可用。
- 考虑过的方案：
  - ❌ 在服务器安装 Chromium 并要求部署流程承担：体积 +300MB、构建更慢，且与「最小部署」冲突
  - ❌ 让管理员复制链接到本机浏览器完成登录：WorkBuddy 可作为最终回退保留，但不应是主路径
  - ⚠️ 协议是逆向所得：上游改版会让扫码失败。二维码获取失败以可读错误呈现，
    WorkBuddy 面板额外提供「复制登录页链接 + 在浏览器打开」回退
- 决策：
  登录链路改为纯 HTTP 复刻，移除 `playwright-core` 依赖与
  `lib/headless-browser.ts`。

  **WorkBuddy 微信二维码**（已对线上逐跳验证）：
  `openid-connect/auth` 建立 Keycloak 会话 Cookie → `console/auth/wechat-url`
  取微信授权地址 → `open.weixin.qq.com/connect/qrconnect` 页面提取 uuid →
  `/connect/qrcode/<uuid>` 下载二维码 JPEG → `/connect/l/qrconnect` 轮询
  扫码状态（408 未扫 / 404 已扫 / 405 已确认 / 402 失效）。
  `wechat-url` **必须先建会话**，否则 502「failed to create wechat authorization url」。
- 为什么选这个：
  见「决策」
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - server：重写 `ai/workbuddy/wechat-qr.ts`；删除 `lib/headless-browser.ts`；
    `package.json` 移除 `playwright-core`
  - 配置：新增 `WORKBUDDY_AUTH_URL_BASE` / `REALM` / `CONSOLE_CLIENT_ID` /
    `WECHAT_CLIENT_ID` / `WECHAT_IDP_HINT` / `LOGIN_REQUEST_TIMEOUT_MS`；
    `WORKBUDDY_BROWSER_*` 标记弃用
  - 前端：二维码阶段文案改为「正在获取二维码」；不可用时提供可复制链接
    （局域网 http 下 `navigator.clipboard` 不可用，退回 `execCommand`）
- 何时重新审视：
  未定义。
- 过程中的教训：
  - 纯 HTTP 化时漏掉了 OAuth 回跳（原浏览器方案由浏览器自动完成），导致 WorkBuddy
    扫码后平台 state 永远停在 pending。表现为「扫码后没反应」，且微信长轮询本身正常。

---
## ADR-D74：WorkBuddy 登录最终落实为纯 HTTP，彻底移除浏览器依赖

- 日期：未记录
- 状态：已采纳
- 背景（遇到了什么问题）：
  D73 一度把 APISIX 的 401 归因于 TLS 指纹 / device-token，并回退到服务端
  无头 Chromium。实测推翻了两点：curl_cffi 的多种浏览器指纹全部 401；带上真实
  TDID `x-device-token` 依然 401。真正的原因在**会话 Cookie 的获取方式**上。
- 考虑过的方案：
  - ❌ 服务端无头 Chromium（D73 方案）：可用但重，服务器需装约 300MB 浏览器；
    纯 HTTP 方案验证后已回退该依赖
  - ❌ 逆向 TDID：SDK 混淆 + WASM + 浏览器指纹，成本远高于收益，且实测非必需
- 决策：
  见补充说明
- 为什么选这个：
  见「决策」
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - server：`ai/workbuddy/wechat-qr.ts` 重写为纯 HTTP；`token-manager` 登录编排改为
    扫码确认后直接调 `completeLogin()`；删除 `lib/headless-browser.ts` 与 `playwright-core` 依赖
  - 配置：新增 `WORKBUDDY_REALM` / `CONSOLE_CLIENT_ID` / `WECHAT_CLIENT_ID` / `WECHAT_IDP_HINT`；
    `WORKBUDDY_BROWSER_*` 保留但已不使用
  - 测试：二维码用例改为纯 HTTP 契约测试（含二维码来源域名校验）
- 何时重新审视：
  未定义。
- 最终链路（全程纯 HTTP，已线上验证换取 accessToken）：
  1. 用 `/console/accounts/.apisix/redirect` 作为 `redirect_uri` 建立 Keycloak 会话，
     state 用 32 位 hex；
  2. `console/auth/wechat-url` 取微信授权地址 → qrconnect 页面提取 uuid → 下载二维码；
  3. 微信确认后带 code 回跳 broker，跟随 Keycloak 重定向链，落到
     `.apisix/redirect?...&code=…` —— **该响应下发 `session` 与 `session_2`**；
  4. **立即** `POST /console/login/enterprise?state=<第 1 步的 state>` 换取 accessToken。
- 关键发现：
  - 换票接口是 `/console/login/enterprise`，不是 `/v2/plugin/auth/token`（后者是桌面客户端链路，
    网页登录下永远 `11217 pending`）。
  - `.apisix/redirect` 的响应若继续跟随到 `/console/accounts`，平台会清空
    `session`/`session_2`（`set-cookie: session=; session_2=;`），因此必须在拿到后立刻换票。
  - `x-device-token`（字节 TDID SDK 生成，1062 字符、每次不同、依赖 WebAssembly 与浏览器指纹）
    **并非必需**——带与不带都能成功换票，故不在服务端复现。
  - 微信登录必须绑定到 apisix 那条 OIDC 流程；绑定到 `/login` 流程时回跳落到登录页，
    永远拿不到 `session_2`。

---
## ADR-D75：智能体立绘采用「绝对定位占位层 + 高度扣减消息层」，而非重构 ChatPanel

- 日期：2026-10-30
- 状态：已采纳
- 背景（遇到了什么问题）：
  每个智能体原本只有头像，聊天背景由全局 `app_background` 统一提供，无法让角色「站」在对话里。需求是新增**立绘**：展示在聊天窗口上半部分 40%，**独立占据空间**，消息气泡只在下半屏滚动、不可浮于其上。
- 考虑过的方案：
  - ❌ flex 兄弟占位：40% 基准失真，空态与 `justify-end` 交互复杂
  - ❌ 百分比 `marginTop` 推开消息层：移动端实测错位（见上）
  - ✅ **后续修订（同日）**：`object-contain` 会让人物缩在 40% 区域内、四周露出画布留白，观感上「身体很小」。改为按 **cover 渲染并对齐非空像素边界**：canvas 扫描 alpha 通道求包围盒，缩放使内容高 = 容器高，上沿贴顶、下沿贴底；宽度溢出由 `overflow` 裁切。
  - ⚠️ 该方案**不能**设 `crossOrigin='anonymous'`：图床（cloudflareimg.cdn.sn）无 CORS 头，带上会让图片直接加载失败（实测回归）。不设时跨域画布被污染、`getImageData` 抛 `SecurityError`，此时降级为标准 cover。
  - ❌ 柔边遮罩（初版）：cover 填充后已无留白，遮罩只会让边缘发虚并削掉头顶，已移除
  - ❌ 立绘区覆盖背景：会在上半屏形成生硬色块
  - ❌ 群聊也显示立绘：群聊多角色轮转，没有唯一的「当前角色」，立绘与发言者不对应会造成困惑
- 决策：
  不重构 ChatPanel 的 DOM 结构，只在同一层 `<div>` 上按 `showStandingArt` 切换 className：

  - 立绘层：`absolute inset-x-0 top-0 z-[5] pointer-events-none`，高度写入 CSS 变量 `--standing-art-h`；
  - 消息层：有立绘时换成 `.standing-chat-layer`（`absolute inset-x-0 bottom-0` + `height: calc(100% - var(--standing-art-h))`），无立绘时 className 与改动前**逐字相同**。
- 为什么选这个：
  - 立绘层用**绝对定位**而非 flex 兄弟：参与 flex 会让 `40%` 变成相对「剩余空间」，还要与 `justify-end`、空态、底部悬浮区抢高度；绝对层与消息层互不参与对方布局，且 `overflow` 裁剪天然保证气泡不越界——这正是需求语义。
  - 消息层用 **`height: calc(100% - …)` 而非 `top` / `marginTop` 的百分比**：CSS 中百分比 margin/top 参照包含块**宽度**，而小屏立绘高度是 `min(40%, max(180px, calc(100% - 420px)))` 相对**高度**算的，实测两者数值不等（移动端消息区错位进立绘 180px）。让两者同以高度为参照后，桌面/移动端分割线都严格对齐（`scrollerTop === artBottom`）。
  - 未配置立绘时**零回归**：className 逐字复用，不"顺手统一"两条路径。
  - `isMobile` 必须由 App.tsx 传入：项目硬约束是禁用 CSS 媒体查询（钉钉内置内核会丢弃响应式规则）。
  - 配置导入的中立 Agent 忽略 warning **复用** `CONFIG_IMPORT_NEUTRAL_AVATAR_IGNORED` 而非新增错误码：语义同属「中立 Agent 的视觉身份字段不可导入修改」，`path` 已能精确定位到 `agents[i].standing_art`；新增码要同步枚举、状态码表、三份 i18n 与枚举一致性测试，收益仅为一句更精确的文案（本次把该码文案泛化为「头像/立绘」）。
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - DB：`agents` 新增 `standing_art TEXT NOT NULL DEFAULT ''`（SQLite try/catch ALTER、PG `ADD COLUMN IF NOT EXISTS`）
  - server：`config.ts` CRUD、`CreateAgentOptions`、`cdn.ts#maybeCdnifyDataUrl`（抽出 admin.ts 两处重复块）、`admin.ts` 中立保护加 `delete body.standing_art`、`app.ts` 摘要透出、`config-transfer.ts` 全链路（含 `AGENT_KEYS` 白名单）
  - web：`StandingArt` 组件、ChatPanel 布局分支、`ImageUploadField` 组件、AgentManager 接入、三份 i18n
  - 测试：`config-transfer.test.ts` 新增 2 个用例（立绘全链路、导出→导入幂等锁白名单），并做反向验证（移除白名单键时用例确实失败）
- 何时重新审视：
  未定义。
- 顺带清偿的技术债：
  `createAgent` 原有 9 个位置参数，再加立绘字段会陷入「插参数导致 UUID 写进立绘字段」的错位风险。本次改为单一 options 对象（`CreateAgentOptions`），并删除了 `TransferDeps` 处历史遗留的 `as TransferDeps['createAgent']` 强转——签名自然对齐，编译器可拦截漏改。

---
## ADR-D76：不做横向扩展——单实例是显式架构约束，不是待修缺陷

- 日期：2026-11-13
- 状态：已采纳
- 背景（遇到了什么问题）：
  限流落地时发现一个绕不开的问题：现有限流器是进程内 `Map`。一旦部署两个实例，每个实例各有一套计数器，用户实际可发请求数翻倍。继续排查，`im/locks.ts`、QQ 网关、微信轮询、事件总线、配置缓存——**全套共享状态都在进程内存里**。等于这个系统天然只能跑一个进程，但这个事实此前没有任何地方写明。
- 考虑过的方案：
  未单独记录
- 决策：
  **明确不做横向扩展**，并把「单实例」从隐形前提变成显式架构约束（`lib/process-state.ts`）。
- 为什么选这个：
  - **部署形态已经决定了答案**：一个组织一个实例，用户规模在单个进程的承载范围内。为了「将来可能要扩」就引入 Redis 做分布式锁、分布式限流、事件广播，等于把自托管单机产品改造成需要运维的集群——这是给用户增加负担，不是解决问题
  - **SQLite 本身就不支持多进程并发写**：就算解决了内存状态，同一库被两个进程打开仍会互相踩。横向扩展要么换 Postgres（已支持，但那是另一条路），要么根本不该在这个形态上做
  - **显式化比「假装可以扩」更有价值**：把散落的状态登记在一个文件里，新增共享状态时有据可查；启动时检测到 PM2 / Cluster 信号会打明确告警，而不是让用户在负载均衡后面诡异「有时候限流失效」
- 为什么不选其他：
  未单独记录。
- 后果：
  - 新增 `lib/process-state.ts`（状态登记 + 启动自检），`index.ts` 启动时调用
  - 后续若真要做多实例，需一次性处理：限流、IM 连接、事件总线、配置缓存、无限模式状态五处
- 何时重新审视：
  未定义。
- 代价（明写）：
  - 单点故障：进程挂了服务就断。缓解手段是 systemd / PM2 的自动重启，不是多实例
  - 单进程 CPU 上限：群聊多 Agent 串行编排是重负载。若真撞到天花板，正确解法是**异步化生成**或**拆分编排服务**，而不是无脑加实例
  - 已有 `DATABASE_URL` 的 PostgreSQL 支持：这是为了「不自托管、用托管数据库」的场景，**不是**为了多实例

---
## ADR-D77：限流分桶 + 周额度用 token 账本

- 日期：2026-11-13
- 状态：已采纳
- 背景（遇到了什么问题）：
  系统已投放多个万人组织，但 `/api/chat` 此前**不限流、不计量**——单个用户写脚本就能打穿上游 key、清空账单。同时「这个组织本周花了多少」没有任何地方可查。
- 考虑过的方案：
  未单独记录
- 决策：
  1. **限流分桶，不用单一阈值**
     - 生成桶（`POST /api/chat`）：默认 10/min
     - 普通桶（其余 `/api/*`）：默认 120/min
     - `/api/events` 长连接**不计数**；`OPTIONS` 不计数
     - 两档阈值 + 总开关可在后台「网关」页配置，0 = 该档不限制

  2. **滑动窗口，不是固定窗口**：记录时间戳队列，滑出 60 秒即释放。固定窗口在整分钟边界会放行双倍突发

  3. **双维度计数**：`userId` + `IP`，**命中任一即拒绝**。同一 NAT 下多人不互相拖累；同时保留对共享账号的兜底

  4. **普通桶「入口记 IP、出口补记 userId」**：`userId` 要等下游 `userAuthMiddleware` 执行完才有，为了不重复验签 / 查封禁（每次都查库），在 `await next()` 之后补记。补记只记账、不判拒绝——请求已经跑完

  5. **周额度账本只存 token 数**（`usage_ledger.tokens INTEGER`，纯追加）
     - **1 MTok = 1e6 token = 1 积分**
     - 账本**只记 token 消耗量**（整数，来自上游 usage 或字符估算），**不存积分**
     - 积分是**纯派生量**：每次读取时由 `SUM(tokens) / 1e6` 实时算出，固定 2 位小数展示
     - 这样积分永远不会与原始数据脱节——不存在「记账时攒下的误差」，改换算规则也不需要迁移历史数据
     - 额度上限以 MTok（= 积分）配置，比较时乘成 token 再比，同样只做单向换算
     - 演化史（两次修订，均已废弃）：`micro`（μtoken，token × 1e6）→ `micro_credits`（微积分）→ `tokens`
       首次实现在 MTok 额度与用量之间用错同一常量，导致单位差 1e6 倍、额度拦截实际失效

  6. **两层额度，先到者拦截，都不设 = 不限制**
     - 个人：`users.weekly_quota_mtok`（NULL/0 = 不设）
     - 实例：`settings.instance_weekly_quota_mtok`（0 = 不设）
     - 新装开箱即用不会被默认卡住

  7. **周定义**：自然周、周一 00:00（服务器本地时区）。`week_start` 写入时算好落库，读时直接聚合——时区配置变化不会让历史行错位

  8. **生成前拦截，生成中不掐断**：超限的当前轮照常计费，下一次发起被拦。中途掐断会让用户拿到半截回复，比「这一轮先让我说完，下一轮再拦」糟糕得多

  9. **账本挂在 `persistConversationStats` 上**：这是网页 / QQ / 微信三条渠道的**唯一汇聚点**（D52 已确立），记账与状态条同口径，不会漏渠道
- 为什么选这个：
  - **为什么不沿用 D52 的「读旧值 → 加增量 → 写回」**：D52 自己写了「真需要时改成流水表」。额度是**拦截依据**，丢一次增量就等于漏拦一次，RMW 竞态在这里不可接受；纯追加天然无竞态
  - **为什么 `reset_at` 由前端格式化**：服务端时区 ≠ 用户时区，后端 `toLocaleString()` 会给出错误的时间。`scope` 同理走 i18n 键，不在服务端硬编码中文
  - **为什么失败开放**：限流和账本都是**附加保护**。配置读失败、账本写失败都只打日志放行——保护层坏了不该让全站停摆
  - **为什么生成桶挂在 chat 路由而不是全局**：`userAuthMiddleware` 是各路由自己挂的，全局中间件拿不到 `userId`
- 为什么不选其他：
  未单独记录。
- 后果：
  - DB：新增 `usage_ledger` 表（SQLite / PG 双方言 + 索引）；`users` 新增 `weekly_quota_mtok`（含既有部署幂等补列）
  - server：`lib/requestGate.ts`（纯逻辑）、`middleware/requestGate.ts`（两个中间件）、`lib/quota.ts`、`stats-store.ts` 记账、`chat.ts` 生成前检查、`admin.ts` 额度与成本看板接口
  - web：网关页限流设置、用户页行内编辑额度、审查页成本看板、`errT` 的 `reset_at` 本地化
  - 错误码：`RATE_LIMIT_EXCEEDED`（429）、`QUOTA_EXCEEDED`（429）
  - 测试：`request-gate.test.ts`（滑动窗口边界、多维度、桶隔离）、`quota.test.ts`（周窗口跨月跨年、换算）
- 何时重新审视：
  未定义。
