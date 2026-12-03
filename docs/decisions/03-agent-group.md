# DECISIONS

> 分组：Agent 内核与群聊。

> 本文件是 `docs/DECISIONS.md` 的展开。字段：日期 / 状态 / 背景 / 考虑过的方案 / 决策 / 为什么选这个 / 为什么不选其他 / 后果 / 何时重新审视。

## ADR-D21：Pi Agent Core 迁移——用成熟内核替换自研 Agent 循环

- 日期：2026-09-07
- 状态：已采纳
- 背景（遇到了什么问题）：
  项目自研 496 行 Agent 循环 (`src/server/ai/loop.ts`) 包含大量代码补丁：漂移检测 (`lastToolBatchSig`)、write_file 计数 (`writeFileCount`)、批量终止 (`terminate` 信号)、`finishReason='length'` 保护、收尾轮追加 (`runFinalAnswerRound`)、空回复兜底 (`lastFullText`)。这些补丁存在恰说明系统提示词不够强——一个真正好的 Agent 循环应让模型通过提示词自控，而非靠代码硬控。
- 考虑过的方案：
  - ❌ 继续修补自研循环：代码补丁会越积越多，与「用提示词引导行为」的设计哲学背道而驰
  - ❌ 使用 `pi-coding-agent`（TUI/CLI 完整框架）：引入 ModelRuntime、ResourceLoader、CLI 等不需要的依赖，过度耦合
  - ⚠️ 移除 `maxToolRounds` 硬性安全网：模型可能无限循环——但系统提示词中的「工具节制」规则 + Pi 自身的 compaction 机制提供了替代保护
- 决策：
  用 `@earendil-works/pi-agent-core` 的 `runAgentLoop()` 生成器替换自研循环，将代码补丁翻译为系统提示词硬性规则。
- 为什么选这个：
  - `runAgentLoop()` 工业级成熟度：多轮工具调用、并行执行、事件流、compaction 全部内置，无需自研
  - 代码量从 496 行自研循环 → 741 行适配层（含强提示词、工具适配、事件映射、消息转换），后者是声明式胶水代码而非控制流逻辑
  - 代码补丁逻辑转为提示词规则后，模型行为由「程序硬控」变为「AI 自觉遵守」，更符合 Agent 设计哲学
  - 移除自研循环消除了 5 个代码补丁类别的维护负担（漂移、写文件计数、终止、length 保护、兜底）
  - 工具参数校验从自研 JSON Schema 升级为 TypeBox 严格类型校验
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - 删除 `src/server/ai/loop.ts`（496 行）
  - 新增 `src/server/ai/pi-adapter.ts`（741 行）
  - 新增依赖：`@earendil-works/pi-agent-core`、`@earendil-works/pi-ai`、`@sinclair/typebox`
  - `package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml` 更新
  - 冒烟测试通过：流式对话、思考模式分段、工具调用、多轮工具、suggestions 解析全部正常
- 何时重新审视：
  未定义。
- 技术细节：
  - `pi-adapter.ts`（741 行）为适配层，包含：
    - `buildSystemPrompt()`：系统提示词，新增防漂移、写文件节制、工具节制三条硬性规则
    - `createToolAdapter()`：将 10 个 ToolModule 包装为 Pi AgentTool（TypeBox 参数 schema）
    - `createStreamFn()`：包装 `provider.ts` 为 Pi 兼容 `StreamFn`
    - `createEventEmitter()`：Pi `AgentEvent` → SSE `ServerMessage` 映射（含 suggestions fence 缓冲、思考片段注入）
    - `chatHistoryToAgentMessages()`：`ChatMessage[]` → Pi `AgentMessage[]` 转换
    - `runPiAgentLoop()`：入口函数，编排以上所有组件
  - `chat.ts` 仅替换一行 import 和调用（`runChatLoop` → `runPiAgentLoop`），其余逻辑不变
  - Pi 的 `AgentLoopConfig` 无 `maxToolRounds` 字段——模型自行决定何时停止，系统提示词中的「工具节制」规则替代了硬性轮次上限
- 取代的决策：
  D17（Pi 式并行）、D18（write_file 软提醒）、D20（漂移检测）

---
## ADR-D22：群聊上下文传递规范——他人发言以 user 角色 + 名字前缀注入

- 日期：2026-09-07
- 状态：已采纳
- 背景（遇到了什么问题）：
  群聊模式下用户发一条消息、多个 Agent 相继回复时，后回复的 Agent 经常复述/照抄前一个 Agent 的内容，出现「两个 Agent 回复一模一样」的现象。E2E 抓流对比确认：香子兰的回复开头与巧克力的回复逐字相同（先完整复述，末尾才加上自己的话）。
- 考虑过的方案：
  未单独记录
