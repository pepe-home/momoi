# DECISIONS

> 分组：工作区、状态条与生成式卡片。

> 本文件是 `docs/DECISIONS.md` 的展开。字段：日期 / 状态 / 背景 / 考虑过的方案 / 决策 / 为什么选这个 / 为什么不选其他 / 后果 / 何时重新审视。

## ADR-D50：会话工作区——workspace_id 创建时锁定永不 UPDATE、删除悬空渲染、磁盘永不迁移

- 日期：2026-09-30
- 状态：已采纳
- 背景（遇到了什么问题）：
  需要会话分组（文件夹）能力，且**同一工作区内的会话共享文件沙箱**。会话是否可移动到工作区、删除工作区时文件怎么办，是本决策的核心权衡。
- 考虑过的方案：
  未单独记录
- 决策：
  1. `conversations.workspace_id` **只在创建时写入，永不 UPDATE**——会话创建时锁定一个工作区（或未分组），之后不可移动（用户明确要求：「因为产生的文件都在工作区里」）
  2. 删除工作区 = 单行 `DELETE FROM workspaces`；成员会话的 `workspace_id` **悬空**（原样保留），前端按未分组渲染（防御性过滤）；沙箱仍锚定原 `ws-<id>` 目录——文件照旧可访问、旧共同体成员之间仍共享
  3. 沙箱根解析：`workspace_id` 非空 → `data/workspaces/ws-<id>/`（共享），NULL → `data/workspaces/<convId>/`（私有）；磁盘目录**永不删除、永不迁移**
  4. 会话「删除」在 UI/API 语义上改称**归档**（本就是 `deleted_at` 软删除，名实相符）
- 为什么选这个：
  - **移动会话 = 文件迁移困境**：共享目录中的文件无法归属单一会话，迁移要么同名覆盖（灾难）、要么全量拷贝到每个成员（配额爆炸），且（sql.js 时代）本地库无可用事务、中途失败产生半迁移状态——「不可移动」从根上消灭了这一类问题。（注：D61 换 node:sqlite 后本地已具备事务能力，但为同步回调，与现有 async 迁移结构不兼容；「不可移动」决策的核心理由是文件归属，不受影响）
  - **删除工作区不置 NULL 会话行**：保持「单行 DELETE」的原子性（无事务下最安全）；悬空值 + 前端防御渲染达到与「UPDATE 置 NULL」相同的 UI 语义，却不触碰成员数据
  - **磁盘永不删**：避免不可逆数据丢失；重建同名工作区 = 新 id 新目录，无复活歧义
  - `ws-` 前缀隔离 workspace id 与 conversation id 两个 UUID 命名空间，人肉可辨可 grep
- 为什么不选其他：
  未单独记录。
- 后果：
  - 新增 `workspaces` 表 + `conversations.workspace_id` 列（双方言幂等迁移）；`/api/workspaces` CRUD + 三处会话创建链路注入（chat 首条消息 / worlds / conversations）+ `GET /api/conversations/search`
  - `SandboxFS` 构造函数私有化，改经 `forConversation()` 工厂解析沙箱根（6 个调用点全部切换）；配额（100MB/500 文件）语义变为**每共享目录一份**（全组共享额度，同名文件后写覆盖先写——共享文件夹的本意）
  - 草稿态（单聊/群聊）以 `draftWorkspaceIdRef` 随首条消息锁定工作区；草稿上传附件提前建会话时同样携带
  - 详见 `docs/specs/module-workspace.md`
- 何时重新审视：
  未定义。

---
## ADR-D51：移除思考模式开关（恒开）+ 输入框工作区下拉取代侧边栏工作区内新建

- 日期：2026-09-30
- 状态：已采纳
- 背景（遇到了什么问题）：
  两个 UI 冗余：① 输入框的「深度思考」开关在实践中从不关闭（推理质量普遍优于省下的延迟），却占据常驻按钮位；② 侧边栏工作区行的「在此工作区新建会话」+ 按钮，与输入框的常驻操作位功能重叠。
- 考虑过的方案：
  未单独记录
- 决策：
  1. 移除输入框「深度思考」开关，`thinking_mode` 客户端恒发 `true`（服务端本就 `thinking_mode !== false` 默认开启，wire 契约不变，IM 渠道不受影响）
  2. 原位替换为**工作区下拉**：草稿态（无活动会话）选择新会话的目标工作区；已有会话禁用并展示归属（`workspace_id` 锁定不可移动，D50）
  3. 删除侧边栏工作区行的「在此工作区新建会话」按钮——其职能由下拉完全接管
  4. 前端状态从「每草稿一把锁」（`draftWorkspaceIdRef`，建草稿时写入）改为**单一选择**（`useChat.newChatWorkspaceId`，state + ref 镜像）：显式新建草稿、首页隐式草稿、群聊草稿（新工作流对话框的选择同步进来）共用；选择是粘性的（记住上次选择），登出重置
