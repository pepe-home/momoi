# DECISIONS

> 分组：沙箱、3D 与世界模拟。

> 本文件是 `docs/DECISIONS.md` 的展开。字段：日期 / 状态 / 背景 / 考虑过的方案 / 决策 / 为什么选这个 / 为什么不选其他 / 后果 / 何时重新审视。

## ADR-D57：AppBlock 沙箱——模型 HTML 按不可信内容处理（sandbox 最小集 + CSP + source 校验）

- 日期：2026-10-09
- 状态：已采纳
- 背景（遇到了什么问题）：
  M4 让模型交付自包含 HTML/CSS/JS 小应用（AppBlock 逃生舱）。模型生成的代码从安全视角看是**不可信内容**——可能因幻觉、提示注入或用户诱导而包含数据外传、凭据索取、越权访问。需要「即便内容恶意也不出事」的边界。
- 考虑过的方案：
  - ❌ `allow-same-origin`（或省略 sandbox）：同源可达父文档 / cookie——等同于放弃边界
  - ❌ 网络白名单代理：引入服务端中转与额外攻击面；内联数据已覆盖逃生舱的绝大多数场景
  - ❌ `<webview>` / 自绘渲染器：平台兼容与工程量都不划算
  - ⚠️ srcDoc 重建（主题切换）重置应用状态——v1 接受；未来若需保留，可为应用提供 postMessage 主题通道（v2 议题）
- 决策：
  1. `ui_app` 工具：html（必填）/ css / js / height（64-960，默认 320）；三者合计 ≤64000 字符（工具级拒绝 + 精简指引）
  2. **iframe 隔离**：`sandbox="allow-scripts"`（仅此一项）——无 `allow-same-origin` 即不透明源（无 cookie / localStorage / DOM 访问）；无 allow-forms / allow-popups / allow-top-navigation
  3. **CSP**（srcDoc 内 meta）：`default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: https:; font-src data:`——**无网络**（fetch/XHR/WebSocket 落 default 全断）、无外部脚本/样式；图片限 data: 与 https: 直链（与 markdown 图片现状同级）
  4. **postMessage 校验**：不透明源 origin 恒为 `'null'` 无法鉴别，改以 `event.source === iframe.contentWindow` 身份校验；仅接受 resize 消息；height clamp [64,960]；v1 无 parent→app 通道
  5. 主题变量（含 `--chart-1..8`）注入沙箱；主题切换重建 srcDoc（状态重置——v1 接受）
  6. 自动高度：沙箱助手定义 `momoiResize()` + 加载/尺寸变化自动上报；`escapeClosers` 防 `</script>`/`</style>` 序列提前闭合注入块
- 为什么选这个：
  - 三层边界各司其职：sandbox 防「越权」（跨源 / 存储 / 导航）；CSP 防「外传」（网络）；source 校验防「伪造」（其他窗口冒充 resize 消息）
  - **无网络是关键取舍**：模型需要数据时内联（工具描述明示），换来数据外传与信标追踪的结构性不可能——即便脚本被诱导索取凭据，也没有网络可送达
  - 与整体路线一致：模型输出永不进入可信执行路径（对照 ChatGPT DIL 的 sandbox + lockdown，用平台原生最小能力集达成同等级隔离）
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - `apps/server/src/tools/ui-cards/catalog.ts`：app spec + 64K 合计校验；golden 重生成（含目录行）
  - `apps/web/src/components/cards/app/AppBlockCard.tsx`（新）+ registry 注册；独立懒加载 chunk
  - 测试：ui_app 五用例（合法 / 合计超限 / 单字段超长 / 缺 html / height 越界），server 251 全绿
  - 文档：module-intelligent-ui.md 增〈AppBlock 沙箱〉节与验收项
- 何时重新审视：
  未定义。

---
## ADR-D58：3D 角色卡——VRM + 三级降级、零资产默认示例、沿用无 manualChunks

- 日期：2026-10-09
- 状态：已采纳
- 背景（遇到了什么问题）：
  M5 收官——让模型在聊天里展示 3D 虚拟角色（VRM 模型 + 表情 + 动作动画）。Momoi 是角色扮演平台，3D 形象与角色扮演场景天然契合。
- 考虑过的方案：
  - ❌ Live2D：Cubism SDK 授权约束更强、工具链更封闭，且非 3D
  - ❌ 裸 glTF + 手写骨骼动画：放弃 VRM 人形/表情标准，工程量爆炸
  - ❌ 强制用户先放资产才可用：开箱不可验证；默认示例模型解决
  - ⚠️ 示例模型托管于 pixiv.github.io——离线环境走 load-failed 降级（放本地资产即可消除外网依赖）
  - ⚠️ 主题切换不重建 3D（透明背景自然适配明暗）——与 AppBlock 的 srcDoc 重建策略不同：场景重载代价过高，透明度已足够
