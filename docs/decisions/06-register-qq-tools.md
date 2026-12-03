# DECISIONS

> 分组：注册、QQ、Monorepo 与提示词。

> 本文件是 `docs/DECISIONS.md` 的展开。字段：日期 / 状态 / 背景 / 考虑过的方案 / 决策 / 为什么选这个 / 为什么不选其他 / 后果 / 何时重新审视。

## ADR-D42：直连注册开关 — 独立控制用户名 + PIN 注册

- 日期：2026-09-11
- 状态：已采纳
- 背景（遇到了什么问题）：
  部署者可能希望仅通过 OIDC 登录（如企业微信内部使用），关闭直接注册入口。原无此能力——注册页面始终可用。需与 OIDC 注册开关（见 D35）独立控制——可同时开启、仅 OIDC、仅直接注册、全部关闭。
- 考虑过的方案：
  - ❌ 单一注册总开关（一处关闭所有注册方式）：粒度太粗——关闭全部注册等于关闭应用，不够灵活
  - ❌ 环境变量控制（启动时固定）：无法运行时切换，管理员面板热更新更符合 D7 的双层配置原则
  - ⚠️ 关闭注册不影响已有用户登录：仅隐藏注册 UI + 注册端点校验拒绝——已有账号照常使用
- 决策：
  新增 `direct_registration_open` settings 键（默认 `true`），与 D35 的 `oidc_registration_open` 各自独立。`LoginScreen` 注册表单的可见性由 `direct_registration_open` 控制；`GET /api/user/status` 同时返回两者的当前值。
- 为什么选这个：
  - 两扇独立门：部署者可按需组合——企业内部全走 OIDC（关直连）、公网双通道（全开）、维护模式（全关）
  - 默认开启保持 D12 的零配置体验（用户名 + PIN 始终可用）
  - 与 `oidc_registration_open` 对称设计：一个模板 `getSetting` / `setSetting` / admin API（`GET + PUT /api/admin/direct-registration`）
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - `config.ts` 新增 `isDirectRegistrationOpen()` / `setDirectRegistrationOpen()`
  - `routes/admin.ts` 新增 `GET + PUT /api/admin/direct-registration`
  - `GET /api/user/status` 返回 `direct_registration_open`
  - `LoginScreen` 按 `direct_registration_open` 显隐注册表单；`UserManager` 管理界面新增直连注册开关
- 何时重新审视：
  未定义。

---
## ADR-D43：微信消息去重与会话锁

- 日期：2026-09-13（消息去重）→ 2026-09-15（会话锁完善）
- 状态：已采纳
- 背景（遇到了什么问题）：
  iLink 消息投递保障"至少一次"——同一条微信消息可能被 `getUpdates` 多次投递（网络重试、轮询间隔重叠）。缺乏去重会导致同一条用户消息生成多次 AI 回复。同时，每个用户需确保 AI 调用不交叉执行（前一条消息的 AI 回复未完成时后一条消息到达）。
- 考虑过的方案：
  - ❌ 持久化去重（DB 列 `message_id` + 唯一约束）：iLink `message_id` 可能跨 bot 实例重复（非全局唯一），且 DB 查询比内存 Map 慢
  - ❌ 单用户全局信号量（`Mutex` from async-mutex）：引入额外依赖；自实现 `Map<string, Promise<void>>` 排队链已足够
  - ❌ 消息队列（如 BullMQ / Redis）：引入外部基础设施，与"轻量自托管"定位冲突
  - ⚠️ 内存锁重启丢失：重启后若两个请求同时到达，排队链重建——`while (locks.has(key)) await locks.get(key)` 保证顺序，不会交叉执行
  - ⚠️ `dedupCache` 无限增长风险：惰性淘汰只在新消息到达时执行——理论上如果长时间无新消息，过期条目不会被清理。实际场景中不会出现（微信轮询每 5s 触发一次，总有新消息触发淘汰）
