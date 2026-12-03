# DECISIONS

> 分组：WorkBuddy 与消息交互。

> 本文件是 `docs/DECISIONS.md` 的展开。字段：日期 / 状态 / 背景 / 考虑过的方案 / 决策 / 为什么选这个 / 为什么不选其他 / 后果 / 何时重新审视。

## ADR-D64：WorkBuddy 智能源——把插件内核移植进服务端，而非旁挂 xrl-router

- 日期：2026-10-25
- 状态：已采纳
- 背景（遇到了什么问题）：
  需要让「后台 → 网关」支持第二类智能源：除管理员自配置的 OpenAI 兼容端点外，可直接使用 WorkBuddy（CodeBuddy）账号。参考实现 `xrp-workbuddy` 是 xrl-router 的插件进程（WS 注册 V24 契约 + 独立端口 19069）；Momoi 是自托管单体应用，没有 xrl-router，也不应要求用户额外跑一个进程。
- 考虑过的方案：
  未单独记录
- 决策：
  把参考实现的**核心**（自包含网页登录、token 续期与轮换、网关转发与身份头）移植为 `apps/server/src/ai/workbuddy/`，以 `gateway_source: 'custom' | 'workbuddy'` 作为网关第一项配置；凭证由服务端持有、AES-256-GCM 加密落 `settings` 表，并随服务启动一个每分钟巡检的 keeper 自动轮换。转发以 `provider.ts` 的一个分支接入——**不改 SSE 解析、不改工具调用聚合、不改既有错误链路**。
- 为什么选这个：
  见「决策」
- 为什么不选其他：
  未单独记录。
- 后果：
  - server：新增 `ai/workbuddy/*`（config / web-login / credentials / token-manager / chat）、`routes/workbuddy.ts`；`ai/provider.ts` 增加 workbuddy 分支；`lib/config.ts` 读写 `gateway_source`；`index.ts` 启动 keeper；`lib/config-transfer.ts` 白名单与校验
  - shared：`AppConfig.gateway_source`、`WorkBuddyStatus` / `WorkBuddyLoginStatus`、`CONFIG_IMPORT_BAD_GATEWAY_SOURCE`
  - web：网关页新增智能源选择与凭证面板；右上角「从环境变量加载」仅在自配置时显示；三语新增文案
  - 测试：`test/workbuddy-token.test.ts`（密文落库 / 续期写回 / 无凭证提示）、`test/config-transfer.test.ts` 增补 gateway_source 用例
- 何时重新审视：
  未定义。
- 为什么不旁挂插件进程：
  - ❌ 需要用户多跑一个服务、多占一个端口，并引入「插件未启动 → 全站空回复」的新故障面；Momoi 的定位是单进程自托管。
  - ❌ 插件的 WS 注册/模型目录推送是 xrl-router 契约，对 Momoi 没有对应物，保留即死代码。
  - ✅ 移植后只剩「登录 / 换票 / 转发」三件事，与 Momoi 的 provider 契约天然对齐（WorkBuddy 上游本就是 OpenAI SSE，Momoi 本来就只发流式请求）。
- 为什么不把凭证直接当 api_endpoint + api_key 填进配置：
  - ❌ access token 有效期短、必须靠 refresh token 轮换；静态 URL+密钥配置无法在请求间换票，过期后全站对话失败且无法自动恢复。
  - ❌ WorkBuddy 要求 `X-User-Id` / `X-Domain` / `X-IDE-*` 等客户端身份头与链路头，静态配置也没有落点。
  - ✅ 服务端托管凭证 + 请求时取票，才能做到「登录一次，之后后台自动轮换」。
- 关键取舍：
  - **凭证加密用与库同存的随机密钥**（`workbuddy_store_key`）：目的是让 token 不以可读形式出现在 settings 表、备份与 SQL 查询结果中；并不宣称能抵御拿到整库的攻击者（本项目 `api_key` 本就明文存库，如实记录，不夸大）。
  - **keeper 不看「当前是否选中 WorkBuddy」**：管理员可能已登录但尚未点保存，按已保存配置跳过轮换会让凭证悄悄过期。无凭证时每分钟只做一次空查询。
  - **不读取本机 WorkBuddy App 登录态**：参考实现的 `WORKBUDDY_USE_LEGACY_APP` 路径绑定特定机器与 App 版本，与自托管部署冲突，明确不做。
  - **登录在服务端完成、浏览器只负责授权**：前端关页不影响换票完成，避免「必须盯着页面」的脆弱登录。
  - **`gateway_source` 纳入配置导入导出白名单**（枚举校验 `CONFIG_IMPORT_BAD_GATEWAY_SOURCE`），但凭证不导出；导入到新实例后仍需登录一次。