- 决策：
  1. 技术栈：three@0.186 + @pixiv/three-vrm@3.5（含 three-vrm-animation）+ @types/three；全部经 `CharacterCard` 懒加载组件模块静态引入
  2. **不做 manualChunks**（沿用 D54 的 Rolldown 依赖闭包教训）——默认拆分下三件套（约 195KB gzip）留在 CharacterCard 块内，无 3D 卡的会话永不加载
  3. 资产约定：`apps/web/public/vrm/` 目录（文件名引用，随构建拷贝、不入 git）；`model`/`animation` 支持 https 直链；**省略 model 时加载 three-vrm 官方示例模型**——零资产开箱可验收
  4. 动画优先级：`.vrma` → AnimationMixer 循环；失败/缺省 → 程序化 idle（正弦呼吸 + 微摆）
  5. 降级三级：WebGL 探测（内联提示）/ 模型加载失败（局部错误视图 + 原因）/ 动画失败（warn + 回落 idle）
  6. 性能与生命周期：DPR ≤2、离屏暂停 RAF、包围盒自动取景、卸载 deepDispose、路径禁 `..`
  7. v1 无轨道控制（避免与页面滚动 / 触摸手势冲突）
- 为什么选这个：
  - VRM 是动漫系虚拟角色的事实标准（人形骨骼 + 表情预设 + MToon 材质），three-vrm 是成熟的开源加载链路——表情/动作开箱即得；裸 glTF 则要自建全部人形约定
  - 零资产默认示例模型让 3D 链路在没有用户资产的实例上也可验收（手工验收即依赖它）
  - 三级降级把最坏情况限制成一张提示卡而非崩溃——与全项目容错基线一致
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - `apps/server/src/tools/ui-cards/catalog.ts`：character spec（required 为空——全可选）+ `..` 路径校验；golden 重生成
  - `apps/web/src/components/cards/character/CharacterCard.tsx`（新）+ registry；`apps/web/public/vrm/README.md`（新）；i18n 三语 2 键
  - 依赖（web）：three / @pixiv/three-vrm / @pixiv/three-vrm-animation / @types/three
  - 测试：ui_character 五用例（合法 / 空参默认 / `..` 路径 / 权重越界 / 缺 name），server 257 全绿
- 何时重新审视：
  未定义。

---
## ADR-D59：3D 角色实时表演——语义手势库 + 姿态逃生舱、标准化骨骼一次编写全模型通用

- 日期：2026-10-09
- 状态：已采纳
- 背景（遇到了什么问题）：
  用户诉求——VRM 模型可预先提供，但**动作与台词应由 AI 实时演算**（不必为每个动作预先制作 `.vrma`）。台词自 D58 起已实时（`caption` 为每轮现写的 prop）；动作此前只能选现成 `.vrma` 文件。
- 考虑过的方案：
  - ❌ 仅原始姿态 DSL：盲写必然大面积不自然（用户选项中被否）
  - ❌ 仅手势库：长尾表演（特定剧情姿势）无出路（用户选择双轨）
  - ⚠️ 手势幅度/轴向按规范推导、**未经视觉校准**——常量集中可调，验收时按实物微调
  - ⚠️ 无 TTS 口型联动（用户本期选择不做）：caption 仅文字显示
- 决策：
  1. `ui_character` 增 `acts`（≤8 个）——两种 act：`gesture`（从 **16 种语义手势库**选，配 at 起始秒 / times 重复）与 `pose`（**姿态逃生舱**：≤10 根骨骼欧拉角 ±135°、hold 保持秒数、`__root` 整体位移米）
  2. 手势在 **VRM 标准化人形骨骼**上程序化实现——一次编写、全模型通用；词汇表在 `shared/constants.ts` 单源（`CHARACTER_GESTURES` / `CHARACTER_POSE_BONES`），服务端 schema 枚举与前端 `Record<CharacterGesture, GestureDef>` 编译期穷尽互证
  3. 引擎语义：姿态 = 静止姿态 ∘ 欧拉增量，逐帧指数平滑趋近（进出场/段间切换自然软化）；同骨骼多段重叠后者覆盖；段外自动回归静止
  4. 优先级：`animation`（.vrma）> acts > 程序化 idle；**animation 加载失败回落 acts**（此前回落 idle）
  5. **面部朝向修正**：改用官方 `VRMUtils.rotateVRM0`（VRM0 转 +Z；VRM1 规范模型天生面向 +Z 为 no-op）——替换 D58 初版的手动 180° 旋转（该写法会让合规 VRM1 模型背对相机）
  6. 轴向符号集中于 `gestures.ts` 的 L/R 常量——个别非规范模型可一处翻转
