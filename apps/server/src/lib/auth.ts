/**
 * 认证内核 —— homura auth 薄封装。
 *
 * - PasswordProvider（scrypt）+ UserStore/LinkStore/WebAuthn store 单例
 * - SessionManager（HS256 短 JWT + opaque refresh rotate）
 * - legacy PBKDF2 PIN 仅用于「首次登录透明迁移」到 scrypt 密码
 * - momoiIdentityBridge：homura session claims（sub = 稳定 user id）→ 现有路由的
 *   `c.get('userId')` / `c.get('username')`，并逐请求检查封禁
 *
 * 稳定 id：users.id 是身份锚点；业务表 user_id 全部关联它；username 仅登录/展示。
 */
import { pbkdf2Sync, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import type { Context, MiddlewareHandler, Next } from 'hono'
import { setCookie } from 'hono/cookie'
import { eq } from 'drizzle-orm'
import {
  PasswordProvider,
  SessionManager,
  createDrizzleOidcLinkStore,
  createDrizzlePasswordStore,
  createDrizzleSessionStore,
  createDrizzleWebauthnCredentialStore,
} from '@homurajs/auth'
import type { LocalUser, OidcLinkStore, PasswordStore, UserStore } from '@homurajs/auth'
import type { WebauthnCredentialStore } from '@homurajs/auth/webauthn'
import { sessionMiddleware as homuraSessionMiddleware } from '@homurajs/auth/hono'
import { ErrCode } from '@momoi/shared/errors'
import { env } from './config.js'
import { ApiError } from './apiError.js'
import {
  db,
  settings,
  users,
} from '../db/index.js'
import { STAND_ALONE } from './standalone.js'
import { getDefaultNewUserQuota } from './quota.js'

// ---- Admin membership ----

/**
 * Admins are declared via the `ADMIN` env var (comma-separated usernames),
 * fixed for the process lifetime. There is no admin key and no separate
 * admin token.
 */
export function isAdmin(username: string): boolean {
  if (STAND_ALONE) return true
  return env.ADMIN.includes(username)
}

// ---- Legacy PIN hashing (仅用于透明迁移) ----

export function verifyPin(pin: string, stored: string): boolean {
  const [salt, hash] = stored.split(':')
  if (!salt || !hash) return false
  const check = pbkdf2Sync(pin, salt, 10000, 64, 'sha512')
  return timingSafeEqual(check, Buffer.from(hash, 'hex'))
}

// ---- Session secret ----

const JWT_SECRET_KEY = 'jwt_secret'
let cachedSecret: string | null = null

/**
 * Session 签名密钥：`JWT_SECRET` 优先；否则首启生成 32 字节随机值并持久化到
 * settings（重启复用）。SessionManager 要求 >= 32 字节。
 */
async function getSecretString(): Promise<string> {
  if (cachedSecret) return cachedSecret
  let secret: string
  if (env.JWT_SECRET) {
    secret = env.JWT_SECRET
  } else {
    const existing = await db.select().from(settings).where(eq(settings.key, JWT_SECRET_KEY)).get()
    if (existing?.value) {
      secret = existing.value
    } else {
      const generated = randomBytes(32).toString('hex')
      await db.insert(settings).values({ key: JWT_SECRET_KEY, value: generated }).onConflictDoNothing().run()
      const row = await db.select().from(settings).where(eq(settings.key, JWT_SECRET_KEY)).get()
      secret = row?.value || generated
    }
  }
  if (secret.length < 32) {
    throw new Error('JWT_SECRET 必须 >= 32 字节（HS256 强度要求）')
  }
  cachedSecret = secret
  return secret
}

// ---- Momoi UserStore（users.id 为身份锚点）----

function toLocalUser(row: typeof users.$inferSelect): LocalUser {
  return {
    id: row.id,
    username: row.username,
    nickname: null,
    avatarUrl: null,
    createdAt: row.first_login_at * 1000,
    updatedAt: row.last_login_at * 1000,
  }
}

export function createMomoiUserStore(): UserStore {
  return {
    async findById(id) {
      const row = await db.select().from(users).where(eq(users.id, id)).get()
      return row ? toLocalUser(row) : null
    },
    async findByUsername(username) {
      const row = await db.select().from(users).where(eq(users.username, username)).get()
      return row ? toLocalUser(row) : null
    },
    async create(input) {
      if (!input.username) throw new Error('momoi user requires username')
      const now = Math.floor(Date.now() / 1000)
      const id = randomUUID()
      await db.insert(users).values({
        id,
        username: input.username,
        pin_hash: '',
        first_login_at: now,
        last_login_at: now,
        banned: false,
        weekly_quota_mtok: await getDefaultNewUserQuota(),
      }).run()
      return {
        id,
        username: input.username,
        nickname: input.nickname ?? null,
        avatarUrl: input.avatarUrl ?? null,
        createdAt: now * 1000,
        updatedAt: now * 1000,
      }
    },
    async update(id) {
      // momoi users 没有 nickname/avatar_url 列；只回读当前行保持接口兼容。
      const row = await db.select().from(users).where(eq(users.id, id)).get()
      if (!row) throw new Error('user 不存在: ' + id)
      return toLocalUser(row)
    },
    async delete(id) {
      await db.delete(users).where(eq(users.id, id)).run()
    },
  }
}

// ---- Auth bundle 单例 ----

export interface MomoiAuthBundle {
  sessions: SessionManager
  password: PasswordProvider
  userStore: UserStore
  passwordStore: PasswordStore
  linkStore: OidcLinkStore
  credentialStore: WebauthnCredentialStore
}

let bundlePromise: Promise<MomoiAuthBundle> | null = null

export function getAuthBundle(): Promise<MomoiAuthBundle> {
  if (!bundlePromise) {
    bundlePromise = (async () => {
      const secret = await getSecretString()
      const sessions = new SessionManager({ secret }, createDrizzleSessionStore(db))
      const userStore = createMomoiUserStore()
      const passwordStore = createDrizzlePasswordStore(db)
      return {
        sessions,
        password: new PasswordProvider({ userStore, passwordStore }),
        userStore,
        passwordStore,
        linkStore: createDrizzleOidcLinkStore(db),
        credentialStore: createDrizzleWebauthnCredentialStore(db),
      }
    })()
  }
  return bundlePromise
}

export async function getSessions(): Promise<SessionManager> {
  return (await getAuthBundle()).sessions
}

// ---- Cookie 传输 ----

export function isHttps(c: Context): boolean {
  const proto = c.req.header('x-forwarded-proto') || new URL(c.req.url).protocol.replace(':', '')
  return proto === 'https'
}

/** 签发 homura 双 cookie（HttpOnly；HTTPS 自动加 Secure）。 */
export async function setSessionCookies(
  c: Context,
  tokens: { accessToken: string; refreshToken: string },
): Promise<void> {
  const { sessions } = await getAuthBundle()
  const names = sessions.cookies
  const secure = isHttps(c)
  setCookie(c, names.access, tokens.accessToken, {
    httpOnly: true,
    sameSite: 'Lax',
    secure,
    path: '/',
    maxAge: sessions.accessTokenTtlSec,
  })
  setCookie(c, names.refresh, tokens.refreshToken, {
    httpOnly: true,
    sameSite: 'Lax',
    secure,
    path: '/',
    maxAge: sessions.refreshTokenTtlSec,
  })
}

export async function clearSessionCookies(c: Context): Promise<void> {
  const { sessions } = await getAuthBundle()
  const names = sessions.cookies
  const secure = isHttps(c)
  setCookie(c, names.access, '', { httpOnly: true, secure, path: '/', maxAge: 0 })
  setCookie(c, names.refresh, '', { httpOnly: true, secure, path: '/', maxAge: 0 })
}

/** 为已认证用户创建 session 并写 cookie。 */
export async function loginUser(c: Context, user: LocalUser): Promise<void> {
  const { sessions } = await getAuthBundle()
  const tokens = await sessions.createSession({
    sub: user.id,
    nickname: user.nickname ?? undefined,
    avatarUrl: user.avatarUrl ?? undefined,
  })
  await setSessionCookies(c, tokens)
}

// ---- 密码验证 + 旧 PIN 透明迁移 ----

/**
 * 验证 username + secret（密码或旧 PIN）。
 *
 * 规则：
 * - 已有 scrypt 密码记录：只认密码，**不回退 PIN**（防降级）；
 * - 无密码记录、但有 legacy pin_hash 且 PBKDF2 校验通过：把同一个 secret 写成
 *   scrypt 密码（透明迁移），之后永久走 PasswordProvider；
 * - 用户不存在：PasswordProvider 的假哈希路径负责时序均衡。
 */
export async function verifyUserSecret(
  username: string,
  secret: string,
): Promise<LocalUser | null> {
  const { password, userStore, passwordStore } = await getAuthBundle()
  const verified = await password.verify(username, secret)
  if (verified) return verified

  const user = await userStore.findByUsername(username)
  if (!user) return null
  const record = await passwordStore.findByUserId(user.id)
  if (record) return null // 密码存在但错误：不允许回退旧 PIN

  const row = await db
    .select({ pin_hash: users.pin_hash })
    .from(users)
    .where(eq(users.id, user.id))
    .get()
  if (row?.pin_hash && verifyPin(secret, row.pin_hash)) {
    await password.setPassword(user.id, secret)
    return user
  }
  return null
}

// ---- 用户状态更新 ----

export async function touchUserLogin(userId: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000)
  await db.update(users).set({ last_login_at: now }).where(eq(users.id, userId)).run()
}