---
## ADR-D66：WorkBuddy 登录改为服务端截获微信二维码，面板不再弹出网页

- 日期：2026-10-25
- 状态：已废弃
- 背景（遇到了什么问题）：
  D64 的 WorkBuddy 登录让前端 `window.open(auth_url)` 打开腾讯托管登录页。实际登录页默认就是「微信扫码登录」，管理员每次都要多开一个标签页，体验割裂。已实测：登录页加载时会请求 `/console/auth/wechat-url` 拿到微信 OIDC 地址，随后从 `https://open.weixin.qq.com/connect/qrcode/<uuid>` 拉取二维码图片（image/jpeg）。
- 考虑过的方案：
  未单独记录
- 决策：
  服务端在 `beginLogin()` 后异步用无头系统浏览器打开 `auth_url`，拦截 `open.weixin.qq.com/connect/qrcode/` 的图片响应，转成 data URL 通过 `/login/status` 的 `qr_data_url` 下发给凭证面板；浏览器保持打开，让微信 OIDC 回跳并完成 state 换票，随后仍由既有的 token 轮询取票。前端**不再自动 `window.open`**，只在二维码未出现（无浏览器 / 超时）时提供「打开登录页」链接。
- 为什么选这个：
  见「决策」
- 为什么不选其他：
  未单独记录。
- 后果：
  - server：新增 `ai/workbuddy/wechat-qr.ts`、`lib/headless-browser.ts`；`token-manager.ts` 登录会话增加 `qrDataUrl` 与浏览器生命周期；`workbuddy/config.ts` 新增浏览器 / 二维码等待配置
  - shared：`WorkBuddyLoginStatus.qr_data_url`
  - web：WorkBuddy 凭证面板直接展示微信二维码，移除自动弹窗，保留「打开登录页」回退链接；三语文案同步
  - 测试：`test/workbuddy-token.test.ts` 新增二维码截获 / 超时回退用例；本机真实冒烟在 3.2s 内截获 image/jpeg 二维码
  - 文档：`module-workbuddy.md` 登录流程、环境变量、接口契约与验收标准同步
- 何时重新审视：
  未定义。
- 关键取舍：
  - **复用同一次浏览器会话完成 OIDC**：只把二维码搬进面板，不尝试在 Node 端重放微信回调；浏览器是官方登录链路的执行者。
  - **浏览器不可用则优雅回退**：`openWechatQrLogin` 返回 null，登录仍可用旧方式（点击链接在管理员自己的浏览器完成），不会因为缺少 Edge/Chrome 而完全不可用。
  - **浏览器启动器独立成模块**：抽出 `lib/headless-browser.ts`，通过 `WORKBUDDY_BROWSER_*` 配置通道、可执行文件与参数。
  - **二维码只在下发窗口期出现**：`pending` 时随状态轮询下发，成功 / 失败后不再返回；日志不打印二维码内容。
  - **仍是全局单凭证**：与 `api_key` 同级，一次扫码全站生效；退出登录会关闭登录浏览器并删除凭证。
  - **凭证面板状态机通用化**：`WorkBuddyCredentialPanel` 使用通用文案键（等待扫码 / 刷新二维码 / 扫码登录 / 重新登录 / 退出登录 / 超时与失败提示），后续新增凭证类型可复用同一套状态机。

---
## ADR-D67：Agent 模型改为上游目录下拉 + 自定义回退

- 日期：2026-10-25
- 状态：已采纳
- 背景（遇到了什么问题）：
  Agent 的 `model` 一直是自由文本输入。切到 WorkBuddy 内置上游后，模型 ID 不再是常识（`glm-5.3`……），管理员只能另找文档；写错要等到对话才暴露。
- 考虑过的方案：
  未单独记录
- 决策：
  1. 新增管理端点 `GET /api/admin/gateway/models`，按当前保存的 `gateway_source` 返回模型目录：
     - `custom`：`GET {api_endpoint}/models`（OpenAI 兼容，`api_key` 非空时带 Bearer）
     - `workbuddy`：云端目录 `/v2/enterprises/personal/models`（先检查登录态，未登录不发起请求）
  2. Agent 表单的模型字段换成下拉，末尾固定一个「自定义」项；目录为空或当前值不在目录内时自动切到自定义输入。
  3. 目录接口失败不返回 5xx，降级为 `models: []` + `warning`；保存时服务端不校验模型是否在目录内。