- 为什么选这个：
  - 模型没有视觉反馈，直接写骨骼/四元数是**全盲作画**（汇率算错能重算，姿势算错就是章鱼）；语义手势把"好看"的表演由前端一次性做对，模型只做语义编排
  - 结构上与整体设计**递归对称**：手势库 = 注册表（固定词汇保质量），pose / `.vrma` = 逃生舱（长尾定制）——用户明确采纳此双轨
  - 标准化骨骼是 VRM 规范的硬保证（合规模型骨骼名/坐标一致），"一次编写全模型通用"由此成立
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - `packages/shared/src/constants.ts`：CHARACTER_GESTURES（16 种）+ CHARACTER_POSE_BONES（20 根 + `__root`）
  - `apps/server/src/tools/ui-cards/catalog.ts`：acts schema + 编排校验；golden 重生成
  - `apps/web/src/components/cards/character/gestures.ts`（新：手势库 + 时间轴引擎）；CharacterCard 表演层 + rotateVRM0 修正
  - 测试：ui_character +6 用例（手势编排 / 姿态 / 非法手势名 / 缺件分层 / times 误用 / 未知骨骼），server 263 全绿
- 何时重新审视：
  未定义。
- 实装后修正（2026-10-09，同批）：
  - **标注行仿写**：M2 的历史注入格式 `[已渲染卡片：…]` 被模型在回复中复读（往历史注入格式=教会了句式；与 suggestions 围栏被自发输出同源）——模型写标注 ≠ 调工具，表现为"卡片概率性不渲染 + 文本污染"。修复双保险：`chat/ui-cards` 片段明令禁止自写该格式（golden 重生成）+ `MessageContent` 渲染前剥除标注行（助手消息，含流式未闭合残行与全角变体；对已落库消息同样生效）
  - **3D 卡加固**：清理补 `forceContextLoss()`（确定性释放 WebGL 上下文，防多卡累积触发浏览器上限后旧卡变空白）；模型/动画加载加 20s 超时（网络挂起给出可行动的错误而非永久 spinner，错误含 `chat.card3dTimeout` 指引）

---
## ADR-D60：世界模拟角色状态——定义/值双 JSON 列、update_state 工具与轮末中立结算双轨、第 8 卡型 'state'

- 日期：2026-10-09
- 状态：已采纳
- 背景（遇到了什么问题）：
  世界模拟此前只有法则一个可变维度，无法承载「发生在世界中的事件」留下的持续性痕迹。用户需求：世界中的每个 Agent 携带贯穿会话的状态（生命值、精神健康值、体温…），**默认没有任何状态**；状态独立于法则；创建世界与编辑世界时可定义/修改；会话推进中随事件变化。
- 考虑过的方案：
  - ❌ 仅工具（轮末无兜底、环境性变化无人认领）/ ❌ 仅轮末（事件发生时无即时反馈）/ ❌ `ui_state` 模型工具（模型负担 + 与引擎合成重复）——用户选项中被否
  - ⚠️ 无限模式每轮多一次中立 LLM 调用（结算）——仅状态非空的世界承担；失败开放
  - ⚠️ 属性改名 = 删 + 建、值重置（无稳定 attr id）——spec 显式写明，接受
  - ⚠️ 旧客户端遇未知 `'state'` 组件走既有 cardUnsupported 错误态（不崩）