- 为什么选这个：
  - 恒开思考：删除开关比保留「永远为真的开关」诚实；服务端默认语义（省略即真）早已覆盖所有非 Web 渠道
  - 下拉取代侧边栏按钮：新建会话的意图发生在输入侧（写第一条消息时），工作区选择放在输入框里离决策点最近；侧边栏按钮要求先建工作区再悬停找 +，可发现性差
  - 单一选择替代草稿锁：草稿本来就无法回访（无 hash、无切换入口），「每草稿一把锁」与「全局一个选择」在可观察行为上等价，后者少一个状态源、下拉展示值与建会路径天然一致（无错位窗口）
  - `asWorkspaceId` 运行时守卫保留：下拉 onValueChange 与「(id?) => void → () => void」的宽松赋值仍可能漏进 DOM 事件（337e83e 的教训），守卫是唯一兜底
- 为什么不选其他：
  未单独记录。
- 后果：
  - `useChat`：`draftWorkspaceIdRef` 移除，导出 `newChatWorkspaceId` / `setNewChatWorkspace`；`createConversation` 去掉 workspaceId 形参（目标工作区读全局选择）；`startGroupDraft` 的显式选择同步进全局选择
  - `App.ensureConversation`（草稿态上传提前建会）改读 `newChatWorkspaceId`，与首条消息建会路径同源
  - i18n：删 `chat.deepThinking`、`sidebar.newInWorkspace`，增 `chat.workspacePicker`
  - 已有会话的下拉禁用展示悬空工作区时按未分组渲染（与侧边栏防御语义一致）
- 何时重新审视：
  未定义。

---
## ADR-D52：会话状态条——会话累计消耗 + 「最近一次生成」的耗时/上下文快照（估算退化 + 服务端权威发放）

- 日期：2026-09-30
- 状态：已采纳
- 背景（遇到了什么问题）：
  输入框下方要回答四个问题——这个会话**一共烧了多少 token**、这一轮等了多久、生成有多快、上下文有多满。三个约束把这件事变复杂：① OpenAI 兼容网关**大多不在流式响应里带 usage**（`include_usage` 不是通用约定），部分数据得同时有「真值 / 估算」两条路径；② 空回复搬迁重试会让「同一轮生成」内部出现一次报废的尝试；③ 状态要在多设备上显示，而任何两份并存的快照都会立刻引出「谁更新」的问题。
- 考虑过的方案：
  未单独记录
- 决策：
  1. **快照口径 = 最近一次生成**（耗时 / 上下文 / tok/s / 轮 / 步 每轮覆盖写，同一会话连发两条消息不累加）；**唯一例外是累计消耗 `totalTokens`，它跨生成累加且只增不减**（见 8）
  2. **状态条显示 `durationMs`（本轮生成墙钟），而不是轮/步**：单聊 = AI 循环段（含工具执行与重试），群聊 = 整轮编排（含发言裁决）。轮/步 作为**诊断字段**保留在快照里（将来做生成中实时进度或诊断面板要用），但不上 UI
  3. **轮 = LLM 调用次数（`streamFn` 调用次数），步 = 工具执行次数（`tool_execution_start`）**：都是「发生即计数」，不看 `turn_end` / `tool_execution_end`——成败不改变计数；无工具调用的会话步数恒为 0，属正常而非计数缺失
  4. **上游无 usage 时退化为字符估算**（`tokens.ts`：CJK ≈0.6 tok/字、其余 ≈1 tok/4 字符）：估算只体现为数据里的标记（`estimated` / `totalEstimated`），**状态条不渲染任何 `≈`**（只列裸数字）；**`estimated` 必须与 `contextTokens` 同源**（群聊聚合里一处取 last、一处取 some 就会把真值错标成估算）
  5. **空回复搬迁重试 = 整体作废**：轮/步/用量累计器（`GenUsageAcc`）一起清零
  6. **上下文窗口单一真源**：管理端 `context_window`（缺省 128000）同时喂 Pi 循环的 `model.contextWindow` 与状态条百分比的分母
  7. **状态由服务端权威发放，客户端不参与裁决**：快照只在两处发放——生成结束的 `stats` SSE 事件、会话详情 `GET /api/conversations/:id`；**列表端点不携带 stats**。客户端一律原样覆盖（`storeServerStats`），不比较、不合并、不判新旧，快照里因此**没有时间戳字段**
  8. **累计消耗 = 账单口径**：`totalTokens` = Σ 每一次 LLM 调用的（输入 + 输出），跨所有生成、所有轮次累加——**含每轮重发的整个上下文**，含思考（属 completion）。快照每次覆盖写，而该值**只增不减**
  9. **首次落库用历史粗估回填**：存量会话从 0 起算会明显偏小 → 快照里还没有 `totalTokens` 时用 `estimateHistoricalBill` 粗估历史起点，并让该会话的累计**永久标记为含估算**（`totalEstimated`，只进数据不上 UI）
  10. **各渠道共用同一个落库入口**（`lib/stats-store.ts`）：网页 / QQ / 微信——累计必须覆盖所有渠道的生成，否则绑定 IM 的会话在网页端会显示偏小的数
