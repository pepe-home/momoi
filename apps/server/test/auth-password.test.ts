/**
 * 密码登录 / 旧 PIN 透明迁移 / 注册 / 改密 —— 薄路由集成测试。
 *
 * 真实 temp node:sqlite + 真实 homura SessionManager；只 mock db/index 与 config
 * （避免顶层 await 建开发库）。
 */
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest'
import { Hono } from 'hono'
import { eq } from 'drizzle-orm'
import { pbkdf2Sync, randomBytes, randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rmSync } from 'node:fs'

const TEST_SECRET = 'test-secret-for-auth-password-suite-32b!'
const h = vi.hoisted(() => ({ mod: {} as Record<string, unknown> }))

vi.mock('../src/db/index.js', () =>
  new Proxy({}, { get: (_t, prop: string) => h.mod[prop], has: (_t, prop: string) => prop in h.mod }),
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
  getConfig: async () => ({
    default_new_user_quota_mtok: 0,
    instance_weekly_quota_mtok: 0,
  }),
  isDirectRegistrationOpen: async () => true,
  isOidcRegistrationOpen: async () => true,
}))
vi.mock('../src/lib/standalone.js', () => ({ STAND_ALONE: false }))

const dbPath = join(tmpdir(), `momoi_auth_password_${Date.now()}_${Math.random().toString(36).slice(2)}.db`)
let app: Hono
let schema: any

beforeAll(async () => {
  const { initSqlite } = await import('../src/db/sqlite.js')
  const init = await initSqlite(dbPath)
  schema = init.schema
  Object.assign(h.mod, { db: init.db, ...init.schema })

  const { getSessionMiddleware, momoiIdentityBridge } = await import('../src/lib/auth.js')
  const { registerErrorHandlers } = await import('../src/lib/errorHandler.js')
  const { userRoute } = await import('../src/routes/user.js')

  app = new Hono()
  registerErrorHandlers(app)
  app.use('*', await getSessionMiddleware())
  app.use('*', momoiIdentityBridge)
  app.route('/api/user', userRoute)
})

afterAll(() => {
  try { rmSync(dbPath, { force: true }) } catch { /* Windows 句柄锁 */ }
})

function legacyPinHash(pin: string): string {
  const salt = randomBytes(16).toString('hex')
  const hash = pbkdf2Sync(pin, salt, 10000, 64, 'sha512').toString('hex')
  return `${salt}:${hash}`
}

async function seedLegacyUser(username: string, pin: string): Promise<string> {
  const { db, users } = h.mod as { db: any; users: any }
  const id = randomUUID()
  const now = Math.floor(Date.now() / 1000)
  await db.insert(users).values({
    id,
    username,
    pin_hash: legacyPinHash(pin),
    first_login_at: now,
    last_login_at: now,
    banned: false,
  }).run()
  return id
}

function cookieValue(res: Response, name: string): string | undefined {
  for (const cookie of res.headers.getSetCookie()) {
    const pair = cookie.split(';', 1)[0]
    const idx = pair?.indexOf('=') ?? -1
    if (idx > 0 && pair?.slice(0, idx) === name) return pair.slice(idx + 1)
  }
  return undefined
}

async function post(path: string, body: unknown, cookie?: string) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (cookie) headers.cookie = cookie
  return app.request(path, { method: 'POST', headers, body: JSON.stringify(body) })
}

async function json<T>(res: Response): Promise<T> {
  return (await res.json()) as T
}

describe('password auth（含旧 PIN 透明迁移）', () => {
  it('旧 PIN 首次验证成功 → 写成 scrypt 密码；后续走 PasswordProvider', async () => {
    const id = await seedLegacyUser('legacy-user', '1234')
    const res = await post('/api/user/verify', { username: 'legacy-user', password: '1234' })
    expect(res.status).toBe(200)
    await expect(json(res)).resolves.toMatchObject({ success: true, user: { username: 'legacy-user' } })

    // 密码记录已落库（scrypt 格式）
    const row = await (h.mod as any).db
      .select()
      .from(schema.passwords)
      .where(eq(schema.passwords.userId, id))
      .get()
    expect(row?.passwordHash).toMatch(/^\$scrypt\$/)

    // 用 cookie 访问 /me
    const cookie = `homura_at=${cookieValue(res, 'homura_at')}`
    const me = await app.request('/api/user/me', { headers: { cookie } })
    expect(me.status).toBe(200)
    await expect(json(me)).resolves.toMatchObject({ username: 'legacy-user', is_admin: false })

    // 错密码 → 401
    const bad = await post('/api/user/verify', { username: 'legacy-user', password: 'wrong' })
    expect(bad.status).toBe(401)
    await expect(json(bad)).resolves.toMatchObject({ code: 'AUTH_INVALID_PASSWORD' })
  })

  it('注册新用户（≥8 位）→ 登录 → 改密 → 旧密码失效/新密码生效', async () => {
    const reg = await post('/api/user/register', { username: 'new-user', password: 'password123' })
    expect(reg.status).toBe(200)
    let cookie = `homura_at=${cookieValue(reg, 'homura_at')}`

    const oldLogin = await post('/api/user/verify', { username: 'new-user', password: 'password123' })
    expect(oldLogin.status).toBe(200)
    cookie = `homura_at=${cookieValue(oldLogin, 'homura_at')}`

    const change = await post(
      '/api/user/change-password',
      { oldPassword: 'password123', newPassword: 'newpassword123' },
      cookie,
    )
    expect(change.status).toBe(200)
    cookie = `homura_at=${cookieValue(change, 'homura_at')}`

    const oldPw = await post('/api/user/verify', { username: 'new-user', password: 'password123' })
    expect(oldPw.status).toBe(401)
    const newPw = await post('/api/user/verify', { username: 'new-user', password: 'newpassword123' })
    expect(newPw.status).toBe(200)

    const me = await app.request('/api/user/me', { headers: { cookie } })
    expect(me.status).toBe(200)
  })

  it('注册弱密码 → 400 USER_PASSWORD_FORMAT', async () => {
    const res = await post('/api/user/register', { username: 'weak-user', password: '1234' })
    expect(res.status).toBe(400)
    await expect(json(res)).resolves.toMatchObject({ code: 'USER_PASSWORD_FORMAT' })
  })
})
