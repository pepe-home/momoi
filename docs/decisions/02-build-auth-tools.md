# DECISIONS

> 分组：前端构建、认证与工具执行。

> 本文件是 `docs/DECISIONS.md` 的展开。字段：日期 / 状态 / 背景 / 考虑过的方案 / 决策 / 为什么选这个 / 为什么不选其他 / 后果 / 何时重新审视。

## ADR-D10：流式输出中的 Suggestions 缓冲区策略

- 日期：架构确立时
- 状态：已采纳
- 背景（遇到了什么问题）：
  流式输出 token 时，需要在 suggestions 代码块出现时停止转发，但不能丢失已发送的内容。
- 考虑过的方案：
  未单独记录
- 决策：
  维护一个长度为 `SUGGESTIONS_FENCE.length` 的安全缓冲区。
- 为什么选这个：
  - suggestions fence 可能跨越多个 token chunk 到达
  - 如果直接转发每个 token，fence 的前几个字符可能已经发送给客户端
  - 缓冲区确保 fence 完整出现前不会发送可能被 fence 截断的内容
  - 一旦检测到 fence，后续 token 不再发送（但仍累积到 fullText 供解析）
- 为什么不选其他：
  未单独记录。
- 后果：
  - 用户端最后几个字符会有轻微延迟（可忽略）
  - 代码中有详细注释说明此策略
- 何时重新审视：
  未定义。

---
## ADR-D11：Vite 8（Rolldown）与构建产物目录分离

- 日期：2026-08-31
- 状态：已采纳
- 背景（遇到了什么问题）：
  升级到 Vite 8 后，其默认打包器由 Rollup + esbuild 换成 Rolldown + Oxc，CSS 压缩改用 Lightning CSS。同时排查发现 `pnpm build` 产出的 `dist/client` 为空。
- 考虑过的方案：
  未单独记录
- 决策：
  1. 升级 `vite` → `^8.2.2`、`@vitejs/plugin-react` → `^6.1.1`（v6 改用 Oxc 做 React Refresh，不再依赖 Babel）。
  2. `build` 脚本顺序由 `build:client && build:server` 改为 `build:server && build:client`。
- 为什么选这个：
  - `build:server` 的 `tsup --clean --outDir dist` 会清空整个 `dist`，客户端先构建就会被一并铲掉；把服务端放到前面、客户端最后写入，即可在同一 `dist` 下共存，无需改动 `dist/index.js`、`dist/client` 等既有路径约定与文档。
  - 该缺陷早于本次升级存在于 `build` 脚本中，并非 Vite 8 引入。
  - 项目未使用 `rollupOptions` / `esbuild` / `manualChunks` / `import.meta` 等受破坏性变更影响的配置，故无需引入 `rolldownOptions` 改写；仅将 `vite.config.ts` 中的 `__dirname` 改为 `import.meta.dirname`，以消除面向 `configLoader: 'native'` 的弃用告警。
- 为什么不选其他：
  未单独记录。
- 后果：
  - 客户端构建耗时由约 11.9s 降至约 1.05s（含进程启动的完整命令由 11.9s 降至 2.1s）。
  - 生产模式静态托管（`/`、`*.css`、`*.js`）与开发模式 HMR、React Refresh 边界注入均已实测通过；`tsc --noEmit` 无错误。
  - 客户端 chunk 体积告警仍存在（mermaid/cytoscape 等），属既有问题，未在本次改动范围内。
- 何时重新审视：
  未定义。

---
## ADR-D12：PIN 认证取代纯用户名登录

- 日期：2026-08-31（文档同步时确认已在代码中实现）
- 状态：已采纳
- 背景（遇到了什么问题）：
  D3 的纯用户名方案无任何验证，任何人改一下 `X-User` 头即可冒充他人、读取其对话。随着功能增长（附件上传、消息回退、导出）这一风险被放大。
- 考虑过的方案：
  - ❌ 完整密码系统：与「轻量自托管」定位冲突
  - ❌ 保留纯用户名：无法防冒充，附件/回退等新能力使其风险不可接受
  - ⚠️ 已知残留：`auth.ts` 中仍导出一版允许 `X-User` 回退的 `userAuthMiddleware`，但当前无路由引用它（实际生效的是 `middleware/userAuth.ts` 的严格版）。属可清理的死代码，实现细节见 `specs/module-auth.md`。