- 为什么选这个：
  - **重试并入会一连算错四个字段**：作废轮的轮数被计入；tok/s 用「作废轮 completion ÷ 重置后的时长」虚高；上下文取到作废值；`hasUsage` 残留让估算标记消失——一个没清干净的残留值污染整个状态条
  - **发放权不下放客户端**：最初想过让客户端在「实时值 vs DB 快照」之间判新旧（时间戳晚者胜），也想过给列表响应加请求序号。两者都是把「谁更新」的判断交给客户端——一旦状态有两个来源、又要客户端裁决，就得为它设计一套排序规则，而这套规则的每个边界都得再论证一遍。真正的根因是**发放面太宽**：列表刷新频繁（`conv_sync` / `unread_update`），把快照塞进列表就等于给状态条开了第二个来源。收窄到「生成结束事件 + 会话详情」两个发放点后，客户端只需原样接收，时间戳与序号都不需要了
  - **代价明写在契约里**：客户端不纠正乱序（迟到的详情响应可能带着上一代快照），等下一次发放收敛；有序性由服务端负责。这是「客户端不替服务端裁决」的自觉代价，不是遗漏
  - **为什么不显示轮/步**：`步` 与界面**重合**——它恰好等于本轮工具气泡数（`tool_execution_start` 与气泡一对一），用户能自己数；`rounds` 反而**制造疑问**——界面上没有它的对应物，唯一沾边的是 thinking 里的「思考片段 N」，而那只覆盖**产生思考的轮**，于是会出现「条上 4轮 vs 正文片段 1..3」的自相矛盾；群聊下它是各成员之和（3 个 Agent 各 2 轮 → `6轮`），可用户并未经历「6 轮」。且两者都**不能当进度用**：快照只在生成**结束**时发放一次，生成中显示的是上一轮的数。换成 `durationMs` 后自解释、零歧义、不冗余，与上下文占用%一起回答「为什么等这么久 / 花了多少」。字段仍留在快照里，因为代价近乎为零（同一列 JSON 里两个整数）而诊断价值真实
  - **哪些字段是「当场捕获」而非「算出来的」**：`tokensPerSecond` 的分母（每轮纯流式时长）、`durationMs`（墙钟——请求早已结束，事后无从复得）与 `contextTokens` 的真值（上游 usage）在 DB 里没有任何别的痕迹，只能当场捕获；`steps` 事后可从 `messages.trace` 精确数出，`rounds` 只能靠 thinking 分段近似（没产生思考的轮会漏）。整份落库不是因为「算不出来」，而是口径是「最近一次生成」——这个边界只有当场知道，且列表/详情要 O(1) 读出
  - **估算而非留空**：状态条的价值在趋势；token 估算误差（±20%）远小于「这一格没有数」
  - **窗口只留一处**：Pi 侧与前端百分比分母各持一份，会出现条上写着 45% 而循环按另一套窗口判断的自相矛盾
  - **为什么是账单口径（而非「内容各计一次」）**：模型 API 计费的就是「这次请求带了多大的输入 + 产出多少」，而 agent 循环每轮都要把整个上下文重发一遍——一轮里调 3 次工具再回答，同一段上下文就被计了 4 遍。按「内容总量」口径（会话内容各计一次）更符合直觉，但那**不是消耗**，两者能差一个数量级（同一例：约 50K vs 约 190K）。状态条要回答「这个会话烧了多少」，所以取账单口径
  - **为什么回填而不是从 0 起算**：累计是这项能力上线后才开始记录的，存量会话（几十条历史）从 0 起算会显示明显偏小的数——那不是「精确」，是缺了一半还装作完整。回填只是粗估（字符估算、缺历史 thinking、系统提示词取当前值），所以该会话的累计**永久标记为含估算**（`totalEstimated`）
  - **为什么不做用量流水表**：累计是「读旧值 → 加增量 → 写回」的 RMW，同一会话真并发两个生成（网页双设备同时发；IM 侧有 `im/locks.ts` 的会话锁、网页侧无锁）理论上会丢一次增量。彻底的解法是「每次生成追加一行用量流水、总额读时求和」（无竞态、可审计），代价是新表 + 双方言迁移 + 读取聚合；而这里丢一次增量的概率极低、影响面仅一个会话的一个数字。取舍记录在此，真出问题时按此改造