- 决策：
  1. 群聊上下文中，其他 Agent 的发言一律以 `role: 'user'` + `[Agent名字]: 内容` 前缀注入（`prepareGroupHistory` + 累计历史 push），模型据此区分「他人发言」「用户提问」与「自己该说的」。
  2. 系统提示词（`buildSystemPrompt` 的群组规则）明确说明 `[名字]: ` 开头的消息是他人/自己的历史发言，禁止复述、引用或延续，要求给出自己视角的独立回答。
  3. 连带修复：历史加载（`chat.ts`）保留 `agent_id` 字段，第二轮及以后仍能还原发言者身份；无限模式的中立 Agent 追问上下文同样显示 Agent 名字而非 UUID。
- 为什么选这个：
  见「决策」
- 为什么不选其他：
  未单独记录。
- 后果：
  - `provider.ts`：`ChatMessage` 增加可选 `agent_id` 字段
  - `group-orchestrator.ts`：新增 `prepareGroupHistory`；累计历史改用 user 角色
  - `chat.ts`：history 与 reloadHistory 保留 agent_id；中立追问上下文显示名字
  - `pi-adapter.ts`：群组规则提示词重写
- 何时重新审视：
  未定义。
- 根因：
  `group-orchestrator` 把前一个 Agent 的回复以 `role: 'assistant'` 注入后续 Agent 的上下文 —— 模型会把 assistant 角色的消息视为「自己之前说过的话」，于是把自己的回答写成对那段话的复述/延续。

---
## ADR-D23：SSE 写入串行化——防止流关闭时尾部事件丢失

- 日期：2026-09-07
- 状态：已采纳
- 背景（遇到了什么问题）：
  E2E 测试发现群聊 SSE 流总是缺少最后一个 Agent 的 `agent_done` 与 `group_done` 事件（服务端日志显示 `send` 已调用成功，客户端却收不到），导致客户端一直处于 loading 状态。
- 考虑过的方案：
  未单独记录
- 决策：
  `send` 内部维护串行写入链（`writeChain`），每条消息排队等待前一条真正写入完成后才写入；`streamSSE` 回调在 `finally` 中 `await writeChain`，保证所有事件 flush 后才关闭连接。
- 为什么选这个：
  见「决策」
- 为什么不选其他：
  未单独记录。
- 后果：
  - `chat.ts`：`send` 重写为串行 promise 链；回调末尾 `await writeChain`
  - 消除了 SSE 事件乱序与尾部丢失的一类竞态（此前 `writeSSE` 并发 fire-and-forget 也可能乱序）
- 何时重新审视：
  未定义。
- 根因：
  Hono 的 `SSEStreamingApi.writeSSE` 是异步的，而 `chat.ts` 的 `send` 同步调用且不等待其完成；`streamSSE` 回调一结束，`finally` 中立即 `stream.close()`，**尚未 flush 的尾部事件被直接丢弃**（`agent_done`、`group_done` 是连续同步入队的最后几个事件，最容易丢失）。

---
## ADR-D24：Agent 多智能体系统 — 独立 Agent 替代全局配置

- 日期：2026-09-07
- 状态：已采纳
- 背景（遇到了什么问题）：
  原先 `model` 和 `system_prompt` 是全局配置，所有对话共享同一个模型和提示词。随着群聊功能需求出现，需要支持多个不同角色、不同模型的 Agent 同时存在。
- 考虑过的方案：
  未单独记录
- 决策：
  引入 Agent 概念——每个 Agent 独立拥有 name/model/system_prompt/avatar/role，存储于 `agents` 表。全局配置 `model` 和 `system_prompt` 字段移除。
- 为什么选这个：
  - 群聊需要多个不同人格的 Agent 同时参与，全局配置无法满足
  - 用户可能希望不同对话使用不同模型（如日常对话用便宜模型、代码生成用强模型）
  - Agent 级别的配置更灵活，对齐 chat.com 等主流产品的多 Agent 设计
- 为什么不选其他：
  未单独记录。
- 后果：
  - `AppConfig` 移除 `model` 和 `system_prompt` 字段
  - `pi-adapter.ts` 的 `buildSystemPrompt()` 从 `getAgent()` 读取提示词而非 `getConfig()`
  - 旧数据兼容：`migrateDefaultAgent()` 自动迁移
- 何时重新审视：
  未定义。