- 决策：
  1. **内存级消息去重**（`chat.ts`）：`dedupCache: Map<messageId, timestamp>`——收到消息时按 `messageId`（iLink 原生字段）查重，5 分钟过期窗口（`DEDUP_WINDOW_MS = 5 * 60_000`），命中直接跳过。惰性淘汰：每次查重前遍历清除过期条目。
  2. **并发会话锁**（`chat.ts` + `routes/wechat.ts`）：
     - `handleWechatMessage`：per-user mutex（`withLock(userId, ...)`）——同一用户的前一条消息处理未完成时，新消息排队等待
     - `GET /api/wechat/bind/status`：per-user binding lock（`withBindingLock(userId, ...)`）——两个并发的 QR 扫码确认串行化，防止互相 clobber `bot_token` / `conversation_id`
  3. **去重优先于加锁**：`isDuplicate()` 在 `withLock()` 之前执行——重复消息不排队，直接丢弃
- 为什么选这个：
  - 去重窗口 5 分钟覆盖 iLink 最长重试周期；惰性淘汰避免内存泄漏（定时器方案会累积）
  - 会话锁防止交叉执行：`handleWechatMessage` 内包含"读 history → AI 生成回复 → 写 DB → sendMessage 微信回复"，完整链条必须在单次执行中完成，并发交叉会导致回复嵌错对话、消息顺序颠倒
  - 去重优先：重复消息无需排队等锁——直接 return，不阻塞后续合法消息
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - `src/server/wechat/chat.ts`：`isDuplicate()`、`withLock()`、`dedupCache`、`DEDUP_WINDOW_MS`
  - `src/server/routes/wechat.ts`：`bindingLocks`、`withBindingLock()`
  - 消息去重在 `handleWechatMessage` 最外层调用，before lock；会话锁包裹完整 AI 调链路
- 何时重新审视：
  未定义。

---
## ADR-D44：QQ 渠道接入（手写最小协议客户端 + 双渠道正交绑定）

- 日期：2026-09-17
- 状态：已采纳
- 背景（遇到了什么问题）：
  微信绑定（D36）为单一硬编码渠道。需求：「在微信上继续」升级为「在 IM 上继续」（渠道选择 Dialog），新增 QQ 渠道——用户仅需提供自己在 q.qq.com 创建的机器人的 AppID + AppSecret；一个会话可同时绑定微信与 QQ（完全正交）。
- 考虑过的方案：
  - ❌ `@tencent-connect/qqbot-nodejs` SDK：重（框架级）；协议细节黑盒，排障依赖上游
  - ❌ `@tencent-connect/openclaw-qqbot` 插件：为 OpenClaw 框架设计（peer 依赖 openclaw），不可独立使用
  - ❌ Webhook 传输：需公网 IP 与签名校验，与"轻量自托管"冲突；WS 出站连接零网络要求
  - ❌ 认领流程（验证码 / 首条消息认领 openid）：个人机器人语义下多余（私聊者必然是本人）
  - ❌ 原生 WebSocket（Node ≥ 22 零依赖）：无法设置 UA 头，网关兼容性未知
  - ⚠️ 手写协议的维护责任：平台协议变更需自行跟进（微信 iLink 同模式，风险已接受）
  - ⚠️ WS 会话状态仅内存：重启后放弃 RESUME 重新 IDENTIFY，停机期间消息丢失（与微信轮询停机同级语义）
  - ⚠️ app_secret 明文入库：与 `wechat_bindings.bot_token` 同威胁模型；API 永不回显、日志不打