- 为什么不选其他：
  未单独记录。
- 后果：
  - `ConversationStats` 进入 `packages/shared/src/types.ts`；新增 `conversations.stats` TEXT 列（SQLite / PG 双方言幂等迁移）
  - 新增 `apps/server/src/ai/tokens.ts`（字符级估算）、`apps/server/src/ai/conversation-stats.ts`（累计口径纯函数）与 `apps/server/src/lib/stats-store.ts`（落库口，三渠道共用）
  - `genUsage` 扩展为 `{ outputTokens, streamMs, billTokens, billEstimated, priorBillEstimate }`，群聊编排器返回同形聚合体
  - 新增 `stats` SSE 事件；`GET /api/conversations/:id` 反序列化返回（**列表端点不返回**，见上）；`AppConfig.context_window` + 管理端「模型上下文窗口」设置项
  - 计时点：`pi-adapter` 记 `loopStartedAt`（AI 循环前）→ `durationMs`；`group-orchestrator` 记 `groupStartedAt`（整轮编排）→ 群聊口径
  - IM 三处（QQ C2C / QQ 群 / 微信）：回复落库后广播 `stats` 事件并调落库口——IM 侧的消耗计入会话累计
  - `useChat`：新增 `storeServerStats`（唯一的写入点，原样覆盖），在 SSE `stats` 事件、`loadConversation`、`conv_changed` 对账、流收尾对账四处接收；`renamePartition` 迁移该分区
  - `InputBar` 状态条：`工作区 | 累计 N tok | 耗时 · tok/s | 上下文 P%`；`formatTokenCount` 支持 `M` 级；存量快照缺字段的簇整簇隐藏
  - 回归测试：`apps/server/test/stats.test.ts`（15 断言，伪造 fetch 驱动真实 `runPiAgentLoop`）+ `apps/server/test/conversation-stats.test.ts`（12 断言，纯函数），均不依赖 .env / 数据库 / 磁盘
  - 契约见 `docs/specs/module-chat.md`〈会话状态条〉
- 何时重新审视：
  未定义。

---
## ADR-D53：配置导入导出纳入网关段（含明文 api_key）+ 端到端 PIN 二次校验

- 日期：2026-09-30
- 状态：已采纳
- 背景（遇到了什么问题）：
  `buildExportBundle` 只导出 `experience / agents / users` 三段，并在代码、类型、文档、测试四处明文写着「**绝不导出** api_endpoint/api_key」。结果是换机器或灾备时，最关键的网关配置（端点、密钥、上下文窗口、4 个开关）反而要手抄——bundle 自称「跨实例迁移」工具，却恰好搬不走迁移时最需要的那部分。另外两处版式问题同类：后台「配置」页挂在「网关」下方，而它承担的是整机迁移这类更高层动作；网关页的「模型上下文窗口」被 4 个功能开关与「端点/密钥」隔开，同属连接参数的两项不挨着。
- 考虑过的方案：
  未单独记录
- 决策：
  1. 新增顶层 `gateway` 段（7 字段，与网关页一一对应），导出**生效值**（`map.get(key) || env.*`），**含 `api_key` 明文**
  2. `BUNDLE_VERSION` 保持 1——新段是可选增量，旧文件照常通过校验；升到 2 会让 `version !== BUNDLE_VERSION` 拒收所有既存文件
  3. 应用顺序改为 `gateway → experience → users → agents`，且 gateway 单独占一次 `updateConfig`，**不可与 experience 合并**
  4. 导出与导入的**正式落库**都需 PIN 二次校验；**每次导出都重新验**，导入的 dry-run 不验
  5. 导出端点 `GET` → `POST`（PIN 放请求体，不进 URL/日志）；导出/导入两个端点加入前端 `CREDENTIALS_ENDPOINTS`
  6. 侧边栏「配置」上移到「网关」之上（默认落地页仍是网关）；网关页 `context_window` 上移到 `api_key` 之下
  7. `gateway.api_endpoint` **不做** URL 形态校验