- 为什么选这个：
  见「决策」
- 为什么不选其他：
  未单独记录。
- 后果：
  - shared：`GatewayModelOption` / `GatewayModelList`
  - server：新增 `ai/models.ts`、`ai/workbuddy/models.ts`、`ai/workbuddy/headers.ts`（从 `chat.ts` 抽出的身份头）；`routes/admin.ts` 新增 `/gateway/models`；`ai/workbuddy/config.ts` 新增 `WORKBUDDY_MODELS_PATH`
  - web：新增 `ModelPicker`，`AgentManager` 的模型输入替换为下拉；三语新增文案
  - 测试：`test/gateway-models.test.ts`（custom 归一化 / 失败降级 / workbuddy 未登录与目录解析）
  - 文档：`module-agent.md`、`module-config.md`、`module-workbuddy.md`、`ARCHITECTURE.md`、`PRD.md` 同步
- 何时重新审视：
  未定义。
- 为什么不在保存时校验模型：
  - ❌ 上游目录随套餐 / 版本变化，硬校验会让历史 Agent 无法保存；
  - ❌ 自定义端点可能只实现 `/chat/completions` 而没有 `/models`；
  - ✅ 下拉只是输入便利，唯一事实仍是 `agent.model` 字符串。
- 为什么不做服务端缓存：
  - 目录没有失效通知；缓存会让「换了套餐 / 换了端点」后的第一次编辑看到旧列表。
  - 每次打开表单拉一次，代价是一次 GET；失败已有降级路径。
- 关键取舍：
  - **WorkBuddy 目录与对话共用身份头**：从 `chat.ts` 抽出 `headers.ts`，目录请求只换 `Accept` 并去掉对话链路头。
  - **文生图模型不进下拉**：`tags` 含 `text-to-image` 的条目被过滤，避免把图像模型选给对话 Agent。

---
## ADR-D69：消息气泡改为右键 / 长按菜单，编辑在气泡内联提交

- 日期：2026-10-25
- 状态：已采纳
- 背景（遇到了什么问题）：
  旧交互只在**用户消息左侧**放一个常驻「更多」按钮，菜单只有「回退」和「强制合规重试」，且回退把原文填回输入框、用户再手动发送；AI 消息没有任何操作。用户希望所有消息都能复制 / 编辑，并区分「改自己的消息」与「改 AI 的消息」。
- 考虑过的方案：
  未单独记录
- 决策：
  1. **统一菜单**：移除左侧常驻按钮；每条气泡桌面端右击、移动端长按弹出菜单——AI 消息为 复制 / 编辑，用户消息为 复制 / 编辑 / 强制重试。移动端额外用 480ms 长按派发 `contextmenu`（Radix 自带 700ms，保留为兜底）。
  2. **内联编辑**：编辑框只出现在气泡处，取消 / Esc 不产生请求；提交才改历史。
  3. **编辑自己的消息 = 原子截断 + 重新发问**：`POST /api/chat` 携带 `edit_message_id`，服务端在同一次请求里删除目标及其后所有消息、插入新文本并生成回复；目标附件沿用原消息。
  4. **编辑 AI 消息只改历史**：`PATCH /api/conversations/:id/messages/:messageId`；不触发上游请求，后续对话从 DB 装配历史时自然生效。
  5. **强制重试只用于自己的消息**：回退（DELETE）+ 以 `_force_compliance` 重发，行为不变。
  6. **AI 消息不提供强制重试**：编辑已经覆盖「改写 AI 回复」的需求；再为同一目标提供第二套写入口只会让用户在两套语义（改历史 vs. 重新生成）之间做无意义的选择，也避免群聊 / 世界模拟里再引入一套单条重生成的事件流与状态副作用。
- 为什么选这个：
  见「决策」
- 为什么不选其他：
  未单独记录。
