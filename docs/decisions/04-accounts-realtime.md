# DECISIONS

> 分组：账户、实时同步与速率限制。

> 本文件是 `docs/DECISIONS.md` 的展开。字段：日期 / 状态 / 背景 / 考虑过的方案 / 决策 / 为什么选这个 / 为什么不选其他 / 后果 / 何时重新审视。

## ADR-D28：IP 速率限制 — 内存级 PIN 暴力破解防护

- 日期：2026-09-08
- 状态：已采纳
- 背景（遇到了什么问题）：
  4 位 PIN 只有 10000 种组合，无任何防护时攻击者可通过暴力枚举破解。需要轻量级速率限制，不引入 Redis 等外部依赖。
- 考虑过的方案：
  未单独记录
- 决策：
  内存级 IP 速率限制器——同一 IP 连续 5 次 PIN 错误即封禁 5 分钟。状态仅存于内存，重启即清除。
- 为什么选这个：
  - 4 位 PIN 熵值低，必须有限速防护
  - 内存级方案零外部依赖，对齐"轻量自托管"定位
  - 5 次/5 分钟参数对正常用户误触容忍度高，对暴力破解有效阻断
  - 定时清理过期条目，防止长时间运行内存泄漏
- 为什么不选其他：
  未单独记录。
- 后果：
  新增 `src/server/rateLimiter.ts`；`routes/user.ts` 集成限速检查
- 何时重新审视：
  未定义。
- 实现细节：
  - `src/server/rateLimiter.ts`：`checkIpBlocked()`、`recordPinFailure()`、`clearPinFailures()`、`getClientIp()`
  - 封禁期内的失败不再累加，防止攻击者探测封禁阈值
  - 验证成功后调用 `clearPinFailures()` 清除记录
  - `x-forwarded-for` 头优先，兜底 `socket.remoteAddress`
  - 每分钟定时清理已过期封禁条目

---
## ADR-D29：@mention 工具 — Agent 间点名调用

- 日期：2026-09-08
- 状态：已采纳
- 背景（遇到了什么问题）：
  群聊中 Agent 按随机顺序依次回复，但某些场景需要特定 Agent 优先应答（如被点名回答问题）。
- 考虑过的方案：
  未单独记录
- 决策：
  新增 `at_mention` 内置工具，Agent 可调用它点名其他 Agent，被点名者立即应答，本轮其他 Agent 被跳过。
- 为什么选这个：
  - 模拟真实群聊中的 @ 点名行为
  - 被点名 Agent 应优先于随机顺序，让对话更自然
  - 工具参数仅需 agent_name 和 message，简单直接
- 为什么不选其他：
  未单独记录。
- 后果：
  新增 `tools/group-mention-tool.ts`；`registry.ts` 动态创建（`createMentionTool` 非静态模块）
- 何时重新审视：
  未定义。
- 实现细节：
  - `tools/group-mention-tool.ts`：`createMentionTool(mentionSignal)` 工厂函数
  - 返回 `MentionSignal { triggered, agentNames: string[], message }` 信号
  - `group-orchestrator.ts` 检测 `mentionSignal.triggered`，插入被点名 Agent 到队列头部（其余 Agent 照常发言）
  - 最多 5 次 @mention 重定向（`MAX_MENTION_REDIRECTS`），防止死循环

---
## ADR-D30：群聊发言调度 — 中立 Agent 裁决每轮参与成员

- 日期：2026-09-09
- 状态：已采纳
- 背景（遇到了什么问题）：
  群聊每轮把全部成员串行跑一遍。即使某成员上一轮已明确表示「已经睡下 / 退下了 / 这个不懂」，下一轮仍被拉出来发言，破坏群聊真实感。
- 考虑过的方案：
  未单独记录
- 决策：
  每轮开始前由中立 Agent 做一次轻量裁决，输出「本轮不需要参与的成员」；用户点名 / 提及者强制参与；被跳过者仍可被其他 Agent 的 @mention 唤醒。