- 决策：
  1. **手写最小协议客户端，不集成 `@tencent-connect/qqbot-nodejs` SDK**：`src/server/qq/{api,gateway,manager,chat}.ts` 平行于 `src/server/wechat/` 实现，协议事实逆向自 SDK v1.0.4 源码（token / C2C 发送 / stream_messages / WS 网关）。唯一新增依赖 `ws`（已在依赖树中，经 `@hono/node-ws` 传递）。
  2. **无认领模型**：QQ 个人机器人未发布态只有创建者本人能私聊（1 用户 : 1 机器人 : 1 会话），发送者必然是用户本人——不存储、不校验 openid 归属。
  3. **C2C 单次发送（2026-09-17 更新：放弃流式）**：AI 回复最初通过 `stream_messages` 流式回显，后统一改为 `sendC2CText` / `sendGroupText` 单次发送——删除了整个 `QqStreamSender` 类（~130 行）+ `sendStreamFrame` + `isQqRateLimitError` + `QqStreamFrameRequest`。C2C 与群聊行为一致：`sendTextWithRetry`（3 次退避 + >4000 字符自动分片）
  4. **凭证保留式解绑**：软删会话仅清 `qq_bindings.conversation_id`，保留凭证与连接（AppSecret 遗失需重新生成，成本远高于微信重扫码）；显式解绑才删行断连。
  5. **跨渠道共享用户锁**：抽取 `src/server/im/locks.ts`（原 wechat/chat.ts 与 routes/wechat.ts 各一份的重复实现），微信与 QQ 消息处理共用裸 userId 锁——双渠道绑同一会话时 AI 调用串行，防历史交叉。
  6. **状态落库阈值**：DB `status='error'` 仅由凭证校验失败 / 启动失败 / 致命关闭码（4914/4915）触发；瞬时 WS 错误仅日志 + 自动重连（退避 [1s..60s]、快断保护），防状态抖动。
- 为什么选这个：
  - 弃 SDK：完整框架（中间件系统 / webhook 传输 / 媒体上传 / 频道群聊支持）对 Momoi 所需子集（token、C2C、流式、WS）过重；微信渠道 `ilink.ts` 已确立"纯函数手写协议客户端"的先例与风格
  - `ws` 而非原生 WebSocket：无法在原生 API 上自定义 User-Agent 头（QQ 网关可能要求）；且 `ws` 已在依赖树中，零新增下载，tsup 外置即可
  - 跨渠道锁是正确性需求而非风格偏好：两渠道绑定正交可指向同一会话，独立锁会导致并发 `runPiAgentLoop` 写同一会话
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - 新增：`src/server/qq/{api,gateway,manager,chat}.ts`、`src/server/im/locks.ts`、`src/server/routes/qq.ts`、`qq_bindings` 表、`ImBindDialog.tsx`、`QqBindPanel.tsx`
  - 重构：`WechatBindDialog` → `WechatBindPanel`（去 Dialog 壳）、wechat 侧锁实现改用共享模块、侧栏入口改「在 IM 上继续」
  - 后续变更（2026-09-17）：D45——QQ 群聊支持与 C2C 放弃流式
- 何时重新审视：
  未定义。

---
## ADR-D45：QQ 群聊支持（opt-in + 单 Agent 对多真人 + 放弃流式统一单次发送）

- 日期：2026-09-17
- 状态：已采纳
- 背景（遇到了什么问题）：
  QQ 渠道（D44）仅支持 C2C 私聊，群聊 @机器人 事件被静默忽略。主人在群里 @机器人 发现没反应后要求支持群聊（方案 B —— 每群独立群组会话，单 Agent 面对多真人）。同时决定 C2C 私聊也放弃流式，统一走单次发送。
- 考虑过的方案：
  - ❌ 扩展 `qqBindings` 表加 `group_openid` 列：单机器人只能绑一个群（违反一对多现实）
  - ❌ 走 `orchestrateGroupChat`：编排器强依赖 SSE send 回调 + 中立 Agent 模型调用 + Agent 间状态机——QQ 群无需这些，引入只会增加复杂度和延迟
  - ❌ 群名自动获取：网关事件不含群名，需额外 API 查询，首版不引入
  - ⚠️ 群消息被动回窗口仅 5 分钟（C2C 是 60 分钟）：`sendGroupTextWithRetry` 在彻底失败前尝试不带 `msg_id` 的主动推送
