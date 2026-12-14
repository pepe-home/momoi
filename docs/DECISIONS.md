# DECISIONS

> 本文件记录影响架构、技术选型、对外契约或长期维护成本的关键决策。ADR 正文按主题拆分，字段统一为：日期 / 状态 / 背景（遇到了什么问题）/ 考虑过的方案 / 决策 / 为什么选这个 / 为什么不选其他 / 后果 / 何时重新审视。

| 编号 | 决策 | 状态 | 位置 |
|---|---|---|---|
| ADR-D1 | SSE 替代 WebSocket | 已采纳 | [decisions/01-foundation.md](decisions/01-foundation.md#adr-d1) |
| ADR-D2 | SQLite 替代外部数据库（driver 已由 D61 从 sql.js 换为 node:sqlite） | 已采纳 | [decisions/01-foundation.md](decisions/01-foundation.md#adr-d2) |
| ADR-D3 | 用户名替代认证系统（已被 D12 取代） | 已废弃 | [decisions/01-foundation.md](decisions/01-foundation.md#adr-d3) |
| ADR-D4 | 技能注入系统提示词（已演进为按需加载） | 已采纳 | [decisions/01-foundation.md](decisions/01-foundation.md#adr-d4) |
| ADR-D5 | Suggestions 代码块协议 | 已采纳 | [decisions/01-foundation.md](decisions/01-foundation.md#adr-d5) |
| ADR-D6 | 插件工具名前缀（已废弃） | 已废弃 | [decisions/01-foundation.md](decisions/01-foundation.md#adr-d6) |
| ADR-D7 | 配置双层覆盖 | 已采纳 | [decisions/01-foundation.md](decisions/01-foundation.md#adr-d7) |
| ADR-D8 | tsx watch 替代 nodemon | 已采纳 | [decisions/01-foundation.md](decisions/01-foundation.md#adr-d8) |
| ADR-D9 | tsup 构建服务端 | 已废弃 | [decisions/01-foundation.md](decisions/01-foundation.md#adr-d9) |
| ADR-D10 | 流式输出中的 Suggestions 缓冲区策略 | 已采纳 | [decisions/02-build-auth-tools.md](decisions/02-build-auth-tools.md#adr-d10) |
| ADR-D11 | Vite 8（Rolldown）与构建产物目录分离 | 已采纳 | [decisions/02-build-auth-tools.md](decisions/02-build-auth-tools.md#adr-d11) |
| ADR-D12 | PIN 认证取代纯用户名登录 | 已采纳 | [decisions/02-build-auth-tools.md](decisions/02-build-auth-tools.md#adr-d12) |
| ADR-D13 | 文件附件按类型降级为多模态或内联文本 | 已采纳 | [decisions/02-build-auth-tools.md](decisions/02-build-auth-tools.md#adr-d13) |
| ADR-D14 | 思考模式（Reasoning）作为每消息开关 | 已废弃 | [decisions/02-build-auth-tools.md](decisions/02-build-auth-tools.md#adr-d14) |
| ADR-D15 | 手写静态托管替代 @hono/node-server/serve-static | 已采纳 | [decisions/02-build-auth-tools.md](decisions/02-build-auth-tools.md#adr-d15) |
| ADR-D16 | bash 工具——受限沙盒执行 | 已采纳 | [decisions/02-build-auth-tools.md](decisions/02-build-auth-tools.md#adr-d16) |
| ADR-D17 | Pi 式并行批执行——工具调用并发执行（已被 D21 取代） | 已废弃 | [decisions/02-build-auth-tools.md](decisions/02-build-auth-tools.md#adr-d17) |
| ADR-D18 | write_file 防循环从硬拒绝改为软提醒（已被 D21 取代） | 已废弃 | [decisions/02-build-auth-tools.md](decisions/02-build-auth-tools.md#adr-d18) |
| ADR-D19 | 嵌套技能递归扫描 | 已采纳 | [decisions/02-build-auth-tools.md](decisions/02-build-auth-tools.md#adr-d19) |
| ADR-D20 | 漂移检测——连续重复工具批次终止（已被 D21 取代） | 已废弃 | [decisions/02-build-auth-tools.md](decisions/02-build-auth-tools.md#adr-d20) |
| ADR-D21 | Pi Agent Core 迁移——用成熟内核替换自研 Agent 循环 | 已采纳 | [decisions/03-agent-group.md](decisions/03-agent-group.md#adr-d21) |
| ADR-D22 | 群聊上下文传递规范——他人发言以 user 角色 + 名字前缀注入 | 已采纳 | [decisions/03-agent-group.md](decisions/03-agent-group.md#adr-d22) |
| ADR-D23 | SSE 写入串行化——防止流关闭时尾部事件丢失 | 已采纳 | [decisions/03-agent-group.md](decisions/03-agent-group.md#adr-d23) |
| ADR-D24 | Agent 多智能体系统 — 独立 Agent 替代全局配置 | 已采纳 | [decisions/03-agent-group.md](decisions/03-agent-group.md#adr-d24) |
| ADR-D25 | 群聊串行编排 — 多 Agent 依次回复 | 已采纳 | [decisions/03-agent-group.md](decisions/03-agent-group.md#adr-d25) |
| ADR-D26 | 无限演算模式 — 中立 Agent 自动追问 | 已采纳 | [decisions/03-agent-group.md](decisions/03-agent-group.md#adr-d26) |
| ADR-D27 | 钉钉 Token 工具 — 移除，迁移至 MCP 服务 | 已采纳 | [decisions/03-agent-group.md](decisions/03-agent-group.md#adr-d27) |
| ADR-D28 | IP 速率限制 — 内存级 PIN 暴力破解防护 | 已采纳 | [decisions/04-accounts-realtime.md](decisions/04-accounts-realtime.md#adr-d28) |
| ADR-D29 | @mention 工具 — Agent 间点名调用 | 已采纳 | [decisions/04-accounts-realtime.md](decisions/04-accounts-realtime.md#adr-d29) |
| ADR-D30 | 群聊发言调度 — 中立 Agent 裁决每轮参与成员 | 已采纳 | [decisions/04-accounts-realtime.md](decisions/04-accounts-realtime.md#adr-d30) |
| ADR-D31 | 管理员改为 ADMIN 用户名名单 — 废除 ADMIN_KEY 与管理员 JWT | 已采纳 | [decisions/04-accounts-realtime.md](decisions/04-accounts-realtime.md#adr-d31) |
| ADR-D32 | 用户 JWT 改为 14 天 + 半衰自动续期 | 已采纳 | [decisions/04-accounts-realtime.md](decisions/04-accounts-realtime.md#adr-d32) |
| ADR-D33 | JWT 迁移至 HttpOnly Cookie 传输，唯一凭证载体 | 已采纳 | [decisions/04-accounts-realtime.md](decisions/04-accounts-realtime.md#adr-d33) |
| ADR-D34 | 新会话草稿态 + 多设备实时同步（SSE 事件通道） | 已采纳 | [decisions/04-accounts-realtime.md](decisions/04-accounts-realtime.md#adr-d34) |
| ADR-D35 | OIDC 第三方登录与账号绑定 | 已采纳 | [decisions/05-oidc-im-voice.md](decisions/05-oidc-im-voice.md#adr-d35) |
| ADR-D36 | 微信绑定与 iLink Bot 集成 | 已采纳 | [decisions/05-oidc-im-voice.md](decisions/05-oidc-im-voice.md#adr-d36) |
| ADR-D37 | TTS 语音合成 — GPT-SoVITS / CosyVoice 双引擎 | 已采纳 | [decisions/05-oidc-im-voice.md](decisions/05-oidc-im-voice.md#adr-d37) |
| ADR-D38 | ask_user — 阻塞式 Agent 询问用户工具 | 已采纳 | [decisions/05-oidc-im-voice.md](decisions/05-oidc-im-voice.md#adr-d38) |
| ADR-D39 | PostgreSQL 远程数据库模式 — 本地 SQLite / PG 远程双后端 | 已采纳 | [decisions/05-oidc-im-voice.md](decisions/05-oidc-im-voice.md#adr-d39) |
| ADR-D40 | 多设备实时同步事件通道（补充 D34） | 已采纳 | [decisions/05-oidc-im-voice.md](decisions/05-oidc-im-voice.md#adr-d40) |
| ADR-D41 | CDN 外挂图床 — 自动转存 cloudflareimg.cdn.sn | 已采纳 | [decisions/05-oidc-im-voice.md](decisions/05-oidc-im-voice.md#adr-d41) |
| ADR-D42 | 直连注册开关 — 独立控制用户名 + PIN 注册 | 已采纳 | [decisions/06-register-qq-tools.md](decisions/06-register-qq-tools.md#adr-d42) |
| ADR-D43 | 微信消息去重与会话锁 | 已采纳 | [decisions/06-register-qq-tools.md](decisions/06-register-qq-tools.md#adr-d43) |
| ADR-D44 | QQ 渠道接入（手写最小协议客户端 + 双渠道正交绑定） | 已采纳 | [decisions/06-register-qq-tools.md](decisions/06-register-qq-tools.md#adr-d44) |
| ADR-D45 | QQ 群聊支持（opt-in + 单 Agent 对多真人 + 放弃流式统一单次发送） | 已采纳 | [decisions/06-register-qq-tools.md](decisions/06-register-qq-tools.md#adr-d45) |
| ADR-D46 | pnpm Monorepo 工作区——apps/* + packages/* 三层分离 | 已采纳 | [decisions/06-register-qq-tools.md](decisions/06-register-qq-tools.md#adr-d46) |
| ADR-D47 | 提示词规则引擎——片段化注册表 + 分层组装 | 已采纳 | [decisions/06-register-qq-tools.md](decisions/06-register-qq-tools.md#adr-d47) |
| ADR-D48 | 业务错误码契约——助记字符串枚举、wire 不发 message、全量一次迁移 | 已采纳 | [decisions/06-register-qq-tools.md](decisions/06-register-qq-tools.md#adr-d48) |
| ADR-D49 | 会话文件下载路由 /api/workspace → /api/files 让路 + 永久别名 | 已采纳 | [decisions/06-register-qq-tools.md](decisions/06-register-qq-tools.md#adr-d49) |
| ADR-D50 | 会话工作区——workspace_id 创建时锁定永不 UPDATE、删除悬空渲染、磁盘永不迁移 | 已采纳 | [decisions/07-workspace-cards.md](decisions/07-workspace-cards.md#adr-d50) |
| ADR-D51 | 移除思考模式开关（恒开）+ 输入框工作区下拉取代侧边栏工作区内新建 | 已采纳 | [decisions/07-workspace-cards.md](decisions/07-workspace-cards.md#adr-d51) |
| ADR-D52 | 会话状态条——会话累计消耗 + 「最近一次生成」的耗时/上下文快照（估算退化 + 服务端权威发放） | 已采纳 | [decisions/07-workspace-cards.md](decisions/07-workspace-cards.md#adr-d52) |
| ADR-D53 | 配置导入导出纳入网关段（含明文 api_key）+ 端到端 PIN 二次校验 | 已采纳 | [decisions/07-workspace-cards.md](decisions/07-workspace-cards.md#adr-d53) |
| ADR-D54 | 生成式卡片（Intelligent UI）——Chat Components 范式、每组件族一工具、trace 零迁移持久化 | 已采纳 | [decisions/07-workspace-cards.md](decisions/07-workspace-cards.md#adr-d54) |
| ADR-D55 | 表单卡本地实时计算——受限公式 DSL（parse/eval 同源）、无 eval、本地交互不回传 | 已采纳 | [decisions/07-workspace-cards.md](decisions/07-workspace-cards.md#adr-d55) |
| ADR-D56 | 生成式卡片仅限网页版——IM 渠道结构性关闭（工具 / 提示词 / 历史三重门） | 已采纳 | [decisions/07-workspace-cards.md](decisions/07-workspace-cards.md#adr-d56) |
| ADR-D57 | AppBlock 沙箱——模型 HTML 按不可信内容处理（sandbox 最小集 + CSP + source 校验） | 已采纳 | [decisions/08-sandbox-world.md](decisions/08-sandbox-world.md#adr-d57) |
| ADR-D58 | 3D 角色卡——VRM + 三级降级、零资产默认示例、沿用无 manualChunks | 已采纳 | [decisions/08-sandbox-world.md](decisions/08-sandbox-world.md#adr-d58) |
| ADR-D59 | 3D 角色实时表演——语义手势库 + 姿态逃生舱、标准化骨骼一次编写全模型通用 | 已采纳 | [decisions/08-sandbox-world.md](decisions/08-sandbox-world.md#adr-d59) |
| ADR-D60 | 世界模拟角色状态——定义/值双 JSON 列、update_state 工具与轮末中立结算双轨、第 8 卡型 'state' | 已采纳 | [decisions/08-sandbox-world.md](decisions/08-sandbox-world.md#adr-d60) |
| ADR-D61 | 本地 SQLite driver 从 sql.js 换为 node:sqlite（根治满载丢数据） | 已采纳 | [decisions/08-sandbox-world.md](decisions/08-sandbox-world.md#adr-d61) |
| ADR-D62 | Tailwind CSS v4 评估——因钉钉 WebView 硬约束暂不升级 | 已废弃（D79 推翻） | [decisions/08-sandbox-world.md](decisions/08-sandbox-world.md#adr-d62) |
| ADR-D63 | 封禁即时生效（修复 JWT 吊销漏洞）+ homura app-kit/auth 换装评估存档 | 已采纳 | [decisions/08-sandbox-world.md](decisions/08-sandbox-world.md#adr-d63) |
| ADR-D64 | WorkBuddy 智能源——把插件内核移植进服务端，而非旁挂 xrl-router | 已采纳 | [decisions/09-workbuddy.md](decisions/09-workbuddy.md#adr-d64) |
| ADR-D66 | WorkBuddy 登录改为服务端截获微信二维码，面板不再弹出网页 | 已废弃 | [decisions/09-workbuddy.md](decisions/09-workbuddy.md#adr-d66) |
| ADR-D67 | Agent 模型改为上游目录下拉 + 自定义回退 | 已采纳 | [decisions/09-workbuddy.md](decisions/09-workbuddy.md#adr-d67) |
| ADR-D69 | 消息气泡改为右键 / 长按菜单，编辑在气泡内联提交 | 已采纳 | [decisions/09-workbuddy.md](decisions/09-workbuddy.md#adr-d69) |
| ADR-D70 | WorkBuddy 凭证面板的二维码阶段显式化 | 已采纳 | [decisions/09-workbuddy.md](decisions/09-workbuddy.md#adr-d70) |
| ADR-D71 | 构建与检查统一收敛到 vp（Vite+ 1.4），并按 node-app-starter monorepo 形态对齐 | 已采纳 | [decisions/10-build-quota.md](decisions/10-build-quota.md#adr-d71) |
| ADR-D72 | OAuth2 改造为 OIDC，推翻 D35 的「否决 OIDC」结论 | 已采纳 | [decisions/10-build-quota.md](decisions/10-build-quota.md#adr-d72) |
| ADR-D73 | 内置上游登录改用纯 HTTP，服务器不再需要浏览器 | 已采纳 | [decisions/10-build-quota.md](decisions/10-build-quota.md#adr-d73) |
| ADR-D74 | WorkBuddy 登录最终落实为纯 HTTP，彻底移除浏览器依赖 | 已采纳 | [decisions/10-build-quota.md](decisions/10-build-quota.md#adr-d74) |
| ADR-D75 | 智能体立绘采用「绝对定位占位层 + 高度扣减消息层」，而非重构 ChatPanel | 已采纳 | [decisions/10-build-quota.md](decisions/10-build-quota.md#adr-d75) |
| ADR-D76 | 不做横向扩展——单实例是显式架构约束，不是待修缺陷 | 已采纳 | [decisions/10-build-quota.md](decisions/10-build-quota.md#adr-d76) |
| ADR-D77 | 限流分桶 + 周额度用 token 账本 | 已采纳 | [decisions/10-build-quota.md](decisions/10-build-quota.md#adr-d77) |
| ADR-D78 | 认证内核换装 homura auth——稳定 user id + password/OIDC/FIDO2 | 已采纳 | [decisions/11-auth-homura.md](decisions/11-auth-homura.md) |
| ADR-D79 | 界面换装 LiquidGlass，Tailwind 升级 v4（推翻 D62） | 已采纳 | [decisions/12-ui-liquid-glass.md](decisions/12-ui-liquid-glass.md) |