- 为什么选这个：
  - 中立 Agent 已有基础设施（固定 ID、管理端可配 model/system_prompt）与 LLM 调用范式（追问、建议），复用它做编排成本最低
  - 采用「每轮重判 + 上一轮缺席名单提示」：既让「睡着了 / 退下了」自然延续，也让「不懂」这类话题性判断在换话题后自动回归，无需持久化状态
  - 完全静默（仅服务端日志）：不引入 SSE 事件与客户端改动，协议面最小
  - 失败开放：裁决失败 / 超时 / 全跳过一律退回全员参与，绝不让编排错误导致无人回复
- 为什么不选其他：
  未单独记录。
- 后果：
  新增 `decideGroupParticipants()`；`group-orchestrator.ts` 决策相位与内存缺席记忆；每轮群聊 +1 次轻量 LLM 调用（位于首个 `agent_start` 前，约 1-3s 首字延迟）
- 何时重新审视：
  未定义。
- 实现细节：
  - `ai/neutral-agent.ts`：`decideGroupParticipants()`（`ORCHESTRATION_SYSTEM_PROMPT` 含 `[group-orchestration]` 标记；额外指示排在输出格式之前；行级容错解析，保留名字中的裸数字）
  - `ai/group-orchestrator.ts`：决策相位位于 shuffle 之前，10s 超时、整体 try/catch；生效跳过集 = 名字解析 ∩ 名册 − 用户点名者；全跳过整体作废；缺席记忆 `Map<conversationId, { at, skips }>`（TTL 10min、上限 200 会话，重启失效）
  - 上下文截断：最近 20 条、行 400 字 / 用户消息 1500 字 / 总量 6000 字，跳过 tool/system 行
  - 门控：成员数 > 1、history 非空、非全员被点名（首轮不裁决，省一次调用）
- 被否方案：
  - 粘滞跳过（判定退场后持续沉默，直到被点名）：「不懂」这类话题性判断会被过度沉默
  - 客户端可见事件（`agents_skipped`）：需新增 SSE 事件 + 前端渲染（现有收尾 refetch 会抹掉客户端临时行），与「静默」取向不符
  - JSON 输出格式：行格式 + 容错解析 + 名册交集已足够安全

---
## ADR-D31：管理员改为 ADMIN 用户名名单 — 废除 ADMIN_KEY 与管理员 JWT

- 日期：2026-09-09
- 状态：已采纳
- 背景（遇到了什么问题）：
  原设计以 `ADMIN_KEY` 密钥登录管理面板（`POST /api/admin/auth` 换 24h 管理员 JWT），该密钥同时兼作两套 JWT 的签名密钥。实际使用中管理员与普通用户本就是同一批登录用户，密钥成为纯多余的一层。
- 考虑过的方案：
  - ❌ 保留双 token（`/me` 换发管理员 JWT）：多一次往返、撤销有残留窗口，且密钥登录已无存在理由
  - ❌ 用 `ADMIN` 名单派生签名密钥：用户名是公开信息，等于无密钥，任何人可伪造 token
  - ⚠️ `JWT_SECRET` 未配置时首启生成并落库：换库/删库会使全部 token 失效（用户需重新登录），属可接受代价；显式配置 `JWT_SECRET` 可避免
- 决策：
  `ADMIN_KEY` 取缔，改为 `ADMIN` 环境变量（逗号分隔用户名名单，如 `ADMIN=xrl,咕咕,k3p0`）。管理员端点复用用户 JWT，由 `adminAuthMiddleware` 逐请求校验 `isAdmin(username)`；废除管理员 JWT 与 `/api/admin/auth`。JWT 签名密钥改由 `JWT_SECRET`（可选）或首启随机生成并持久化到 `settings` 表提供。客户端经 `GET /api/user/me` 获知自身管理员身份：入口按身份显隐，`#/settings` 路由守卫遣返非管理员。