- 决策：
  1. **存储**：worlds 增 `states`（定义 JSON `[{name, default, description}]`）与 `state_values`（`{agentId: {属性名: 值}}`）两个可空 JSON 列；双方言幂等迁移（sqlite ALTER 无 DEFAULT，NULL 由 lib 统一容错，跟随 stats 先例）。默认值仅用于初始化；读取时以「对账视图」呈现（按成员过滤 + 缺属性补默认）；编辑定义 = 全量替换 + 就地持久对账；成员增删懒对账（存储保留、读取过滤——重新加回即恢复）
  2. **变更双轨（用户拍板「两者都要」）**：角色 Agent 经 `update_state` 工具即时修改（自己/他人，绝对新值）；轮末中立 Agent 以「世界裁决者」身份复核补结算（可修正夸张改动）。两侧共用 `lib/world-state.ts` 的 `applyChanges`（no-op 静默、落库、构建变更卡）
  3. **呈现**：CardComponent 首增第 8 种 `'state'`（专用渲染：成员/属性/旧值→新值/原因；方向箭头仅数值可解析时展示且**保持中性**——属性语义因名字而异，升绿降红会误读）；〈引擎合成卡〉成为卡片体系第二个来源（不经 catalog / 无 ui_* 工具 / 无 card-action）；update_state 工具与轮末结算共用同一卡片形态
  4. **提示词**：新片段 `chat/world-state`（scene 层，states 非空时注入：定义 + 全员当前值 + 行为规则）+ 新配方 `neutral.world-state.*`（世界裁决者；刻意**不接额外指示**以保结构化输出）；编排器每 Agent 重取运行态快照 + ToolContext 注入状态句柄（同轮新鲜度）
  5. **可见性**：全员可见（每个 Agent 提示词注入全体成员当前值）
  6. **行为边界**：默认无状态 = 零行为变化（片段/工具/结算/卡片全部不出现；既有黄金快照逐字不变）；IM 渠道无关（无世界入口）；值统一为显示字符串（TypeBox 层不支持联合类型；≤60 字符、单行、禁「|」护结算行解析）
- 为什么选这个：
  - 「即时性 vs 一致性」的分工：角色工具负责事件发生时的即时性；轮末裁决负责「世界事实」的兜底与合理性（旁观者能看到全局，局中角色各自看不到）——双轨互为补充而非重复
  - 卡片是状态系统的 **UI 契约而非模型可选项**：引擎合成保证「有变化必有卡」，不依赖模型自觉制卡（模型工具覆盖不了轮末结算的展示）
  - 两个 JSON 列而非关系表：读取处处整取整写、单写者（工具与结算串行）、生命周期与会话同行——与 `conversations.stats` 同款立场
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - server：db ×5（ddl / sqlite / pg / schema ×2）、`lib/world-state.ts`（新）、routes/worlds + routes/chat、`tools/world-state-tool.ts`（新）+ tools/types、ai/pi-adapter + group-orchestrator + neutral-agent、prompts（fragments/chat + fragments/neutral + registry + index + preview）
  - shared：`WorldStateDef` / `WorldStateValues` / `WorldStateRuntime` / `WorldStateRow` / `WorldStatePromptView`、WorldInfo 扩展、CardComponent + `'state'`、错误码 ×2（WORLD_STATES_INVALID / WORLD_STATE_VALUE_INVALID，基线 154→156）
  - web：cards/state/StateCard（新）+ registry、sidebar/WorldStatesFields（新）+ LawsEditor 重构（双分页 + 当前值手动修正）+ NewWorkflowDialog、hooks（useChat / useGroupChat 的草稿链路与 realtime:world_state 刷新）、api、i18n 三语
  - 测试：`world-state.test.ts`（12 用例）、preview +2、golden +3（world-with-states / neutral.world-state.*）、`scripts/test-world-state-e2e.ts`（19 断言）
  - 详见 `docs/specs/module-world.md`
- 何时重新审视：
  未定义。

---
## ADR-D61：本地 SQLite driver 从 sql.js 换为 node:sqlite（根治满载丢数据）

- 日期：2026-10-14
- 状态：已采纳
- 背景（遇到了什么问题）：
  生产实战暴露数据丢失——服务器满载时进程被挤死（OOM / SIGKILL），最近 ≤30s 的已提交数据随进程蒸发。根因是 sql.js 的架构：整库常驻 WASM 内存，靠「30s 定时 `export()` 全量序列化 + 退出时 `writeFileSync` flush」落盘。这有三个结构性缺陷：① 已提交数据在两次 persist 之间只活在内存，`SIGKILL` 不可捕获 → 丢失窗口是天花板，调小定时器只能让它响得慢；② `Buffer.from(sqlDb.export())` 每次 persist 额外吃 ~2x 库大小内存，满载时这个 tick 自己就可能触发 OOM（自我实现的预言）；③ D39 曾用「加 PG 远程模式」绕过，但那是**规避**而非根治，且把本地部署用户留在危险默认上。
- 考虑过的方案：
  未单独记录
