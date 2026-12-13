// ============================================================
// auth-ban 回归测试 —— 封禁即时生效（homura session 版）
// ============================================================
//
// 封禁语义：SessionManager 签发的 access token 是无状态 JWT，签发后无法单独吊销；
// momoiIdentityBridge 在每个请求上用 claims.sub（稳定 user id）查 users.banned，
// 命中则不注入 userId → 受保护路由 401。测试锁住这条行为不变量。
//
// 返回码刻意用 401（非语义更贴切的 403 USER_DISABLED）：前端只对 401 触发会话驱逐，
// 用户被清回登录页后再试登录，/verify 才返回 403 USER_DISABLED 告知原因。
//
// 测试用真实 temp node:sqlite 库（经 initSqlite 的 dbPath 注入口），但把
// `db/index.js` mock 掉——后者顶层 await 会建真实的 data/momoi.db。

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rmSync } from 'node:fs'

const TEST_SECRET = 'test-secret-for-auth-ban-suite-32bytes!'
const ADMIN_NAME = 'root'
const USER_NAME = 'alice'

// ---- hoisted holder：vi.mock 被提升，必须先声明 ----
const h = vi.hoisted(() => ({
  mod: {} as Record<string, unknown>,
}))

vi.mock('../src/db/index.js', () =>
  new Proxy(
    {},
    {
      get: (_t, prop: string) => h.mod[prop],
      has: (_t, prop: string) => prop in h.mod,
    },
  ),
)

vi.mock('../src/lib/config.js', () => ({
  env: {
    ADMIN: ['root'],
    JWT_SECRET: TEST_SECRET,
    APP_ORIGIN: [],
    WEBAUTHN_RP_ID: '',
    WEBAUTHN_RP_NAME: '',
    WEBAUTHN_ORIGIN: [],
    OPENAI_BASE_URL: '',
    OPENAI_API_KEY: '',
    OPENAI_MODEL: '',
    PORT: 0,
  },
  getConfig: async () => ({ default_new_user_quota_mtok: 0 }),
  isDirectRegistrationOpen: async () => true,
  isOidcRegistrationOpen: async () => true,
}))

vi.mock('../src/lib/standalone.js', () => ({ STAND_ALONE: false }))

let dbPath = ''
let userApp: Hono
let adminApp: Hono

beforeAll(async () => {
  dbPath = join(tmpdir(), `momoi_authban_${Date.now()}_${Math.random().toString(36).slice(2)}.db`)
  const { initSqlite } = await import('../src/db/sqlite.js')
  const { db, schema } = await initSqlite(dbPath)
  Object.assign(h.mod, { db, ...schema })

  const { getSessionMiddleware, momoiIdentityBridge } = await import('../src/lib/auth.js')
  const { userAuthMiddleware } = await import('../src/middleware/userAuth.js')
  const { adminAuthMiddleware } = await import('../src/lib/auth.js')
  const { registerErrorHandlers } = await import('../src/lib/errorHandler.js')

  const sessionMw = await getSessionMiddleware()
  const makeApp = (mw: any) => {
    const app = new Hono()
    registerErrorHandlers(app)
    app.use('*', sessionMw)
    app.use('*', momoiIdentityBridge)
    app.use('/api/*', mw)
    app.get('/api/ping', (c) => c.json({ userId: c.get('userId'), username: c.get('username') }))
    return app
  }
  userApp = makeApp(userAuthMiddleware)
  adminApp = makeApp(adminAuthMiddleware)
})

afterAll(() => {
  try { rmSync(dbPath, { force: true }) } catch { /* Windows 句柄锁 */ }
})

// ---- 被测模块（在 mock 之后 import）----
const { getAuthBundle, isUserBannedById } = await import('../src/lib/auth.js')

// ---- 脚手架 ----

async function seedUser(username: string, banned: boolean): Promise<string> {
  const { db, users } = h.mod as { db: any; users: any }
  const now = Math.floor(Date.now() / 1000)
  await db
    .insert(users)
    .values({ id: randomUUID(), username, pin_hash: '', first_login_at: now, last_login_at: now, banned })
    .onConflictDoUpdate({ target: users.username, set: { banned } })
    .run()
  const row = await db.select().from(users).where(eq(users.username, username)).get()
  return row.id as string
}

async function setBanned(username: string, banned: boolean) {
  const { db, users } = h.mod as { db: any; users: any }
  await db.update(users).set({ banned }).where(eq(users.username, username)).run()
}