- 为什么选这个：
  - 「管理员 = 一组用户名」语义直接对齐使用场景：无需额外凭证，登录即知是否管理员
  - 逐请求名单校验使撤销即时生效（停机改 `.env` 重启即收权），不留 24h 残留 token
  - 用户名非机密信息，不可再充当签名密钥——签名密钥独立来源（`JWT_SECRET` / DB 持久化随机值），用户 token 30 天有效期在重启后依然有效
  - `ADMIN` 留空/缺省 = 无管理员，应用照常运行（无后台入口而已），零配置可跑
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - 删除 `signAdminToken` / `verifyAdminKey`、`POST /api/admin/auth`、`useAdmin` hook 与后台密钥输入 UI
  - `env` 新增 `ADMIN`（名单）与 `JWT_SECRET`；`settings` 表新增 `jwt_secret` 键
  - 新增 `GET /api/user/me`；bash 工具子进程环境剔除名单由 `ADMIN_KEY` 改为 `ADMIN`（防泄露管理员身份）
  - 文档同步：`module-auth.md`、`module-admin.md`、`module-config.md`、`ARCHITECTURE.md`、`AGENTS.md`、`PRD.md`、README、`.env.example`；D12 中「复用管理员签名密钥」的表述自此作废
- 何时重新审视：
  未定义。

---
## ADR-D32：用户 JWT 改为 14 天 + 半衰自动续期

- 日期：2026-09-09
- 状态：已采纳
- 背景（遇到了什么问题）：
  原 30 天 token 有效期过长——泄露的 token 在一个月内都无法自然失效，与 PIN 这类轻量认证的风险面不匹配。但直接大幅缩短又会让活跃用户频繁重新输 PIN。
- 考虑过的方案：
  - ❌ 双 token（短 access + 长 refresh）：引入第二凭证与会话存储，与「零状态」架构相悖，超出需求
  - ❌ 响应头透明续期（每个中间件检查并回传新 token）：侵入所有路由与 SSE 流，复杂度高且收益与定时刷新相同
  - ❌ 24 小时短有效期：风险面更小，但迫使隔天使用的用户频繁输 PIN，与「轻量自托管」的体验取向不符
  - ⚠️ 多标签页各自刷新：无服务端会话，两个 token 均有效，localStorage 末次写入胜出——无锁死风险，可接受
  - ⚠️ 无单用户吊销能力不变：要强制某人/全员下线仍需轮换 `JWT_SECRET`（见 D31）
- 决策：
  `signUserToken` 有效期 30 天 → 14 天；新增 `POST /api/user/refresh`（需用户 JWT）换发新 14 天 token。客户端（`App.tsx`）在 token **剩余寿命不足一半**（< 7 天）时自动刷新：登录/挂载时调度定时器、`visibilitychange`/`focus` 唤醒时复查（应对休眠唤醒）、失败 5 分钟后重试（401 则走既有 `auth:expired` 登出链路）。
- 为什么选这个：
  - 滑动会话语义：活跃用户（应用保持打开，或每次回访间隔 < 7 天）永不再登录；连续 14 天未使用才会话过期重输 PIN——把「免登录时长」与「实际活跃度」绑定，而非签发时刻
  - 「半衰续期」是滑动会话的经典取法：续期点与过期线之间天然隔着半个 TTL 的容错（此处 7 天），对休眠唤醒、网络抖动、后台标签页定时器节流都有巨大余量；且单用户续期频率上限约每 7 天一次，签名开销可忽略
  - 14 天对 30 天：暴露窗口直接砍半，同时保留「两周一用」的低频用户免登录体验
  - 续期复用 `signUserToken`，服务端零新增状态：无刷新令牌、无会话表，仍是纯无状态 JWT
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - `expires_at` 随 token 一并持久化到 localStorage（`token_expires_at`），登出/401 统一经 `clearSession()` 清理
  - `LoginScreen.onLogin` 增加第三参 `expiresAt`；`setToken(token, expiresAt?)` 扩展签名
  - 文档同步：`module-auth.md`（JWT 表 + `/refresh` 契约 + 行为约束 9）、`module-admin.md`、`AGENTS.md`、`ARCHITECTURE.md`、`PRD.md`、README；D12 的「JWT 30 天有效期」表述自此作废