export async function touchUserActivity(userId: string): Promise<void> {
  const now = Math.floor(Date.now() / 1000)
  await db.update(users).set({ last_active_at: now }).where(eq(users.id, userId)).run()
}

export async function isUserBannedById(userId: string): Promise<boolean> {
  const row = await db
    .select({ banned: users.banned })
    .from(users)
    .where(eq(users.id, userId))
    .get()
  return row?.banned === true
}

// ---- 管理员中间件 ----

/**
 * Admin auth: 依赖全局 sessionMiddleware + momoiIdentityBridge 注入的
 * userId/username；再检查 username 是否在 `ADMIN` 名单（401/403 语义不变）。
 */
export async function adminAuthMiddleware(c: Context, next: Next): Promise<void> {
  if (!c.get('auth') && !STAND_ALONE) {
    throw new ApiError(ErrCode.UNAUTHORIZED)
  }
  if (!c.get('userId')) {
    throw new ApiError(ErrCode.AUTH_INVALID_TOKEN)
  }
  if (!isAdmin(c.get('username') ?? '')) {
    throw new ApiError(ErrCode.AUTH_FORBIDDEN)
  }
  await next()
}

// ---- 身份桥接 ----

interface MomoiIdentity {
  id: string
  username: string
}

let standAloneIdentity: MomoiIdentity | null = null