- 决策：
  本地 SQLite 的 driver 由 `sql.js` 换为 `node:sqlite`（Node ≥ 22.5 内置），复用已发布到 npm 的 `@homurajs/db`（`createSqliteDb`），drizzle-orm 连带升到 `1.0.0-rc.4`（`node-sqlite` 适配器仅自此版本存在）。**保留 momoi 现有 server 骨架**（全局单例 `db`、手写路由、自定义 PIN+JWT auth），只换最底层 driver 与持久化机制。
- 为什么选这个：
  - node:sqlite 缺省 `journal_mode=delete` + `synchronous=FULL`——**每笔 commit 由 SQLite 自己 fsync 落盘**，持久性不依赖优雅退出。进程被强杀（断电/OOM/kill -9）时已提交数据全部保全，下次打开自动回滚未提交事务。三条丢失窗口一次性根治。
  - 数据留磁盘、进程内仅 page cache，不再常驻整库 + export 双份拷贝 → **顺带降低满载 OOM 发生率**（CI 已显示服务器内存紧张，构建前检查 MemAvailable<4GiB）。
  - sql.js `export()` 产出的就是标准 SQLite 文件格式，node:sqlite 能**原地打开现存 `data/momoi.db`**，无需数据转换脚本。
  - 复用 `@homurajs/db` 而非裸 `new DatabaseSync`：与 homura 生态对齐、drizzle 版本天然锁定去重为单一实例；`createSqliteDb` 一行拿 drizzle 实例，`.run/.get/.all` 方法面与旧 sql-js 适配器逐字兼容。
- 为什么不选其他：
  未单独记录。
- 后果：
  - server：`db/sqlite.ts` 重写（换 driver + 删 persist/setInterval/SIGTERM flush 整套落盘层）、`db/pg.ts`（`drizzle()` 调用形式适配 rc.4）、`db/ddl.ts`（注释）、`schema.sqlite.ts` + `schema.pg.ts`（3 张复合主键表回调 对象→数组 消 deprecation，两文件共 6 处）、`tsup.config.ts`（external 去 `sql.js`）、`package.json`（去 `sql.js`/`@types/sql.js`，加 `@homurajs/db@26.10.14`，`drizzle-orm`/`drizzle-kit` 锁 `1.0.0-rc.4`）；4 处路由注释修正过时归因（conversations/admin/worlds + prompts/tools）
  - `db/index.ts` **无需改动**（`initSqlite` 返回 `{ db, schema }` 契约不变；新增可选 `dbPath` 参数仅供测试注入）
  - 测试：新增 `test/db-durability.test.ts`（5 用例）+ `test/fixtures/kill9-child.mjs`——**kill-9 持久性门禁**（spawn 子进程写盘后 SIGKILL，重开断言数据仍在，直接复刻生产事故）+ FK OFF 语义对齐 + 迁移幂等 + drizzle CRUD 冒烟 + 现存库连续性。补上 momoi db 层此前**零测试覆盖**的洞。
  - 文档：本决策 + D2/D39 交叉引用标注；`module-database.md`（引擎/持久化/外键/迁移/依赖全面更新）、`ARCHITECTURE.md`、`PRD.md`、`module-config.md`、`module-prompt-engine.md`、`AGENTS.md`、`README.md`、`.env.example`
  - 部署：`node:sqlite` 要求 Node ≥ 22.5（生产 v26 已满足）；无原生模块编译、无 WASM 资产
  - 详见 `docs/specs/module-database.md`
- 何时重新审视：
  未定义。
- 关键约束与权衡：
  - **外键语义突变**（头号行为风险）：node:sqlite 缺省**强制**外键（`foreign_keys=ON`，与标准 SQLite C 库默认 OFF 相反），而 momoi 契约文档 + 15+ 路由依赖旧 sql.js「FK 不强制 + 路由层手动级联」语义。→ `initSqlite` 显式 `PRAGMA foreign_keys = OFF` **逐字还原**既有行为，本轮**不动任何路由删除逻辑**。拥抱真外键级联（需审 15+ 路由 + 清现存库可能的悬空外键脏行）留作未来单独一轮。
  - **不复用 `@homurajs/db` 的 `runMigrations`**：它要求 drizzle-kit rc.4 目录格式（`<ts>_name/migration.sql` + `--> statement-breakpoint`，且禁止旧 `meta/_journal.json`），momoi 无迁移产物、纯手写 DDL。→ 保留 momoi 的 `MIGRATION_SQL` + try/catch ALTER，改用 `db.$client.exec(...)` 执行（node:sqlite 的 `exec` 支持一次跑多语句串、`IF NOT EXISTS` 幂等）。
  - **drizzle 升级是全局的**：连带波及 pg 路线——rc.4 的 node-postgres `drizzle()` 不再接受 `(client, config)` 位置参数，`db/pg.ts` 的 `drizzlePg(pool,{schema})` 已改为 `drizzlePg({ client: pool })`（`schema` 键被 rc.4 Omit，momoi 不用 `db.query.*` 关系 API 故直接去掉）。
  - **事务能力变化**：node:sqlite 的 `db.transaction()` 可用但**仅同步回调**（sync 驱动禁 async）。momoi 现 0 处使用事务（群聊合并 / 建世界两处是 async 顺序写），迁移不破坏任何事务代码；这两处已知非原子流程可后续单独改造，不在本轮。
  - ❌ 备选「留在 sql.js，仅缩小定时器 + 原子 rename 落盘」：治标不治本，丢失窗口消不掉、export 内存开销仍在，被否。
  - ❌ 备选「完整迁移到 @homurajs/app-kit 渐进式装配」：等于重写整个 server 骨架，高风险，且对「满载丢数据」无额外帮助，超出本轮边界，被否。