- 何时重新审视：
  未定义。

---
## ADR-D33：JWT 迁移至 HttpOnly Cookie 传输，唯一凭证载体

- 日期：2026-09-09
- 状态：已采纳
- 背景（遇到了什么问题）：
  安全为本项目的高优先级诉求。此前 JWT 存于 localStorage 并以 `Authorization: Bearer` 传输——任何 XSS 都能读取并外传 token，实现会话劫持与持久化植入。
- 考虑过的方案：
  - ❌ 继续 localStorage + Bearer：XSS 可窃取 token，与安全诉求冲突
  - ❌ 双通道（Cookie + Bearer 并存）：多一条路径多一个攻击面；日志/代理误泄 token 后 Bearer 可绕过 HttpOnly；curl 运维可改用浏览器 DevTools 复制 Cookie 或用 `--cookie` 参数，无实质功能损失
  - ❌ CSRF token 基建：SameSite=Lax + JSON-only 写接口下收益边际，复杂度高
  - ⚠️ Secure 标志按请求协议动态判定而非强制：纯 HTTP 局域网部署（自托管常态）强制 Secure 会导致 Cookie 被浏览器丢弃；HTTPS 反代场景经 `x-forwarded-proto` 正确识别
  - ⚠️ XSS 仍可当次冒充（发起请求）：彻底防御需 CSP 等输出编码体系，超出本次范围
- 决策：
  JWT 改经 **HttpOnly Cookie `momoi_token`** 下发与携带：`HttpOnly; SameSite=Lax; Path=/; Max-Age=14d`，HTTPS 部署（含 `x-forwarded-proto` 判定）自动加 `Secure`。`/verify`、`/set-pin`、`/refresh` 响应体不再含 token，仅返回 `expires_at`；localStorage 只留用户名与过期时间戳（均非机密）。`Authorization: Bearer` 头**被完全移除**（`getAuthToken()` 只读 Cookie）——安全无小事，不留后门。新增 `POST /api/user/logout` 服务端清除 Cookie（JS 无法删除 HttpOnly Cookie）。
- 为什么选这个：
  - HttpOnly 使 token 对 JS 完全不可见：XSS 最坏只能以受害者身份当次会话内发起请求，无法窃取凭证外传或长期冒充——把「一次 XSS = 永久失守」降级为「一次 XSS = 会话内受限」
  - SameSite=Lax 阻断跨站 POST 携带 Cookie，配合全 JSON `Content-Type` 的写接口构成 CSRF 防线，无需引入 CSRF token 基建
  - Bearer 回退虽然方便 curl/脚本运维，但留了一个不经过 Cookie 属性保护（HttpOnly/SameSite/Secure）的凭证入口——攻击者若能通过任意方式获取 JWT 明文（如日志泄漏），就能绕过 Cookie 的全部安全边界直接用 Bearer 头冒充。安全的原则是「只有一个门，守好它」
  - 生产部署（Hono 托管前端）与开发（Vite `/api` 代理）均为同源，Cookie 自动携带，客户端代码反而简化（删除全部手动 Authorization 附加逻辑）
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - `auth.ts` 新增 `setAuthCookie`/`clearAuthCookie`/`getAuthToken`；`userAuthMiddleware` 与 `adminAuthMiddleware` 统一改走 `getAuthToken()`（只读 Cookie）
  - 客户端删除 `getToken`/`setToken` 与全部手动 Authorization 附加点（`request()`、SSE fetch、上传、附件下载）；`LoginScreen.onLogin` 签名变为 `(username, expiresAt)`
  - 所有 auth 相关 spec 文档中 Bearer/回退/迁移期 表述同步清除
  - D32 的续期机制不变，仅传输载体从 Bearer 变为 Cookie 且不可逆
- 何时重新审视：
  未定义。

---
## ADR-D34：新会话草稿态 + 多设备实时同步（SSE 事件通道）