- 后果：
  - server：`routes/chat.ts` 新增 `edit_message_id` 处理；`routes/conversations.ts` 新增 PATCH 消息端点；新增 `lib/message-edit.ts`（trace 重写）；`ai/tts.ts` 新增 `clearVoiceCache`
  - shared：新增错误码 `CHAT_EDIT_UNSUPPORTED`
  - web：新增 `ui/context-menu.tsx`、`chat/MessageActions.tsx`；`MessageBubble` 增加内联编辑并移除左侧菜单；`MessageList` / `ChatPanel` / `App` 改传编辑回调；`useChat` 新增 `editMessage`；移除 `InputBar.externalValue` 回填路径；`useVoice` 增加「编辑后缓存失效」处理
  - 测试：新增 `test/message-edit.test.ts`（trace 重写）
  - 文档：`module-chat.md`〈消息操作〉、`module-conversation.md` 的 PATCH 契约
- 何时重新审视：
  未定义。
- 为什么不做 AI 单条重试：
  - ❌ 群聊 / 世界模拟中，「重说」要么重跑整轮（与「单个气泡」相悖），要么只重写一条却让后续消息基于旧内容（语义不一致）；两种取舍都不划算。
  - ✅ AI 回复的改写需求由 PATCH 编辑精确满足：只改该气泡、不发上游请求，后续对话自然使用新历史。
  - ✅ 用户自己的消息仍保留「强制重试」——它需要真正重新生成回答，和编辑是两件事。
- 为什么不复用旧回退做编辑：
  - ❌ 旧回退是「删库 + 把文本填回输入框 + 用户再点发送」两步；中途离开就永久丢了消息。
  - ❌ 先 DELETE 再 POST 是两次网络请求，中间失败会留下「消息已删、未重发」的半状态。
  - ✅ `edit_message_id` 在一次 SSE 请求里完成删除 / 插入 / 生成，并带 `_retry` 幂等判定。
- 关键取舍：
  - **AI 消息的 trace 只替换正文**：思考 / 工具 / 卡片保留，末尾追加新正文；不重放思考，也不改写工具结果。
  - **编辑 AI 消息清空 suggestions 与语音缓存**：旧建议与旧音频对应的是旧文本，保留会误导。
  - **QQ 群只读**：QQ 群消息只保留复制（编辑会与 QQ 侧不同步）。
  - **生成中只允许复制**：编辑 / 强制重试在流式期间禁用；内联编辑期间完全抑制菜单，保留输入框原生右键与文本选择。

---
## ADR-D70：WorkBuddy 凭证面板的二维码阶段显式化

- 日期：2026-10-25
- 状态：已采纳
- 背景（遇到了什么问题）：
  WorkBuddy 的 `POST /login` 只完成 state 握手就返回，微信二维码由服务端在后台
  异步截获。前端在 POST 返回后立刻结束「启动中」状态，于是二维码还没出现时按钮就变回
  「刷新二维码」，并且「二维码未出现？点此打开登录页」链接在整个等待期间常驻——正常流程
  里它既误导又多余。
- 考虑过的方案：
  未单独记录
- 决策：
  WorkBuddy 登录状态增加 `qr_state`（`loading` / `ready` / `unavailable`）：

  - `loading`：浏览器启动 / 等待二维码，面板按钮保持「正在启动登录浏览器…」并禁用，
    顶部状态同步显示启动文案
  - `ready`：二维码已下发，按钮变为「刷新二维码」
  - `unavailable`：只有此时才在 `/login/status` 里下发 `auth_url`，面板显示失败提示与
    「在浏览器中打开登录页」最终回退；正常流程（`loading` / `ready`）不出现任何外链
- 为什么选这个：
  见「决策」
- 为什么不选其他：
  未单独记录。
- 后果：
  - shared：`WorkBuddyLoginStatus.qr_state` / `auth_url`
  - server：`ai/workbuddy/token-manager.ts` 增加二维码阶段状态与 `auth_url` 下发
  - web：WorkBuddy 面板按 `qr_state` 控制按钮与回退链接；三语文案
  - 测试：新增 `test/workbuddy-login.test.ts`（loading / ready / unavailable）
  - 文档：`module-workbuddy.md` 登录流程 / 接口契约 / 验收标准；`PRD.md`、`ARCHITECTURE.md`、
    `.env.example` 同步
- 何时重新审视：
  未定义。
- 为什么保留回退链接而不彻底删除：
  - 服务端没有 Edge/Chrome 时，无头浏览器截获不到二维码；此时在管理员自己的浏览器打开
    `auth_url` 仍能完成 OIDC（state 存在腾讯服务端，换票仍由服务端轮询完成）。
  - 把回退限制在 `qr_state=unavailable` 之后：正常流程干净，失败时仍有一条可用出路。