---
## ADR-D62：Tailwind CSS v4 评估——因钉钉 WebView 硬约束暂不升级

- 日期：2026-10-14
- 状态：备选
- 背景（遇到了什么问题）：
  TW v4（v3 → v4）带来 CSS-first 配置、原生 cascade layers、更快的构建等收益，计划升级 web 端。升级前做了可行性实测，结论是**与 momoi 现有的浏览器兼容策略硬冲突**，本轮不升。
- 考虑过的方案：
  未单独记录
- 决策：
  见补充说明
- 为什么选这个：
  见「决策」
- 为什么不选其他：
  未单独记录。
- 后果：
  本轮 **web 端零改动**，`tailwind.config.js` / `postcss.config.js` / `globals.css` 维持 v3 形态。本决策仅记录评估结论与证据链，避免将来重复实测。
- 何时重新审视：
  未定义。
- 结论：
  保持 Tailwind v3（`^3.4.19`），不升级 v4。v3 仍在维护，前端运行稳定，零风险。
- 决定性证据（本机实测，非记忆）：
  TW v4.3.3 编译产物（`@import "tailwindcss"` 最小样本）**第一行即 `@layer theme, base, components, utilities;`**，且含 `color-mix()`（透明度修饰符 `bg-primary/50` 的实现方式）、`:is()`。用 **lightningcss（TW v4 的底层引擎）以 `targets: chrome>=79` 降级**后：

  | 产物特性 | Chrome 最低支持 | lightningcss 能否降级 | chrome79 后果 |
  |---|---|---|---|
  | `@layer`（cascade layers） | 99+ | ❌ **引擎降级清单里根本没有 cascade-layers 项** | 整块被忽略 → **所有工具类层叠优先级塌陷，样式全乱** |
  | `color-mix()`（走 `var()` 的透明度） | 111+ | ❌ 编译期无法对运行时 `var()` 静态求值 | 透明度类失效 |
  | `:is()` | 88+ | ✅ 可补 `-webkit-any()` polyfill | 非主要矛盾 |

  对照组已验证降级引擎确实生效（成功展开 CSS 嵌套、`lab()`→`#bf5700`、`:is()`→`-webkit-any`），故上表可信。`@layer` 是 v4 的**架构地基**（utilities 覆盖 base 全靠它），无法用配置绕过；`cssTarget` / autoprefixer / `@tailwindcss/postcss` 全建在 lightningcss 之上，都拿不到 unlayer 能力。
- 冲突根源：
  momoi web 端为**钉钉 Android 内置浏览器（内核 < Chrome 104）深度优化**，`vite.config.ts` 锁 `cssTarget: 'chrome79'`。这不是随手设的，是成体系的硬约束——移动端判定走 JS 绕开媒体查询（`App.tsx`）、图表色板解析成具体值而非 `var()`（`palette.ts`）、SSE 只用 data-only 格式（见 D38）、`dvh`/`@property` 均有 `@supports` 兜底（`globals.css`）。TW v4 的 `@layer` 基线（Chrome 99+）与之无解冲突。
- 权衡：
  - ❌ 升 v4 + 放弃钉钉老 WebView：等于牺牲一个真实 IM 集成入口的 UI 可用性，产品取舍不划算
  - ❌ 升 v4 + 手写 PostCSS 强拆 `@layer` + 静态化颜色：lightningcss 不提供，需自造降级插件，成熟度与维护成本未知，违背「用官方机制」原则
  - ✅ 保持 v3：零风险；待钉钉内置浏览器内核升级（或 momoi 放弃该入口）后再评估

  **触发重评的条件**（满足其一即可重启升级评估）：① 钉钉 Android 内置浏览器内核升至 Chrome 111+；② momoi 明确放弃钉钉 WebView 作为 UI 宿主（仅保留 IM 渠道）；③ TW 官方或 lightningcss 提供 cascade-layers 降级能力。