- 决策：
  1. **Opt-in 群聊**：`qqBindings` 新增 `group_enabled` (boolean, default false)。Gateway 的事件订阅（`INTENT_GROUP_AND_C2C`）不变——群事件始终到达，但仅在 `group_enabled` 开启时处理。绑定时或绑定后可在面板 toggle，即时生效无需重启连接。
  2. **独立路由表**：新建 `qq_group_conversations(app_id, group_openid, conversation_id)` 表，映射 QQ 群 → Momoi 群组会话。复合主键 `(app_id, group_openid)` 保证每群至多一个会话。C2C 私聊路由（`qqBindings.conversation_id`）与群聊路由完全隔离。
  3. **懒创建群组会话**：首次收到群消息时自动创建 `type:'group'` 会话（标题「QQ群聊」）+ 注册默认 Agent 为唯一成员 + 写入 `qq_group_conversations` 映射。会话归属用户（非独立实体）——群成员发言均以该用户的群组会话为存储载体。
  4. **单 Agent 模式**：不走 `orchestrateGroupChat`（Web UI 的多 Agent 串行编排器 + 中立 Agent 裁决 + @mention 链），直接 `runPiAgentLoop({ isGroup: true, isQqGroup: true })`。只有一个 AI Agent 面对多个 QQ 群成员，无 Agent 间交互需求。
  5. **消息格式 `[昵称]: 内容`**：与 Web 端群聊中 Agent 间消息格式一致，AI 通过系统提示词（`isQqGroup` 规则块）区分不同群成员。
  6. **C2C 与群聊统一单次发送**：删除 `QqStreamSender` 类（~130 行）+ `sendStreamFrame` + `isQqRateLimitError` + `QqStreamFrameRequest`。C2C 回发从 `streamer.complete() → 降级 sendTextWithRetry` 简化为直接 `sendTextWithRetry`。群聊用 `sendGroupTextWithRetry`（`POST /v2/groups/{group_openid}/messages`，无流式 API）。
  7. **去 group 类型 guard**：`POST /api/qq/bind` 不再拒绝 `conv.type === 'group'`——群聊路由走独立表，C2C 路由到 group 类型会话也没有理由被禁止。
- 为什么选这个：
  - 群聊 opt-in：大部分用户只想要私聊，群聊是风险更高的场景（群成员都可能 @机器人），默认关闭更安全
  - 独立路由表：一对多关系（一个机器人 → 多个 QQ 群）天然不适合扩展单主键 `qqBindings` 表；软删自愈（映射指向已软删会话 → 自动重建）比硬编码更从容
  - 不走编排器：`orchestrateGroupChat` 面向 Web UI 多 Agent 场景（中立 Agent 决定发言顺序、Agent 间 at_mention 工具、SSE 广播），QQ 群聊是单 Agent 对多真人——`runPiAgentLoop` 直调即可
  - 放弃流式：① 群消息不支持流式 API；② C2C 也统一后回发路径一致（`sendTextWithRetry` / `sendGroupTextWithRetry`），代码大幅简化，删除约 160 行
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - 新增：`qq_group_conversations` 表（双方言迁移）、`sendGroupText`（api.ts）、`handleQqGroupMessage` / `resolveGroupConversation` / `sendGroupTextWithRetry`（chat.ts）、`onGroupMessage` 回调（gateway.ts / manager.ts）、`isQqGroup` 系统提示词块（pi-adapter.ts）、group_enabled toggle（QqBindPanel + i18n 三语）
  - 删除：`QqStreamSender` 类、`sendStreamFrame`、`isQqRateLimitError`、`QqStreamFrameRequest`、`SUGGESTIONS_FENCE` 引用（chat.ts）
  - 简化：`handleQqMessageInner` 回发链路（streamer.complete → 降级 → 直接 sendTextWithRetry）
  - 更新：`docs/specs/module-qq.md`（数据模型/消息流程/行为约束/验收标准/协议附录）