- 为什么选这个：
  - **为什么要推翻「绝不导出密钥」**：那条不变量的收益是「文件可安全分享」，代价是灾备不完整——而真正被需要的是换机，两者不可兼得时取迁移完整性。且这**不是新增暴露面**：`GET /api/admin/config` 早已明文回传 `api_key`（`module-config.md`〈API Key 未脱敏〉记录了这条既有事实）。既然密钥在会话里本就明文可见，旧不变量掩盖的其实是「导出」这个**动作**，而不是密钥的存在——真正该补的是对这个动作的身份确认，而不是假装密钥不外流
  - **为什么是 PIN**：复用既有的 `verifyPin` + IP 失败计数，零新错误码、零新表、零新失效逻辑。代价必须承认：导出把密钥从「会话内的一个响应」变成「落盘的文件」——可离线传播、永不过期，风险等级确实更高，所以门禁加在动作上
  - **为什么每次导出都验（否掉「验一次发短期令牌」）**：令牌需要新的存储与失效规则，而导出的频率本就极低（迁移/备份时），每次重输的摩擦可以忽略——用一套状态机换来的便利不值
  - **为什么 dry-run 不验**：它不写库，摘要也只承载字段名（`ImportSummary` 的类型注释里写死这条）。把门禁挪到预检只会让反复试导变得难受，防线却一寸未增
  - **为什么 gateway 必须最先落库**：`use_external_image_hosting` 决定后面 favicon/background/avatar 的 base64 是否转 CDN，而 `maybeUploadDataUrl` 实时调 `isExternalImageHostingEnabled()`——**直读 `settings` 表，不走 config 缓存**。上传判定发生在任何写入之前，因此「同一份文件既开图床又带 base64 图片」只有在开关先落库时才成立；合并成一次 `updateConfig` 会静默失效
  - **为什么 `api_endpoint` 不校验 URL 形态**：`PUT /api/admin/config` 本身零校验，且 `.env` 里 `localhost:11434/v1` 这类无 scheme 写法很常见——强求 http(s) 会让**自家导出的文件被自家拒收**。`isHttpUrl` 是给图片值与 OIDC URL 写的，不该扩用到此处
  - **为什么导出「生效值」而不是 `settings` 原始行**：后者不泄露 `.env` 密钥，但 `.env`-only 实例导出的文件对迁移毫无用处，与需求直接冲突。代价（`.env` 密钥被带走 + 目标实例的该值被钉住、此后改 `.env` 不再生效）记录在 `module-config.md` 的导出范围一节与本条决策里，而不是留作暗坑——**不**占用界面文案：导出页的警示只保留一句「导出文件含 API 和 OIDC 密钥，请谨慎保管该文件。」（三语同款短句）
  - **为什么 `BUNDLE_VERSION` 不升**：新段可选，v1 文件（无 gateway）仍全部有效；反之升 2 会拒收所有既存文件，而「向前兼容」本来就做不到——新文件打到旧服务端会撞顶层白名单报 `UNKNOWN_TOP_KEY`，报错信息比 `BAD_VERSION` 更具体，没有损失
- 为什么不选其他：
  未单独记录。
- 后果：
  - `packages/shared/src/types.ts`：新增 `ConfigExportGateway`、`ConfigExportBundle.gateway`、`ImportSummary.gateway`
  - `packages/shared/src/errors.ts`：新增 4 个 `CONFIG_IMPORT_*` 码（`UNKNOWN_GATEWAY_KEY` / `BAD_API_ENDPOINT` / `BAD_API_KEY` / `BAD_CONTEXT_WINDOW`）；**`BAD_API_KEY` 刻意不带 params**，避免模板插值把密钥回显进错误消息。`error-registry-i18n.test.ts` 的码数基线 150 → 154
  - `lib/config-transfer.ts`：`GATEWAY_KEYS`、`validateGateway`、`computePlan`/`planToSummary` 增 gateway、`applyImportBundle` 首步写 gateway
  - `routes/admin.ts`：`requirePin`（standAlone 短路）、export 改 POST 并加 `Cache-Control: no-store`、import 在落库前 `requirePin`
  - `lib/api.ts`：`exportConfig(pin)` / `importConfig(content, pin)`；`CREDENTIALS_ENDPOINTS` 增两条（否则一次 PIN 打错会被通用 401 路径清会话登出）
  - `ConfigTransfer.tsx`：新增 `PinForm`——导出用独立弹窗，导入在预检弹窗内**原地切换**到 PIN 视图（不叠 Radix 弹窗）
  - `AdminPanelMain.tsx`：`ADMIN_TABS` 顺序（后随界面外壳重构由 `AdminSidebar.tsx` 合并而来）；`GatewaySettings.tsx`：`context_window` 上移
  - i18n 三语：4 个 `errors.*`、`configSummaryGateway`、`configPin*`；**改写** `configExportDesc` / `configExportSecretWarn`（原文写着「不包含网关密钥与 API Key」，已为假）
  - 测试：`config-transfer.test.ts` 48 项（导出白名单断言由「不含」翻转为「含」；**fake 的 `updateConfig` 必须联动 `externalHosting`**，否则顺序断言测不出东西）
  - 文档：`module-config.md`（导出范围/校验规则/接口契约/应用顺序/PIN 门控；顺带订正 `support_attachments`、`support_infinite_mode` 的默认值——代码是 `!== 'false'` 即默认 true，文档原写 false）、`module-admin.md`（面板小节已过期：写「6 个标签页」且含 `Branding`，更正为当前 8 个 tab 与实际顺序）
