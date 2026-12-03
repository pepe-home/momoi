# ARCHITECTURE — 前端外壳

本文是 `docs/ARCHITECTURE.md` 的展开，描述前端布局与状态边界；组件清单见 `docs/architecture/modules.md`。

## 布局

```
┌──────────────┬──────────────────────────────────┬──────────────┐
│ Sidebar      │ ChatPanel                        │ WorkspacePanel│
│ 会话 / 工作区 │ 消息列表 + 输入栏                 │ 工作区产物    │
└──────────────┴──────────────────────────────────┴──────────────┘
  左上浮动：侧栏开关 / 搜索        右上浮动：产物栏开关
  文档 / 记忆 / 设置 / 关于 = 覆盖在主界面之上的对话框
```

- `App` 维护 `sidebarOpen` 与 `artifactsOpen`：桌面端为 flex 宽度切换，移动端为浮层滑入；左右栏在移动端互斥，桌面端可同时展开。
- 左栏始终是会话列表；文档、记忆、设置不再替换左栏/主区，而是经 `TabbedDialog` 打开。
- 任一主界面对话框打开时，顶栏浮动按钮整体隐去，避免浮在遮罩之上。
- 右栏产物面板按当前会话的 `workspaceId` / `activeConversationId` 拉取沙盒文件树，目录懒加载。

## 状态与数据

- `useChat`：会话列表、活跃会话、消息、SSE 解析、编辑 / 重试、无限模式、统计。
- `useAdminPanel` / `useDocsPanel` / `useMemoryPanel`：各面板的 hash 路由守卫与打开 / 关闭状态；三者共享 `TabbedDialog` 外壳。
- `useAutoSave`：管理后台表单的去抖提交、成功快照与失败重试。
- 全局配置（品牌、功能开关）由 `App` 在登录后拉取，管理对话框关闭时刷新。
- API 请求统一走 `lib/api.ts`；类型来自 `@momoi/shared/types`。

## 路由与哈希

- `#/c/{id}`：会话。
- `#/docs/{path}`：文档对话框。
- `#/memories/{agentId}`：记忆对话框。
- `#/settings/{tab}`：管理对话框（`branding` 兼容映射到 `experience`）。
- 各面板只响应自己的 hash 前缀，避免互相关闭。