- 实现细节：
  - `agents` 表：`id`、`name`、`model`、`system_prompt`、`avatar`、`role`（`'default'` | `'neutral'`）、`created_at`
  - `config.ts` 新增 Agent CRUD：`listAgents()`、`getAgent(id)`、`createAgent()`、`updateAgent()`、`deleteAgent()`
  - `migrateDefaultAgent()`：首次启动时从旧 settings 表读取 `model`/`system_prompt`，创建默认 Agent（Momoi）和中立 Agent
  - 中立 Agent 固定 ID 为 `neutral-agent`，不可删除、不可改名/换头像，仅可修改 model 和 system_prompt
  - `conversations` 表新增 `agent_id` 列，`messages` 表新增 `agent_id` 列
  - 管理面板新增 `AgentManager` 标签页（增删改 Agent），`GatewaySettings` 标签页（全局 API 地址/密钥）

---
## ADR-D25：群聊串行编排 — 多 Agent 依次回复

- 日期：2026-09-07
- 状态：已采纳
- 背景（遇到了什么问题）：
  需要支持多个 Agent 在同一对话中交流，用户发一条消息，多个 Agent 各自回复。
- 考虑过的方案：
  未单独记录
- 决策：
  Agent 串行依次回复（非并行），前序 Agent 的回复以 `role: 'user'` + `[Agent名字]: 内容` 前缀注入后续 Agent 的上下文。
- 为什么选这个：
  - 串行编排简单可控，无需处理并发竞态
  - 以 user 角色注入前序回复（而非 assistant），防止模型把自己当作前一个 Agent 的延续（D22 已验证）
  - 随机打乱 Agent 顺序增加对话趣味性
  - 每条消息 tagging `agent_id` 支持历史回溯
- 为什么不选其他：
  未单独记录。
- 后果：
  - 新增 `routes/group.ts`、`ai/group-orchestrator.ts`、`hooks/useGroupChat.ts`
  - SSE 新增 `agent_start`、`agent_done`、`group_start`、`group_done` 事件
  - 前端 `MessageBubble` 显示 Agent 头像和名字（群聊模式）
- 何时重新审视：
  未定义。
- 实现细节：
  - `group-orchestrator.ts`：`orchestrateGroupChat()` 入口函数
  - `prepareGroupHistory()`：将历史中其他 Agent 的 assistant 消息重写为 `[名字]: 内容` 的 user 角色消息
  - 每个 Agent 独立调用 `runPiAgentLoop()`，SSE 事件带 `agent_id`/`agent_name`
  - `group_conversation_agents` 表存储群聊内的 Agent 关联
  - `conversations.type` 区分 `'direct'`（单 Agent）和 `'group'`（群聊）

---
## ADR-D26：无限演算模式 — 中立 Agent 自动追问

- 日期：2026-09-07
- 状态：已采纳
- 背景（遇到了什么问题）：
  Agent 回复完毕后对话即结束，缺乏持续互动。用户希望对话能自动延续——无论个体聊天还是群聊。
- 考虑过的方案：
  未单独记录
- 决策：
  引入"无限演算模式"——个体聊天或群聊中均可开启，中立 Agent 在每轮对话结束时自动生成追问，以用户口吻触发下一轮对话。
- 为什么选这个：
  - 创造"Agent 自主对话"的沉浸式体验
  - 中立 Agent 固定角色：不参与群聊回复，只负责生成追问
  - 追问以用户口吻（问题、反问、动作描述）生成，自然融入对话流
  - 可随时开关，避免无限消耗 token
- 为什么不选其他：
  未单独记录。
- 后果：
  - 新增 `ai/neutral-agent.ts`、`NEUTRAL_AGENT_NAME`/`NEUTRAL_AGENT_ID` 常量
  - 前端 `InputBar` 新增无限模式开关按钮
  - SSE 新增 `follow_up`、`infinite_mode_off` 事件
- 何时重新审视：
  未定义。
- 实现细节：
  - `neutral-agent.ts`：`generateNeutralFollowUp()` 调用中立 Agent 模型生成追问
  - 追问以 `follow_up` SSE 事件下发，内容为纯文本
  - 开关状态以 `infiniteState` Map 管理（内存中，按 conversationId 索引）
  - `POST /api/chat/infinite-mode` 端点切换开关
  - 关闭时发送 `infinite_mode_off` 事件

---
## ADR-D27：钉钉 Token 工具 — 移除，迁移至 MCP 服务

- 日期：2026-09-09
- 状态：已采纳
- 背景（遇到了什么问题）：
  钉钉 Token 管理原为内置工具，但此类外部服务集成的职责更适合作为 MCP 服务提供。
- 考虑过的方案：
  未单独记录
- 决策：
  移除 `dingtalk_token` 内置工具，后续通过 MCP 客户端连接外部钉钉 MCP 服务来获取 token。
- 为什么选这个：
  见「决策」
- 为什么不选其他：
  未单独记录。
- 后果：
  删除 `tools/dingtalk-token.ts`；`registry.ts` 移除引用；环境变量 `DINGTALK_APP_KEY`/`DINGTALK_APP_SECRET` 移除。
- 何时重新审视：
  未定义。