- 日期：2026-09
- 状态：已采纳
- 背景（遇到了什么问题）：
  ① 点击「新会话」/「新群聊」即调用 `POST /api/conversations` 预建记录，导致侧边栏出现空会话；② 同账号多设备登录时，A 设备对话 B 设备必须手动刷新才能看到进展。
- 考虑过的方案：
  - ❌ 多设备改用 WebSocket：被项目非目标排除（D1 已迁移到 SSE）；且本场景是单向推送，双向能力用不上
  - ❌ 客户端定时轮询：实时性差（思考中/流式内容要求亚秒级）、浪费请求
  - ❌ 草稿态仍预建会但延迟删除空会话：逻辑复杂、易残留脏数据；直接不建更干净
  - ⚠️ 上传附件例外：草稿态上传需要真实会话 ID（workspace 落盘），经 `ensureConversation` 按草稿类型预建真实会话（技术必要，可接受的边缘行为）
  - ⚠️ 同一浏览器多标签页共享 `device_id`：后开标签页会顶掉先开的订阅（避免事件双发）；用户需求是多设备同步，多标签页场景不额外引入 BroadcastChannel
  - ⚠️ 仅限单实例部署：多实例/横向扩容需替换为 Redis pub/sub
- 决策：
  1. **新会话改为草稿态，不落库**：`createConversation`（单聊）与 `createGroupConversation`（群聊）只进入本地草稿态（`draftType: 'direct' | 'group'`，`activeId` 为 null），不调建会接口、不写 DB。会话记录在**发出第一条消息**时由 `POST /api/chat` 服务端创建（无 `conversation_id` 分支已存在），收到 `conversation_id` SSE 事件后清除草稿态。群聊选好 Agent 后侧边栏不再自动收回。
  2. **多设备实时同步走 SSE 事件通道**：新增 `GET /api/events?device_id=xxx`（SSE 长连接，`userAuthMiddleware` 认证，15s 心跳），服务端进程内事件总线（`Map<userId, Set<subscriber>>`）把以下事件实时推送给同账号其他设备：
     - `stream`：聊天流中继（`user_message` / `token` / `thinking` / `tool_call` / `agent_start` / `done` / `suggestions` / `voice_segment` 等），跳过发起方 `device_id`
     - `conv_sync`：会话列表变更（新建/删除/重命名/群成员数）
     - `conv_changed`：回退消息 → 正在查看该会话的设备整条重拉
     - `group_members`：群成员变更
  3. **设备标识**：客户端在 `localStorage` 持久化随机 `momoi_device_id`，`POST /api/chat` 携带 `device_id` 供服务端跳过对源设备的中继；`GET /api/events` 用它维护每设备唯一长连接。
- 为什么选这个：
  - 草稿态契合「没有对话就没有记录」的心智模型（类 ChatGPT 未发送草稿），侧边栏保持干净；服务端 `POST /api/chat` 的「无 `conversation_id` 即建会」分支已存在，改动集中在客户端
  - 多设备同步需求是**服务端单向推送**（A 设备产生、B 设备消费），SSE 是标准 HTTP、兼容代理/CDN，与既有 D1 架构决策一致；WebSocket 被 AGENTS.md 列为非目标
  - 进程内事件总线对单实例部署足够简单；多实例需 Redis pub/sub（列为已知边界）
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - 新增 `src/server/realtime.ts`（内存事件总线）与 `src/server/routes/events.ts`（SSE 通道路由）；`chat.ts` / `conversations.ts` / `group.ts` 在关键写路径广播事件
  - `useChat.ts` 新增草稿态、`device_id` 携带、实时订阅与中继事件应用；`useGroupChat.ts` 群聊草稿化 + 实时群成员刷新；`api.ts` 新增设备 ID 与实时连接管理
  - `shared/types.ts` 新增 `RealtimeEvent` 与 `user_message` 事件；`module-chat.md` spec 同步更新
- 何时重新审视：
  未定义。