- 何时重新审视：
  未定义。

---
## ADR-D46：pnpm Monorepo 工作区——apps/* + packages/* 三层分离

- 日期：2026-09-18
- 状态：已采纳
- 背景（遇到了什么问题）：
  项目源码集中在单包全仓（src/client、src/server、src/shared），构建配置（tsup/tsconfig/vite/tailwind/postcss）与运行时数据（data/skills/.env）全部耦合在根目录。随着功能增长，依赖边界需要显式化；标准 monorepo 布局也为未来扩展（CLI、小程序等）预留空间。
- 考虑过的方案：
  - ❌ Turborepo：三包、两构建步骤，工作区协议编排已足够；远程缓存在当前规模下无实质收益
  - ❌ shared 独立构建：多一步构建循环，shared 仅 3 文件且无外部依赖——独立构建的边际收益为零
  - ❌ 统一 packages/* 扁平化：不区分应用与库，语义模糊
- 决策：
  1. **apps/server + apps/web + packages/shared** 三层结构（非统一 packages/*，区分为可部署应用与被引用库）
  2. **纯 pnpm workspaces**：`pnpm-workspace.yaml` 的 `packages:` 声明；**无 Turborepo**（三包规模、构建链简单，任务图缓存收益微小但增加工具链与配置维护成本）
  3. **`@momoi/shared` 以 TS 源码直引**：`exports` 指向 `./src/*.ts`，零构建；tsup 通过 `noExternal` 内联到 server bundle 使 `apps/server/dist/` 自包含可部署；web 端由 vite 自然消费
  4. **运行时数据原地不动**：`data/`、`skills/`、`.env`、`docs/` 在仓库根目录；服务端新增 `paths.ts`（`repoRoot()` — 从 `import.meta.url` 向上找 `pnpm-workspace.yaml` 标记 → 兜底 `process.cwd()`）替换所有 `path.resolve('data',...)` 等 cwd 相对路径
  5. **生产产物 = apps/server/dist/**：vite outDir 指向 `../server/dist/client/`，tsup + copy-docs → 自包含 dist（index.js+chunks + client/ + docs/），部署时拷贝整目录 + `.env` + `data/` 即可
  6. **构建顺序 server 先 web 后**：`tsup --clean` 会清掉之前 vite 写入的 `client/` 子目录，强制 server 先在根脚本中执行
- 为什么选这个：
  - `@/` 别名仅用于 shared 导入——证明客户端对 shared 的耦合天然是一层有名称的边界
  - 服务端需要 cwd 独立性（monorepo 下 cwd 不再是仓库根）→ `path.resolve('data')` 会静默新建空 data 目录，必须重锚定
  - shared 零运行时依赖——TS 源码直引无编译开销，开发循环即时生效
  - pnpm workspaces 已在用（`allowBuilds`），加入 `packages:` 零额外工具
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - 新增：`pnpm-workspace.yaml`（合并 `packages:`）、`tsconfig.base.json`、四个 `package.json`（根瘦编排 + 三个子包）、四个 tsconfig、`paths.ts`、`env.ts`（显式 dotenv 路径替代三处 `import 'dotenv/config'`）、`scripts/copy-docs.mjs`（跨平台替代 POSIX `cp -r`）
  - 移动（git mv 保留历史）：`src/server → apps/server/src`、`src/client → apps/web/src`、`src/shared → packages/shared/src`；`tsup.config → apps/server/`；`vite/tailwind/postcss.config → apps/web/`
  - 导入重写：client `@/shared/ → @momoi/shared/`（11+30 处）；server `'../shared/*.js' → '@momoi/shared/*'`（去 .js，~20 处 + pi-adapter 3 处 inline type import）；`thinking.ts` 补 `.js` 后缀
  - 服务端路径重锚定：~20 处 `path.resolve('x') → path.resolve(repoRoot(), 'x')`
  - 弃用：`rehype-highlight`、`@hono/node-ws`（核实零导入）
  - 首次 typecheck：补 DOM lib + `@types/node` + `dotenv` devDep（web 侧），三个包全绿
  - 文档：README/AGENTS/ARCHITECTURE/DECISIONS 同步更新
- 何时重新审视：
  未定义。

---
## ADR-D47：提示词规则引擎——片段化注册表 + 分层组装

- 日期：2026-09-28
- 状态：已采纳
- 背景（遇到了什么问题）：
  提示词分散在服务端各处的代码里——`pi-adapter.ts` 的 `buildSystemPrompt()` 约 180 行条件拼接、`neutral-agent.ts` 的 6 段提示词常量、`visit-greeting.ts` / `push-scheduler.ts`（后已随 Web Push 移除）的内联指令、当时 12 个工具模块的描述文本；人设兜底串在 3 个文件里各写一遍。后果：任何提示词改动都要在代码里「考古」；无法集中检视「模型到底收到什么」；扩展（技能追加规则、按 Agent 定制）没有入口。
- 考虑过的方案：
  - ❌ 单一 `prompts.ts` 常量文件：文本收敛了，但条件仍在调用侧，扩展性不变
  - ❌ 模板引擎（mustache/handlebars 等依赖）：引入依赖换取插值语法，收益低于成本（模板即函数）
  - ❌ 提示词存 DB + 管理 UI 热改：自然的演进方向，但需要持久化、校验、回滚与鉴权设计——本版以引擎 API（register/override/disable/defineTarget）预留入口，持久化留待后续迭代
  - ⚠️ 段间空行规范化是**刻意的行为变更**（对模型语义中性）：换来的是「分隔符由配方统一定义」，片段作者不必再关心自己前面是谁
- 决策：
  1. **引入 `apps/server/src/prompts/`**：片段（`PromptFragment` = 文本 + 条件 + 位置）注册进单一注册表；配方（`PromptTarget`）按层顺序组装。装配方只保留调用点。
  2. **组装语义**：目标匹配 → `when(ctx)` 过滤 → 层顺序/同层 priority 降序/注册顺序排序 → 渲染归一化（裁剪首尾空白、空产出丢弃）→ 按配方 separator 拼接（默认 `\n\n`）。
  3. **提示词文本只应存在于 `prompts/fragments/**`**；装配代码（pi-adapter / neutral-agent / 通知模块）不再内联指令文本，原设计注释随文本一并迁移。
  4. **工具描述纳入目录**（`tool/<name>`）：注入路径不变（工具 schema 的 description），解析经 `resolveToolDescription`，可被 `override()` 覆盖；MCP 工具描述来自远端，不进入目录。
  5. **段间空行规范化**：旧实现中 `\n` 与 `\n\n` 混用（同一份提示词里两种分隔并存），引擎统一为 `\n\n`。迁移时以「迁移前基线」逐字节比对确认：去掉换行后**内容完全一致**，唯一差异是段间空行。
  6. **变更留痕**：黄金快照（`test/golden/prompts.golden.json`）锁定全部配方的最终文本；提示词改动必须在快照中显形（`UPDATE_PROMPTS_GOLDEN=1` 重新生成）。测试框架选定 vitest（`pnpm test`）。
- 为什么选这个：
  - 片段函数即模板（`render: (ctx) => string`）：类型安全、可单测、无模板语法解析成本；插值只发生在有 `ctx` 的地方，条件与文本天然同处一室
  - 层（layer）+ 优先级（priority）把「为什么这段在这个位置」变成声明式数据；此前它散落在代码顺序与注释里（例如「写侧规则必须落在人设之后的行为规则区」）
  - 引擎纯内存、无 IO、无网络：可测试性与可推理性是扩展性的前提；单个片段 `when/render` 抛错只跳过自身并记日志，一条坏规则不能弄瘫整条提示词
  - 溯源（`AssembledPart[]`）让「这段文字从哪来」可回答，管理端预览直接消费
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - 新增：`prompts/`（types / engine / instance / registry / index / preview / fragments×6）、`routes/prompts.ts`（管理端目录与预览）、`specs/module-prompt-engine.md`、vitest 接入
  - 迁移：`pi-adapter.ts`（-180 行，改为调用 `buildChatSystemPrompt`，工具描述经 `resolveToolDescription`）、`neutral-agent.ts`（提示词外迁，解析逻辑保留）、`visit-greeting.ts` / `push-scheduler.ts`（后已移除；指令与兜底人设外迁，兜底链收敛为 `resolveAgentPersona` 单一入口）
  - 新增接口：`GET /api/admin/prompts`、`GET /api/admin/prompts/fragment?id=`、`POST /api/admin/prompts/preview`（均走管理员鉴权）
  - 测试：62 → 70 项（引擎单测 / 黄金快照 / 预览归化与路由）
  - 既有文档中 `buildSystemPrompt()` 的引用指向 `prompts/`（见 `specs/module-prompt-engine.md`）
- 何时重新审视：
  未定义。

---
## ADR-D48：业务错误码契约——助记字符串枚举、wire 不发 message、全量一次迁移

- 日期：2026-09-29
- 状态：已采纳
- 背景（遇到了什么问题）：
  后端约 179 个 HTTP 错误点 + 7 个 SSE 错误发送点无错误码机制——9 种响应体形状变体、~90% 英文硬编码 + 15 条中文 + 中英混合插值，多处把 `err.message` 原样透传给终端用户，且无 `app.onError`（未捕获异常走 Hono 纯文本 500）。前端 `st()` 用 en locale `serverSide` 段（~200 条三语对照）做「英文句子 → i18n 键」反向翻译，中文消息与动态消息永远匹配不上；另有 5 处裸 fetch 绕过 `st()` 英文直出。
- 考虑过的方案：
  - ❌ 数字位段错误码：紧凑但不可 grep，i18n 键需额外映射层
  - ❌ wire 保留英文 message 作兜底：双真相必然漂移；未知码场景用 `__unknown` 模板 + code 展示已足够
  - ❌ 渐进迁移（先核心模块、`st()` 保留兜底）：双轨期两套翻译机制并存，中英混杂问题只有全量才能清干净
  - ⚠️ 行为变化点：`upload` 路由会话不存在 403→404（统一语义）；`WECHAT_QR_FAILED` 与 `AI_*` 引入精确 502/504；群聊降级气泡去掉动态英文后缀
- 决策：
  1. **助记字符串枚举**（`ErrCode.CONV_NOT_FOUND = 'CONV_NOT_FOUND'`，148 码 + `ERR_REGISTRY` 元数据），code 直接作为前端 i18n 键后缀 `errors.<CODE>`。
  2. **wire 不发 message**：错误响应体只有 `{ code, params? }`；动态细节进 `params.detail`（截断 ≤300 字符），人类可读描述只在三语 locale，调试细节只在服务端日志。
  3. **全量一次迁移**（8 个 commit 整批合入）：全部路由 + SSE + 前端消费端（含裸 fetch 收编、`st()` 与 `serverSide` 整体删除）。
- 为什么选这个：
  - 字符串码 vs 数字位段（`0x10000000` 式）：码即 i18n 键、日志可 grep、curl/网络面板自解释，省掉一层注册表外的前缀解析；枚举成员名保留助记性与 IDE 补全
  - 不发 message vs 附带默认英文句：避免「code 与 message 双真相」漂移与泄漏面（未捕获异常的 err.message 曾直接上屏）；代价是三语全覆盖——由一致性测试把关 + `errors.__unknown` 兜底（未知码显示 `操作失败（{{code}}）`）
  - 全量 vs 渐进双形状：自部署同仓同发、web 是 REST 错误体唯一消费者（im 渠道与 SSE 中继均无外部消费），过渡期兼容层是纯成本；`st()` 与 errorCode 并存是最差状态
  - status 放 shared 的 `ERR_REGISTRY`：错误码的 HTTP 语义就是 API 契约的一部分，server 默认状态 / web 状态分支 / 一致性测试三处共用单一来源
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - 新增：`packages/shared/src/errors.ts`（148 码 + 注册表）、`apps/server/src/lib/apiError.ts`、`apps/web/src/lib/apiError.ts`、`i18n` 的 `errT()`、`docs/specs/module-errors.md`、`errors.contract.test.ts` + `error-registry-i18n.test.ts`
  - 迁移：20 个路由文件 + 2 个中间件 + `provider`/`pi-adapter`/`group-orchestrator` + `config-transfer`（ImportIssue 换 code）+ `rateLimiter`（结构化秒数）；前端 16 个展示文件 + 5 处裸 fetch；三语 locale 增 `errors.*`（~150 键，约 60 条自 `serverSide` 平移）删 `serverSide` 整段
  - 修复顺带：`ChangePinDialog` 无视真实错误固定显示「PIN 不正确」；`workflow.lawsFailed` 单花括号
  - 详见 `docs/specs/module-errors.md`
- 何时重新审视：
  未定义。

---
## ADR-D49：会话文件下载路由 /api/workspace → /api/files 让路 + 永久别名

- 日期：2026-09-30
- 状态：已采纳
- 背景（遇到了什么问题）：
  新增「会话分组工作区」功能需要 `/api/workspaces` 命名空间，与既有「会话文件沙箱」下载路由 `/api/workspace/:conversationId/file/*` 存在词汇冲突。用户明确授权「必要时原 /api/workspace 要让路」。
- 考虑过的方案：
  未单独记录
- 决策：
  旧路由迁移为 `GET /api/files/:conversationId/file/*`（`routes/files.ts`，前身为 `routes/workspace.ts`）；旧前缀 `/api/workspace` 作为**永久别名**挂载同一路由；新功能用 `WS_*` 错误码前缀（`WS_NAME_REQUIRED`/`WS_NOT_FOUND`），文件沙箱沿用 `WORKSPACE_*` 错误码**不改名**。
- 为什么选这个：
  - 旧 URL 被持久化在用户数据里：`routes/upload.ts` 生成的 `/api/workspace/...` 存入 `messages.attachments` JSON，`document-tools.ts` 的 `downloadUrl` 随 tool_calls/trace 落库——直接改名不保留别名则历史消息里的图片/工具产物全部 404
  - 改写存量 JSON 列（REPLACE）违背「零数据迁移」哲学，且用户正文可能粘贴过该前缀字符串，误伤风险不可控
  - 前端零改动成本：全仓核实无任何前端硬编码 `/api/workspace`，只透传服务端返回的 downloadUrl
  - 错误码是 wire 契约标识符而非词汇表：改字符串值只产生 churn（errors.ts + 注册表 + 三语 ×3 + 一致性测试），无功能收益
- 为什么不选其他：
  未单独记录。
- 后果：
  - 新生成的 URL 一律 `/api/files/` 前缀；历史 URL 靠别名 + `parseWorkspaceUrl` 正则双前缀兼容
  - **移除别名前必须先做数据迁移**（此为永久承诺，见 `docs/specs/module-workspace.md`）
  - 顺带修复存量缺陷：`chat.ts` 的 `parseWorkspaceUrl` 旧实现按 `split('/')` 位置解析，与上传 URL 实际形态（`/file/__uploads__/`）自诞生起即不匹配、恒返回 null（AI 侧附件解析静默失败为「文件未找到」）——重写为显式正则并兼容新旧前缀
- 何时重新审视：
  未定义。
