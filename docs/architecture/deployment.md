# ARCHITECTURE — 部署

本文是 `docs/ARCHITECTURE.md` 的展开，描述运行形态与启动任务。

## 形态

```
开发模式：
  Vite Dev Server (:5173)  ──proxy──→  Hono (:PORT，默认 11408)

生产模式：
  Hono (:PORT)  ── 直接托管 ──→  apps/server/dist/client/ 静态文件
              └── API 路由 ──→  /api/*

单机模式（--stand-alone）：
  固定 admin 用户、无 JWT / Cookie / 登录页；仅挂载 /api/user/me
  OIDC 路由不挂载；IM 绑定仍可用，绑定到 admin
```

## 数据库模式

- 本地（默认）：SQLite via node:sqlite，文件 `data/momoi.db`；每 commit fsync，`synchronous=FULL`。
- 远程：`DATABASE_URL` + `DATABASE_USER` + `DATABASE_SECRET` 同时存在 → PostgreSQL（pg Pool，max 5）。

## 启动任务

- `bootstrapAgents()`：确保中立 Agent 与至少一个普通 Agent 存在。
- `startWechatPoller()`：微信消息轮询（非阻塞）。
- `startWorkBuddyKeeper()`：WorkBuddy 凭证后台轮换（非阻塞）。
- `initQqBots()`：恢复所有 QQ 绑定连接（非阻塞）。
- `warnIfMultiInstanceSuspected()`：单实例自检告警。

## 构建产物

- `pnpm build`：先 `vp pack` 构建 server（含 `scripts/copy-docs.mjs` 拷贝 docs），再 `vp build` 构建 web 到 `apps/server/dist/client/`。
- `pnpm start`：从仓库根运行 `node apps/server/dist/index.js`；服务端经 `REPO_ROOT` 锚定 `data/`、`skills/`、`docs/` 与 `.env`。