- 决策：
  引入轻量级用户认证 —— 用户名 + 4 位数字 PIN，PBKDF2 哈希存储，登录换取 JWT（现为 14 天，见 D32）。
- 为什么选这个：
  - 在「零部署门槛」与「最低身份保护」之间取平衡：4 位 PIN 对个人/小团队自托管场景足够，又不引入邮箱/密码等重资产
  - PBKDF2（SHA-512、10000 次迭代、随机 16 字节盐）+ `timingSafeEqual`，成本极低但挡住字典与时序侧信道
  - JWT 14 天有效期（D32 从 30 天缩短），兼顾安全与「免反复登录」体验
  - 复用管理员的签名密钥（`ADMIN_KEY`），通过 `role` 字段区分，无需额外密钥管理
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - AGENTS.md 的 Non-Goals 已相应移除「多用户认证/登录系统」条目
  - `settings` 表新增 `pin:{username}` 键值行
  - 登录流程从 1 步变 2 步（用户名 → PIN），新增 `LoginScreen` 三步 UI 与 `ChangePinDialog`
- 何时重新审视：
  未定义。

---
## ADR-D13：文件附件按类型降级为多模态或内联文本

- 日期：2026-08-31
- 状态：已采纳
- 背景（遇到了什么问题）：
  需要让 AI 消费用户上传的图片、Excel、PDF、文本等文件。
- 考虑过的方案：
  - ❌ 全部走多模态：非 vision 模型直接报错
  - ❌ 附件存 DB BLOB：撑大单文件库，且无法用简单 URL 直链
  - ❌ 下载端点加认证：URL 需能塞进 `<img src>`，加认证会使图片显示不了。**实际实现与此描述相反**——下载端点最终处于用户 JWT 保护之下，前端全部走带 JWT 的 fetch + Blob，没有 `<img src>` 直链需求。UUID 能力链接模型的隐私边界随之消失（无 token 无法下载）
- 决策：
  附件先落盘 `data/workspaces/{convId}/__uploads__/`（UUID 重命名），再由 `files/parser.ts` 按类型转换 —— 图片转 base64 走 `image_url` 多模态通道，Excel/PDF/文本转纯文本内联进消息正文（`--- 附件: 名称 ---` 分隔），二进制仅存元信息摘要。整个能力由管理员开关 `support_attachments`，默认关闭。
- 为什么选这个：
  - 只有图片真正需要多模态；表格/PDF/文本转成文本即可被任意 OpenAI 兼容模型消费，最大化兼容性
  - 内联文本而非结构化字段，使不支持 vision 的模型也能处理大部分附件
  - UUID 命名 + `path.basename()` 防路径穿越与文件名冲突；下载端点因此可 `immutable` 永久缓存
  - 解析失败回填错误文本而非抛异常，保证对话不中断
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - `messages` 表新增 `attachments` 列（JSON 数组）
  - 新增 `data/workspaces/{convId}/__uploads__/` 目录与 `/api/workspace/{convId}/file/__uploads__/` 下载路由
  - 上传/下载端点均在用户 JWT 保护之下；URL 因此不能直接嵌入 `<img src>`，前端一律经带 JWT 的 fetch → Blob → ObjectURL（见 `specs/module-file-attachment.md`）
  - **曾存在阻断性缺陷**（上传/下载 fetch 未带 JWT 导致 401、失败无提示），已修复并实测验证，过程记录见 `specs/module-file-attachment.md` 的「已修复」章节
- 何时重新审视：
  未定义。

---
## ADR-D14：思考模式（Reasoning）作为每消息开关

- 日期：2026-08-31
- 状态：已废弃
- 背景（遇到了什么问题）：
  Qwen3、DeepSeek 等模型支持扩展推理，但推理会增加延迟与 token 成本，且并非所有场景都需要。
- 考虑过的方案：
  未单独记录
- 决策：
  在输入框提供思考模式开关，逐消息传递 `thinking_mode`；服务端在 API 层透传 DashScope 兼容参数 `enable_thinking`，关闭时额外置 `thinking_budget: 0`，并在系统提示词追加 `/no_think` 指令。