- 何时重新审视：
  未定义。

---
## ADR-D54：生成式卡片（Intelligent UI）——Chat Components 范式、每组件族一工具、trace 零迁移持久化

- 日期：2026-10-09
- 状态：已采纳
- 背景（遇到了什么问题）：
  OpenAI 2026-10 随 GPT-6 推出 "Intelligent UI"（模型在聊天流中直接渲染交互式界面）。Momoi 计划以此统一 mermaid 绘图、数据卡片、minigame 三类能力的交付底座，并补齐「用户与 AI 生成的 UI 交互后回流模型」能力。OpenUI 逆向显示 ChatGPT 的实现是专用声明格式（DIL = Markdown + JSX 风格标签 + 内嵌状态逻辑）+ 服务端周期性全量重编译 + `issueNewTurn` 回流——该路线以模型针对性训练为前提，且已知缺陷多（重发冗余、刷新丢状态、逻辑错误静默）。
- 考虑过的方案：
  - ❌ DIL 式专用格式：需模型针对性训练，与多模型 OpenAI 兼容平台定位冲突
  - ❌ 单一 `render_ui` 工具（component enum + 自由 props）：props 只能映射为自由对象，弱模型字段名幻觉率高；**协议层已按此兼容设计**——未来 ui 工具超 ~12 个时收敛为单工具，只换进料口
  - ❌ 新 JSON 列存交互事件：冗余且多处适配（见「原因」）
  - ❌ zod 前端校验：新依赖 + 与服务端 ToolSchemaProperty 双 schema 维护；唯一权威校验在服务端
  - ❌ recharts 系 manualChunks（vendor-chart）：Rolldown 会把强制块的**传递依赖闭包**（实测含 react / react-dom / clsx）吸入该块，导致入口静态预载整个图表块；交给默认拆分后 recharts 随卡片懒加载（~99KB gzip，仅首个图表卡拉取）
  - ⚠️ 回喂注入（M2）：模型现状连历史工具调用都不可见（saveAssistantMsg 不写 tool_calls 列）——卡片摘要注入是补齐 UI 状态感知而非泄漏，否则「把刚才的柱状图改成折线」类请求无法完成；每卡 ~15 token