- 待补证据：
  TW v4 官方浏览器基线的确切数字（Safari/Chrome/Firefox）与 `@config`/`@tailwindcss/upgrade` 工具的官方定义，本次因无联网未核实——上述结论基于本地 lightningcss 源码与编译产物实测，机制层面已锁定，官方数字仅作文档补充，不影响「chrome79 硬冲突」这一判定。参考 `https://tailwindcss.com/docs/upgrade-guide`。

---
## ADR-D63：封禁即时生效（修复 JWT 吊销漏洞）+ homura app-kit/auth 换装评估存档

- 日期：2026-10-14
- 状态：已采纳
- 背景（遇到了什么问题）：
  调研「换装 homura app-kit/auth」时顺带发现一个独立的真实安全漏洞。`verifyUserToken` 只验签 + 查 `role==='user'`，**不查 `users.banned`**；`userAuthMiddleware` 与 `adminAuthMiddleware` 同样不查。后果：管理员封禁用户后，该用户手上已签发的 JWT **仍能访问全部受保护 API 最长 14 天**；唯一止损手段是轮换 `JWT_SECRET`（误伤所有用户）。此漏洞 `module-auth.md` 旧版曾明文记载（「封禁账号的 token 验证通过但 `/verify` 返回 403」）。
- 考虑过的方案：
  - ❌ 引入服务端会话表 / 改用 opaque session id：能精确吊销，但与 D32「零状态、拒绝会话存储」正面冲突，改动面波及全库与前端。
  - ❌ 轮换 `JWT_SECRET` 踢单人：做不到——会误伤所有用户。
  - ✅ 逐请求查库：最小改动（1 helper + 2 中间件各 4 行），零前端影响，即时生效。
- 决策：
  新增 `isUserBanned(username)` helper，在 `userAuthMiddleware` 与 `adminAuthMiddleware` 验签成功后、注入身份前**逐请求查库**拦截封禁用户。**不引入服务端会话表**（守住 D32 零状态设计）、**不改前端契约、不改错误码注册表、不改 i18n、不动 PIN/JWT/OIDC 任何现有机制**。
- 为什么选这个：
  - **返回码用 401 而非 403（关键取舍）**：语义上「账户被封禁」更贴切的是 403 `USER_DISABLED`，但实测前端契约（`apps/web/src/lib/api.ts` 的 `handleAuthOn401`）**只有 401 触发会话驱逐**（清会话 + `auth:expired` 事件 → 回登录页），403 不触发。若中间件返 403，用户会卡在「看似登录、但每个请求都失败」的糟糕状态。故中间件返 **401 `AUTH_INVALID_TOKEN`** → 前端驱逐回登录页 → 用户再试登录时 `/verify` 返 **403 `USER_DISABLED`**（`errors.ts` 已注册、i18n 三语已有「账户已被禁用」文案）告知原因。完美复用现有机制。
  - **不加缓存**：`users.username` 是 TEXT 主键 → 走主键索引，node:sqlite 本地同步查询开销可忽略。加 TTL 缓存会以缓存窗口削弱「即时生效」这一安全目标，故不做。若将来 profiling 证明瓶颈，再作独立优化。
- 为什么不选其他：
  见「考虑过的方案」中标记 ❌ / ⚠️ 的条目。
- 后果：
  - server：`lib/auth.ts`（新增 `isUserBanned` + import 补 `users` + `adminAuthMiddleware` 加检查）、`middleware/userAuth.ts`（加封禁检查 + import）
  - 测试：新增 `test/auth-ban.test.ts`（11 用例）——补上认证层此前**零测试覆盖**的洞（18 个测试文件无一测 auth/jwt/pin）。含「封禁即时生效」核心门禁：签发 token → 访问成功 → 改 banned → 同一 token 立刻被拒 → 解封后恢复。用真实 temp node:sqlite 库（经 `initSqlite` 的 dbPath 注入口），mock 掉 `db/index.js` 以不污染开发库。
  - 文档：`module-auth.md`（banned 字段描述、中间件行为清单、行为约束第 9/10 条）、本决策
  - 前端：**零改动**