- 为什么选这个：
  - 双保险：既在 API 参数层关闭（`enable_thinking=false` + `thinking_budget=0`），又在 prompt 层提示（`/no_think` + 中文强化），兼容「支持该参数」与「仅靠 prompt 控制」两类模型
  - 默认开启（`thinking_mode !== false`，省略即为真），让支持推理的模型开箱即用
  - 思考内容单独以 `thinking` 事件流式下发，客户端折叠展示，不混入正文
- 为什么不选其他：
  未单独记录。
- 后果：
  - `messages` 表 `thinking` 列持久化推理过程
  - 关闭思考时 provider 不 yield `thinking` 事件
  - 该参数为 DashScope 约定，对严格 OpenAI 规范的端点可能被忽略（无副作用，模型自行决定）
- 何时重新审视：
  未定义。

---
## ADR-D15：手写静态托管替代 @hono/node-server/serve-static

- 日期：2026-09-03
- 状态：已采纳
- 背景（遇到了什么问题）：
  `pnpm dev`（concurrently 并行启动前后端）时后端静默挂死——零输出、端口不监听，而单独 `pnpm dev:server` 完全正常。隔离实验（平凡入口 + 逐模块二分）定位为：Windows 上当 stdout 是管道（concurrently 的标准接法）时，入口模块图引用 `@hono/node-server/serve-static` 会使 `tsx watch` 在执行任何代码前挂死。上游 [privatenumber/tsx#623](https://github.com/privatenumber/tsx/issues/623) 记录了同类现象（chalk、prom-client 等「可疑模块」触发），至今未修复。
- 考虑过的方案：
  - ❌ 升级 `@hono/node-server` 1.19.17 → 2.1.1：实测 2.1.1 的 serve-static 照样触发挂死
  - ❌ 改为动态 `import()`：tsx watch 启动时即解析整个模块图，动态导入同样挂死
  - ❌ 换 `node --watch --import tsx`：管道下能启动，但 Windows 重启存在 EADDRINUSE 竞态（旧进程端口未释放 → 新进程绑定失败 → 服务停摆，需再改一次文件才能恢复）
  - ❌ 换 nodemon + tsx（no watch）：可行，但为规避单个子模块引入整个新工具链，且偏离 D8 已选定的 tsx watch 路线
- 决策：
  新增 `src/server/static.ts` 手写极简静态中间件（`/assets/*` 文件 + SPA fallback + 路径穿越守卫），依赖图彻底移除 `@hono/node-server/serve-static`。
- 为什么选这个：
  见「决策」
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - dev 行为不变：`dist/client` 不存在时中间件完全不注册
  - 生产行为对齐原 serveStatic 语义（含未命中路径回落 `index.html`——未知 `/api/*` 路径也会返回 SPA，与原 `app.get('*', serveStatic({ path: 'index.html' }))` 行为一致）
  - 附带修复：vite 代理端口改为跟随 `.env` 的 `PORT`（原先写死 3001，`.env` 配置其他端口时前端请求全部 502）
- 何时重新审视：
  未定义。

---
## ADR-D16：bash 工具——受限沙盒执行

- 日期：2026-09-03
- 状态：已采纳
- 背景（遇到了什么问题）：
  宜搭等技能需要执行 CLI 命令（如 openyida），纯文件操作工具不足以支持。
- 考虑过的方案：
  未单独记录
- 决策：
  新增 `bash` 工具，在沙盒工作区 cwd 下执行 shell 命令，带超时、输出截断、破坏性命令黑名单。
- 为什么选这个：
  - cwd 锁定在沙盒内，防止访问宿主文件系统
  - 黑名单（rm -rf /、format c:、shutdown 等）+ 超时 + 输出截断三重防护
  - Windows 用 cmd.exe，其余用 /bin/sh，自动切 UTF-8 代码页
- 为什么不选其他：
  未单独记录。
- 后果：
  新增 `src/server/tools/bash-tool.ts`；`registry.ts` 新增 bashTool 引用
- 何时重新审视：
  未定义。

---
## ADR-D17：Pi 式并行批执行——工具调用并发执行（已被 D21 取代）

> ⚠️ **本决策已被 [D21](03-agent-group.md#adr-d21) 取代。** Pi 的 `runAgentLoop()` 原生支持 `toolExecution: 'parallel'`，无需自研并发执行逻辑。保留原文以记录自己实现时的权衡脉络。

- 日期：2026-09-04
- 状态：已废弃
- 背景（遇到了什么问题）：
  传统 AI Agent 每轮工具调用串行执行，模型需要 N 轮才能完成 N 个工具，延迟高。
- 考虑过的方案：
  未单独记录
- 决策：
  采用 Pi 式设计——同一轮内所有工具通过 Promise.all 并发执行，但结果按模型发起顺序回填，上下文不乱序。
- 为什么选这个：
  - 并发执行：无依赖的工具并行跑，减少总轮次
  - 顺序回填：`tool_call_id` 保证上下文不乱序，即使并行执行也按顺序回填
  - 批量终止：`ToolResult.terminate` 信号——本批所有工具都要求终止时提前收口
- 为什么不选其他：
  未单独记录。
- 后果：
  新增 `ToolResult.terminate` 字段；`loop.ts` 中 `Promise.all` + 顺序回填 + 批量终止判断
- 何时重新审视：
  未定义。

---
## ADR-D18：write_file 防循环从硬拒绝改为软提醒（已被 D21 取代）

> ⚠️ **本决策已被 [D21](03-agent-group.md#adr-d21) 取代。** write_file 节制现在通过系统提示词中的硬性规则约束，不再需要在代码中维护写文件计数器。

- 日期：2026-09-04
- 状态：已废弃
- 背景（遇到了什么问题）：
  原设计（D5/T05）write_file 第 2 次硬拒绝、第 3 次强制退出，但真实场景中用户确实需要写多个文件。
- 考虑过的方案：
  未单独记录
- 决策：
  改为软提醒——第 2 次调用返回温和提示（"已经是第 2 次调用，写完请回复用户"），但正常执行，不强制拒绝。
- 为什么选这个：
  硬拒绝阻塞了合理的多文件写入场景（如生成报告含多个图表）；软提醒既防止无限循环，又允许合法多文件写入。
- 为什么不选其他：
  未单独记录。
- 后果：
  `loop.ts` 中 `writeFileCount` 从硬拒绝改为提示 + 正常执行
- 何时重新审视：
  未定义。

---
## ADR-D19：嵌套技能递归扫描

- 日期：2026-09-03
- 状态：已采纳
- 背景（遇到了什么问题）：
  聚合技能包（如 yida-skills）包含嵌套子技能（yida-login、yida-app 等），需要递归发现。
- 考虑过的方案：
  未单独记录
- 决策：
  递归扫描整个 `skills/` 目录树，任何含 `SKILL.md` 的目录都注册为技能。
- 为什么选这个：
  支持技能包嵌套结构，无需用户手动注册每个子技能；父技能和子技能各自独立注册。
- 为什么不选其他：
  未单独记录。
- 后果：
  `loader.ts` 从扁平扫描改为递归 `walk()`；新增 `list_skill_files` 工具让 AI 探索技能目录
- 何时重新审视：
  未定义。

---
## ADR-D20：漂移检测——连续重复工具批次终止（已被 D21 取代）

> ⚠️ **本决策已被 [D21](03-agent-group.md#adr-d21) 取代。** 漂移检测现在通过系统提示词中的「防漂移·硬性规则」约束，不再需要代码中维护 `lastToolBatchSig` 变量。

- 日期：2026-09-04
- 状态：已废弃
- 背景（遇到了什么问题）：
  模型可能陷入死循环，反复调用同一个工具（如反复 load_skill 同一个技能）。
- 考虑过的方案：
  未单独记录
- 决策：
  在 loop.ts 中检测连续重复的工具批次签名，发现后强制终止并注入 BLOCKED 消息。
- 为什么选这个：
  系统提示词约束不够强，需要硬性检测；签名基于 (name + arguments) 的联合字符串，避免误判参数不同的合法重复调用。
- 为什么不选其他：
  未单独记录。
- 后果：
  新增 `lastToolBatchSig` 变量；`batchSig === lastToolBatchSig` 时 break 收口
- 何时重新审视：
  未定义。