async function tokenFor(userId: string): Promise<string> {
  const { sessions } = await getAuthBundle()
  const tokens = await sessions.createSession({ sub: userId })
  return tokens.accessToken
}

async function callAs(app: Hono, token: string | null) {
  const headers: Record<string, string> = {}
  if (token) headers.cookie = `homura_at=${token}`
  const res = await app.request('/api/ping', { headers })
  let body: any = null
  try { body = await res.json() } catch { /* 非 JSON */ }
  return { status: res.status, body }
}

describe('isUserBannedById — 封禁状态查询', () => {
  it('未封禁用户 → false', async () => {
    const id = await seedUser(USER_NAME, false)
    expect(await isUserBannedById(id)).toBe(false)
  })

  it('已封禁用户 → true', async () => {
    const id = await seedUser(USER_NAME, true)
    expect(await isUserBannedById(id)).toBe(true)
    await setBanned(USER_NAME, false)
  })

  it('用户不存在 → false（不阻断，缺失账号由后续逻辑判定）', async () => {
    expect(await isUserBannedById('nobody-here')).toBe(false)
  })
})

describe('userAuthMiddleware — 封禁即时生效', () => {
  it('有效 token + 未封禁 → 放行且注入稳定 userId', async () => {
    const id = await seedUser(USER_NAME, false)
    const token = await tokenFor(id)
    const r = await callAs(userApp, token)
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ userId: id, username: USER_NAME })
  })

  it('★ 有效 token + 已封禁 → 401 AUTH_INVALID_TOKEN（回归门禁）', async () => {
    const id = await seedUser(USER_NAME, false)
    await setBanned(USER_NAME, true)
    const token = await tokenFor(id)
    const r = await callAs(userApp, token)
    expect(r.status).toBe(401)
    expect(r.body).toEqual({ code: 'AUTH_INVALID_TOKEN' })
    await setBanned(USER_NAME, false)
  })

  it('★ 封禁在 token 签发之后发生 → 同一个 token 立刻失效', async () => {
    const id = await seedUser(USER_NAME, false)
    const token = await tokenFor(id)
    expect((await callAs(userApp, token)).status).toBe(200)

    await setBanned(USER_NAME, true)
    const after = await callAs(userApp, token)
    expect(after.status).toBe(401)
    expect(after.body).toEqual({ code: 'AUTH_INVALID_TOKEN' })

    await setBanned(USER_NAME, false)
    expect((await callAs(userApp, token)).status).toBe(200)
  })

  it('无 token → 401 UNAUTHORIZED（与封禁路径可区分）', async () => {
    const r = await callAs(userApp, null)
    expect(r.status).toBe(401)
    expect(r.body).toEqual({ code: 'UNAUTHORIZED' })
  })

  it('无效/伪造 token → 401 AUTH_INVALID_TOKEN', async () => {
    const r = await callAs(userApp, 'not-a-real-jwt')
    expect(r.status).toBe(401)
    expect(r.body).toEqual({ code: 'AUTH_INVALID_TOKEN' })
  })
})

describe('adminAuthMiddleware — ADMIN 名单与 banned 是两个独立维度', () => {
  it('管理员 + 未封禁 → 放行', async () => {
    const id = await seedUser(ADMIN_NAME, false)
    const token = await tokenFor(id)
    const r = await callAs(adminApp, token)
    expect(r.status).toBe(200)
    expect(r.body).toEqual({ userId: id, username: ADMIN_NAME })
  })

  it('★ 管理员但已封禁 → 401（banned 优先于 ADMIN 名单）', async () => {
    const id = await seedUser(ADMIN_NAME, false)
    await setBanned(ADMIN_NAME, true)
    const token = await tokenFor(id)
    const r = await callAs(adminApp, token)
    expect(r.status).toBe(401)
    expect(r.body).toEqual({ code: 'AUTH_INVALID_TOKEN' })
    await setBanned(ADMIN_NAME, false)
  })

  it('非管理员（未封禁）→ 403 AUTH_FORBIDDEN（与 401 可区分）', async () => {
    const id = await seedUser(USER_NAME, false)
    const token = await tokenFor(id)
    const r = await callAs(adminApp, token)
    expect(r.status).toBe(403)
    expect(r.body).toEqual({ code: 'AUTH_FORBIDDEN' })
  })
})