- 决策：
  1. 采用 **Chat Components 范式**：模型经 `ui_*` 工具调用声明卡片（组件名 + schema 约束的结构化 props），服务端权威校验，SSE 推送 + trace 持久化，前端注册表懒加载渲染
  2. **每组件族一个工具**（ui_chart / ui_stat / ui_table / ui_diagram，分期扩至 form / app / character），统一 `createCardTool(spec)` 工厂 + `catalog.ts` 单源（工具定义 / 提示词目录 / 文档三处同源）
  3. **捕获点唯一**：`tool_execution_end` 分支捕获 `details.data.card` → trace 条目 + SSE `card` 事件（先于同次 `tool_result`）；不用 onUpdate 通道（执行 <1ms 无挂起前推送需求，且与持久化点分离会成双源）
  4. **持久化零迁移**：复用 `messages.trace` JSON 列新增 `{ type: 'card' }` 条目变体——重放链路（conversations 解析 → mapServerMessage → groupAndRenderTrace）全部既存
  5. **交互回流（M2）**：card-action 以 ```` ```card-action ```` 围栏进 user 消息 content（D5 suggestions 先例），**不建新端点**——前端合成协议消息走既有 `POST /api/chat` 的 SSE 管道
  6. 前端注册表手写轻校验（**否决 zod**）；图表颜色由前端固定色板分配（模型不可指定），双模式过 dataviz 校验器
- 为什么选这个：
  - **LLM 只能看到文本**——任何结构化 JSON 列在回喂时都要再序列化成文本注入，列只是冗余副本；围栏方案模型回喂天然可见、多设备中继免费、零迁移（决策 5 的决定性论据）
  - 交互回流的新一轮响应就是 `POST /api/chat` 的既有 SSE 流——专用端点要么把 650 行 streamSSE 抽出为共享函数（高风险重构），要么前端复制约百行流处理
  - typed schema 对弱模型的约束显著优于自由形状 props；每组件族一工具的独立描述可经 `tool/<name>` 片段单独覆盖
  - trace 列已存在；新列方案需 4 处迁移 + 回填 + 导出/中继适配，收益为零
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - `packages/shared/src/types.ts`：CardComponent / CardDescriptor / CardActionPayload；TraceEntry card 变体；ServerMessage card 事件
  - `packages/shared/src/{constants,schema-validate}.ts`：CARD_ACTION_FENCE；ToolSchemaProperty 子集通用校验器（新导出入口 `@momoi/shared/schema-validate`）
  - `apps/server/src/tools/ui-cards/`：catalog 单源 + card-tool 工厂；registry 注册 4 个工具
  - `apps/server/src/ai/pi-adapter.ts`：tool_execution_end 捕获；TypeBox Optional 修复
  - `apps/server/src/prompts/fragments/chat.ts`：chat/ui-cards 片段（capabilities 层；golden 快照全量更新）
  - `apps/web/src/components/cards/`：注册表 + CardRenderer / CardFrame / CardErrorBoundary + chart/stat/table/diagram 四组件；MessageBubble trace 分支；useChat card case；globals.css 色板；useDarkMode
  - 测试：schema-validate / card-tool / card-sse 三个新测试文件（server 213 全绿）
  - 文档：`specs/module-intelligent-ui.md`（新，M1-M5 完整契约）、`module-chat.md`（SSE 表 + 行为约束 18）、ARCHITECTURE / PRD 增量
- 何时重新审视：
  未定义。
- 附带修复：
  `jsonSchemaToTypeBox` 忽略 `required` 参数——TypeBox 默认所有属性必填，多可选字段工具（如 ui_chart）必然校验失败且无法执行；现按声明包裹 `Type.Optional`（既有工具一并恢复声明语义）

---
## ADR-D55：表单卡本地实时计算——受限公式 DSL（parse/eval 同源）、无 eval、本地交互不回传

- 日期：2026-10-09
- 状态：已采纳
- 背景（遇到了什么问题）：
  M2 交互闭环将一切表单提交都回传给模型。但「无状态工具」类卡片（汇率换算、单位换算、贷款月供等）的本质是**确定性小工具**：模型在声明期提供数据（汇率/系数）与公式，用户交互在卡片内即可算出结果——回传模型既慢（一个完整 LLM 往返）又贵（消耗轮次），且与 ChatGPT Intelligent UI 的既有事实相悖（其本地交互完全不离开响应，只有显式新回合动作才回流）。
- 考虑过的方案：
  - ❌ eval/Function 求值：注入面，且服务端无法安全校验
  - ❌ 固定算子库（汇率/单位专用组件）：组合爆炸，每个新工具都要发版
  - ❌ 自由 JS/自然语言公式：违背 Chat Components 的 schema 约束原则
  - ⚠️ 字段/表名沿用标识符 pattern，故字段名不可为 `ROUND`/`LOOKUP`（工具描述已提示）
- 决策：
  1. `ui_form` 增加可选 `compute` 配置：`{ formula, tables?, resultLabel?, resultUnit? }`——配置后卡片进入**计算模式**：输入变化即时求值、结果行实时显示（**不消耗对话轮次**）；提交按钮变为「发送给 AI」，把字段值与 `result` 一并带回模型
  2. 公式为**自研受限 DSL**：数字、字段名变量、`+ - * / ^`、括号、一元负号、`ROUND(x, n)`、`LOOKUP(字段, 表名)`；数据经 `tables` 内联（键 = select 选项值）
  3. **解析器与求值器置于 `packages/shared/src/formula.ts`**——服务端声明期校验（语法/未知字段/未知表/表名重复 → 自修复错误），浏览器端求值；单源同构
  4. 求值失败（缺值/非数值/除零/查无键/溢出）一律返回 `null`，UI 显示「—」——绝不上屏半成品数值、绝不抛错
  5. 计算模式**不锁定已消费**（常驻小工具，可反复调参、随时再发送）；结果经 `CardActionPayload.result` 随协议回传
- 为什么选这个：
  - 无状态工具的正确形态是「模型声明数据与公式，UI 本地计算」——回传模型对这类场景是纯浪费；计算是确定性的，本地结果与模型算的别无二致，且即时
  - 不用 `eval`/`Function`：手写词法 + 递归下降约 250 行，产物只有算术，天然无注入面；同时因为要**同源**（服务端校验 + 浏览器求值），字符串替换类偷懒方案不可维护
  - 刻意不做通用表达式语言（无比较/条件/字符串运算）：语法面每大一分，模型作者错误率与自修复成本就涨一分；长尾计算需求留给 AppBlock 逃生舱（M4）
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - `packages/shared/src/formula.ts`（新）与 package.json 导出；`types.ts` 的 `CardActionPayload.result`
  - `apps/server/src/tools/ui-cards/catalog.ts`：compute schema + 声明期校验 + 描述更新（golden 重生成）
  - `apps/web/src/components/cards/form/FormCard.tsx`（计算模式）；`cardInteractionStore` / `useGroupChat` / `CardActionChip`（result 透传）；i18n 三语 3 键
  - 测试：`formula.test.ts`（12 例）+ card-tool compute 5 例，server 242 全绿
- 何时重新审视：
  未定义。

---
## ADR-D56：生成式卡片仅限网页版——IM 渠道结构性关闭（工具 / 提示词 / 历史三重门）

- 日期：2026-10-09
- 状态：已采纳
- 背景（遇到了什么问题）：
  M3 原设计是「补齐 IM 渠道 trace 持久化，让 IM 触发的卡片刷新不丢」。产品决策反转：IM 渠道（微信 / QQ）**不开放**生成式卡片——卡片是网页版独享能力。IM 的载体（微信 / QQ 消息流）没有卡片渲染位，触发卡片对 IM 用户意味着「回复里少了一段内容」，只会制造困惑与无效的工具轮次。
- 考虑过的方案：
  - ❌ 保留 M3（IM 触发、仅 web 端可看）：链路可行但产品上割裂——同一会话两个渠道能力不一致且用户难以理解
  - ❌ 保留 IM trace 持久化（web 透明性收益）：与「IM 不开放」的叙事冲突，且会把渠道差异搅浑（web 端渲染 IM 消息的思考 / 工具栈）；已随 M3 一并撤回
  - ⚠️ M1-M3 窗口期的 IM 会话可能已落库含卡 trace——保留不动：网页端渲染无碍，模型侧因三重门不再注入
- 决策：
  1. **撤回 M3**（`git revert`）：微信 / QQ 链路恢复为不写 trace、不做卡片历史注入（回到卡片特性之前的语义）
  2. `RunPiAgentLoopOptions` 增加 `uiCards?: boolean`（缺省 true）——IM 渠道传 `false`，**三重门**同时生效：
     - **工具**：`createToolAdapter` 剔除全部 `ui_*`（`ToolContext.uiCardsDisabled`，仿 `memoryDisabled` 模式）
     - **提示词**：`chat/ui-cards` 片段不注入（上下文 `uiCards: []`）
     - **历史**：`augmentRowsWithCards` 不套用（模型看不到历史卡片摘要）
  3. 网页版（单聊 / 群聊 / 世界）不受影响，全量能力保留
- 为什么选这个：
  - **结构性关闭优于「触发但不显示」**：模型不知道卡片存在 → 不会承诺、不会调用、不会产生「看不到」的 UI；IM 用户始终拿到完整可读的文本回复
  - 三重门缺一不可：只关工具，模型仍会从目录 / 历史知道卡片并试图讨论；只关提示词，模型仍有工具可调
  - 闸门走既有 `memoryDisabled` 同款模式（ToolContext 标记 + adapter 过滤），验证成本最低
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - `git revert` M3 提交（820c4d1）；`ai/pi-adapter.ts`（选项 / 提示词上下文 / toolCtx / 工具过滤）、`tools/types.ts`（ToolContext）、`im/wechat/chat.ts` 与 `im/qq/chat.ts`（三处调用传 `uiCards: false`）
  - 测试：card-sse 增 IM 闸门双用例（关闭 → 无法触发；缺省 → 仍触发）；golden 增结构性断言（`uiCards: []` → 目录块消失）
  - 文档：module-intelligent-ui.md 的分期 / 工具面 / 行为约束 / 验收同步；`D55` 的 compute 能力同样仅网页版可用（受同一闸门约束）
- 何时重新审视：
  未定义。