- 何时重新审视：
  ① momoi 需要 qw-pages 部署；② 放弃 PIN 改纯外部 IdP；③ 引入稳定 user id 取代可变 username 主键；④ homura auth 链完成真实 IdP 端到端验证。
- 已知局限（如实记录）：
  1. **活跃 SSE 连接不会被切断**：`/api/events` 是长连接，中间件只在建连时跑一次。封禁用户若已连着 SSE 会继续收到事件直到断线重连。彻底解决需服务端主动踢连接（`lib/realtime.ts` 按 userId 清理 subscriber）——独立一轮。
  2. **仍无「全员强制下线」**：轮换 `JWT_SECRET` 仍是唯一手段。精确全员吊销需服务端会话状态，与 D32 冲突，本轮不碰。
  3. 每请求多一次 DB 主键查询（开销可忽略）。

### 第二部分：homura app-kit / auth 换装评估——结论不换装（存档）

- 为什么不换（三条硬理由）：
  1. **homura auth 主动抛弃了本地凭据认证**（文档在案）：`docs/heritage/suzuran-lessons.md` 的「明确抛弃」表格列着「自建 OIDC IdP（WebAuthn/密码/授权服务器）」；ADR-007「`OIDCClient` 只实现标准 code flow」，重开触发条件举例是「设备码」——密码从未进入其设计空间。`OIDCClient` 全文 108 行、2 个公开方法、构造参数 6 项全必填（不接远程 IdP 无法实例化），无凭据钩子/策略接口。`packages/auth/` 内 grep `password|PIN|credential|pbkdf2` 与 `role|isAdmin` 均零命中。→ momoi 的 PIN 认证在 homura auth 里无任何对应物。
  2. **换完 momoi 仍是「自管认证」，只是 session 层更重**：`SessionManager` 确能脱离 `OIDCClient` 独立签发（源码零 oauth2 import），但代价是——单 cookie → 双 cookie（`homura_at`+`homura_rt`）、零状态 → 必需 `refresh_tokens` 表（违背 D32）、`c.set('userId',username)` → `c.set('auth',claims)`（约 40 处 handler 要改）、`AuthUser` 是封闭类型无 admin 位（仍得自己查表）、客户端续期 → 服务端透明 rotate（前端 62 行调度器作废）、错误 wire 从 `{code}` → `{error}`（破坏前端 `toApiError`）。而 PIN 校验、`X-User` 头、cookie 落地、rate limiter、5 个 PIN 端点、is_admin 判定全得 momoi 自己留着。且 homura 模板前端无任何凭据提交范式可抄、PIN 式接入在其 hono 集成层是未测试区域、auth 链自身尚未经真实 IdP 验证（支持矩阵标 🟡）。
  3. **app-kit 最值钱的部分 momoi 用不上，且换装有隐藏回退**：momoi 永远 standalone，app-kit 核心价值「双形态适配 / qw-pages / PostgREST」完全用不上。好消息（两个曾担心的冲突被证伪）：createApp 不注册 cors、onError 可注入、静态服务用 `createReadStream` 而非 `serve-static`（不重引入 Windows+tsx 挂起 bug）、`app` 是标准 Hono 可继续挂路由（渐进接入）。但三处实质回退：① 丢 brotli/gzip 预压缩（app-kit static 无协商，momoi 的 compressionPlugin 产物永不被服务）；② `sw.js` 被误设 immutable 1 年（`urlPath.includes('.')` 判定，阻断 Service Worker 自更新）；③ CORS 顺序陷阱（Hono trie-router 按插入序定优先级，createApp 后注册的 `use('*',cors)` 作用于不了经 routes 参数传入的路由）。附带 assetsDir 锚定 cwd 与 momoi 的 REPO_ROOT 锚定错位。

- 身份模型的根本差异（将来真要换的前置条件）：
  momoi 身份主键是 `users.username`（TEXT PK）**且可变**（`/rename` 级联更新 5 张表），业务表 `user_id` 存的都是用户名字符串；homura `AuthUser.sub` 是 opaque 稳定标识。username 一变，已签发 session 的 sub 就与 users 表脱钩 → 必须先引入稳定 user id 或接受 rename 后强制重登。
- 战略层错位（最根本）：
  homura PRD 定位是「AI Agent 按模板快速产出的轻应用，最终用户是钉钉组织内成员，派生式消费」；momoi 是成熟自托管产品（15+ 路由、双 IM、Pi Agent、技能系统、VRM），最终用户是 PIN 自注册用户。与 D61 先例一致：momoi 对 homura 生态的既定取向是**取基础设施层（db），不交骨架与认证**。