async function getStandAloneIdentity(): Promise<MomoiIdentity | null> {
  if (standAloneIdentity) return standAloneIdentity
  const row = await db
    .select({ id: users.id, username: users.username })
    .from(users)
    .where(eq(users.username, 'admin'))
    .get()
  standAloneIdentity = row ?? null
  return standAloneIdentity
}

/**
 * homura sessionMiddleware 之后运行：claims.sub（稳定 id）→ 现有路由的 userId/username。
 * 封禁/用户不存在则不注入 → 受保护路由统一 401。
 */
export async function momoiIdentityBridge(c: Context, next: Next): Promise<void> {
  if (STAND_ALONE) {
    const identity = await getStandAloneIdentity()
    if (identity) {
      c.set('userId', identity.id)
      c.set('username', identity.username)
    }
    await next()
    return
  }
  const claims = c.get('auth')
  if (claims) {
    const row = await db
      .select({ id: users.id, username: users.username, banned: users.banned })
      .from(users)
      .where(eq(users.id, claims.sub))
      .get()
    if (row && !row.banned) {
      c.set('userId', row.id)
      c.set('username', row.username)
    }
  }
  await next()
}

let sessionMiddlewarePromise: Promise<MiddlewareHandler> | null = null

/** 缓存 homura sessionMiddleware（secure 按请求判定）。 */
export function getSessionMiddleware(): Promise<MiddlewareHandler> {
  if (!sessionMiddlewarePromise) {
    sessionMiddlewarePromise = getAuthBundle().then(({ sessions }) =>
      homuraSessionMiddleware(sessions, { secure: (c) => isHttps(c) }),
    )
  }
  return sessionMiddlewarePromise
}

declare module 'hono' {
  interface ContextVariableMap {
    userId: string
    username: string
  }
}
