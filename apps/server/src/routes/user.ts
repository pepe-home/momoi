import { Hono } from 'hono'
import type { Context } from 'hono'
import { getCookie } from 'hono/cookie'
import { eq } from 'drizzle-orm'
import { ErrCode } from '@momoi/shared/errors'
import { db, passwords, users } from '../db/index.js'
import { env, isDirectRegistrationOpen, isOidcRegistrationOpen } from '../lib/config.js'
import {
  clearSessionCookies,
  getAuthBundle,
  isAdmin,
  isUserBannedById,
  loginUser,
  setSessionCookies,
  touchUserActivity,
  touchUserLogin,
  verifyUserSecret,
} from '../lib/auth.js'
import { ApiError } from '../lib/apiError.js'
import { userAuthMiddleware } from '../middleware/userAuth.js'
import { getClientIp, checkIpBlocked, recordPinFailure, clearPinFailures } from '../lib/rateLimiter.js'
import { getMyQuota } from '../lib/quota.js'

export const userRoute = new Hono()

const MIN_PASSWORD_LENGTH = 8

function getUsername(c: Context): string {
  const raw = c.req.query('username') ?? c.req.header('x-user') ?? ''
  try { return decodeURIComponent(raw) } catch { return raw }
}

function bodySecret(body: { password?: unknown; pin?: unknown }): string {
  if (typeof body.password === 'string') return body.password
  if (typeof body.pin === 'string') return body.pin
  return ''
}

/** 兼容旧名：路由内部仍用它更新 last_active_at。 */
export async function trackUserActivity(userId: string): Promise<void> {
  await touchUserActivity(userId)
}

// Current user info — used by the client to detect admin status
userRoute.get('/me', userAuthMiddleware, async (c) => {
  const userId = c.get('userId')
  const row = await db.select().from(users).where(eq(users.id, userId)).get()
  if (!row) throw new ApiError(ErrCode.USER_DISABLED)
  const quota = await getMyQuota(userId)
  return c.json({
    username: row.username,
    is_admin: isAdmin(row.username),
    quota,
    webauthn_enabled: Boolean(env.WEBAUTHN_RP_ID && env.WEBAUTHN_ORIGIN.length > 0),
  })
})

// Public: which login methods are available (login screen passkey button)
userRoute.get('/methods', (c) => {
  return c.json({
    password: true,
    webauthn: Boolean(env.WEBAUTHN_RP_ID && env.WEBAUTHN_ORIGIN.length > 0),
  })
})

// Refresh — rotate the session pair from the HttpOnly refresh cookie.
userRoute.post('/refresh', async (c) => {
  const { sessions } = await getAuthBundle()
  const refreshToken = getCookie(c, sessions.cookies.refresh)
  if (!refreshToken) throw new ApiError(ErrCode.UNAUTHORIZED)
  const rotated = await sessions.refresh(refreshToken)
  if (!rotated) throw new ApiError(ErrCode.AUTH_INVALID_TOKEN)
  await setSessionCookies(c, rotated)
  return c.json({ success: true })
})

// Logout — revoke current session family + clear both cookies.
userRoute.post('/logout', async (c) => {
  const { sessions } = await getAuthBundle()
  const claims = c.get('auth')
  if (claims?.sid) await sessions.revokeSession(claims.sid)
  await clearSessionCookies(c)
  return c.json({ success: true })
})

// Check whether the user has set a password (legacy pin_hash counts as migratable)
userRoute.get('/status', async (c) => {
  const username = getUsername(c)
  if (!username) throw new ApiError(ErrCode.USER_NAME_REQUIRED)
  const row = await db.select().from(users).where(eq(users.username, username)).get()
  let hasPassword = false
  if (row) {
    const pw = await db
      .select({ userId: passwords.userId })
      .from(passwords)
      .where(eq(passwords.userId, row.id))
      .get()
    hasPassword = Boolean(pw)
  }
  const [directOpen, oidcOpen] = await Promise.all([isDirectRegistrationOpen(), isOidcRegistrationOpen()])
  return c.json({
    has_password: hasPassword || Boolean(row?.pin_hash),
    // 旧字段：前端/旧客户端仍可读；语义等价于「有可登录凭据」
    has_pin: Boolean(row?.pin_hash),
    direct_registration_open: directOpen,
    oidc_registration_open: oidcOpen,
  })
})

// Verify password (legacy PIN is transparently migrated on first success)
userRoute.post('/verify', async (c) => {
  const body = (await c.req.json<{ username?: string; password?: string; pin?: string }>().catch(() => ({}))) as {
    username?: string
    password?: string
    pin?: string
  }
  const loginName = body.username?.trim() || getUsername(c)
  const secret = bodySecret(body)
  if (!loginName) throw new ApiError(ErrCode.USER_NAME_REQUIRED)
  if (!secret) throw new ApiError(ErrCode.USER_PASSWORD_FORMAT)

  const ip = getClientIp(c)
  const blocked = checkIpBlocked(ip)
  if (blocked) throw new ApiError(ErrCode.USER_RATE_LIMITED, { seconds: blocked.seconds })

  const user = await verifyUserSecret(loginName, secret)
  if (!user) {
    recordPinFailure(ip)
    throw new ApiError(ErrCode.AUTH_INVALID_PASSWORD)
  }
  if (await isUserBannedById(user.id)) {
    throw new ApiError(ErrCode.USER_DISABLED)
  }

  clearPinFailures(ip)
  await touchUserLogin(user.id)
  await loginUser(c, user)
  return c.json({ success: true, user: { username: user.username } })
})

// Register (direct registration gate). `/set-pin` kept as a legacy alias.
async function registerHandler(c: Context) {
  const body = (await c.req.json<{ username?: string; password?: string; pin?: string }>().catch(() => ({}))) as {
    username?: string
    password?: string
    pin?: string
  }
  const username = body.username?.trim()
  const secret = bodySecret(body)
  if (!username || !secret) throw new ApiError(ErrCode.USER_PASSWORD_FORMAT)
  if (secret.length < MIN_PASSWORD_LENGTH) throw new ApiError(ErrCode.USER_PASSWORD_FORMAT)

  const { password, userStore } = await getAuthBundle()
  const existing = await db.select().from(users).where(eq(users.username, username)).get()

  if (!existing) {
    const registrationOpen = await isDirectRegistrationOpen()
    if (!registrationOpen) throw new ApiError(ErrCode.USER_REGISTRATION_CLOSED)
    const user = await userStore.create({ username })
    await password.setPassword(user.id, secret)
    await touchUserLogin(user.id)
    await loginUser(c, user)
    return c.json({ success: true, user: { username: user.username } })
  }

  // 已存在：只有「无任何凭据」的占位行才允许补设密码
  const pw = await db
    .select({ userId: passwords.userId })
    .from(passwords)
    .where(eq(passwords.userId, existing.id))
    .get()
  if (pw || existing.pin_hash) throw new ApiError(ErrCode.USER_PASSWORD_ALREADY_SET)
  if (existing.banned) throw new ApiError(ErrCode.USER_DISABLED)
  if (!(await isDirectRegistrationOpen())) throw new ApiError(ErrCode.USER_REGISTRATION_CLOSED)

  const now = Math.floor(Date.now() / 1000)
  await db.update(users).set({ last_login_at: now }).where(eq(users.id, existing.id)).run()
  await password.setPassword(existing.id, secret)
  const user = await userStore.findById(existing.id)
  if (!user) throw new ApiError(ErrCode.USER_DISABLED)
  await loginUser(c, user)
  return c.json({ success: true, user: { username: user.username } })
}

userRoute.post('/register', registerHandler)
userRoute.post('/set-pin', registerHandler)

// Change password (legacy PIN accepted as old secret)
async function changePasswordHandler(c: Context) {
  const userId = c.get('userId') as string
  const body = (await c.req
    .json<{ oldPassword?: string; old_pin?: string; newPassword?: string; new_pin?: string }>()
    .catch(() => ({}))) as {
    oldPassword?: string
    old_pin?: string
    newPassword?: string
    new_pin?: string
  }
  const oldSecret = body.oldPassword ?? body.old_pin ?? ''
  const newSecret = body.newPassword ?? body.new_pin ?? ''
  if (!oldSecret || !newSecret) throw new ApiError(ErrCode.USER_PASSWORD_FORMAT)
  if (newSecret.length < MIN_PASSWORD_LENGTH) throw new ApiError(ErrCode.USER_PASSWORD_FORMAT)

  const { password, userStore, sessions } = await getAuthBundle()
  const user = await userStore.findById(userId)
  if (!user?.username) throw new ApiError(ErrCode.USER_DISABLED)

  const verified = await verifyUserSecret(user.username, oldSecret)
  if (!verified) throw new ApiError(ErrCode.AUTH_INVALID_CURRENT_PASSWORD)

  await password.setPassword(userId, newSecret)
  // 改密后吊销该用户所有 refresh token，并给当前会话重新签发。
  await sessions.revokeUser(userId)
  await loginUser(c, user)
  return c.json({ success: true })
}

userRoute.post('/change-password', changePasswordHandler)
userRoute.post('/change-pin', changePasswordHandler)

// ---- Rename user（username 仅展示；id 稳定，无需级联/重登）----

userRoute.post('/rename', userAuthMiddleware, async (c) => {
  const userId = c.get('userId')
  const { new_username } = await c.req.json<{ new_username: string }>()
  if (!new_username || !new_username.trim()) throw new ApiError(ErrCode.USER_RENAME_REQUIRED)
  const newName = new_username.trim()
  const current = await db.select().from(users).where(eq(users.id, userId)).get()
  if (!current) throw new ApiError(ErrCode.USER_DISABLED)
  if (newName === current.username) throw new ApiError(ErrCode.USER_RENAME_SAME)

  const conflict = await db.select().from(users).where(eq(users.username, newName)).get()
  if (conflict) throw new ApiError(ErrCode.USER_NAME_TAKEN)

  const now = Math.floor(Date.now() / 1000)
  await db.update(users).set({ username: newName, last_login_at: now }).where(eq(users.id, userId)).run()
  return c.json({ username: newName })
})

// ---- OIDC bindings (linked accounts) ----

userRoute.get('/oidc-bindings', userAuthMiddleware, async (c) => {
  const userId = c.get('userId')
  const { linkStore } = await getAuthBundle()
  const links = await linkStore.findByUserId(userId)
  return c.json({
    bindings: links.map((l) => ({ id: l.id, provider_id: l.provider, created_at: l.createdAt })),
  })
})

userRoute.delete('/oidc-bindings/:id', userAuthMiddleware, async (c) => {
  const userId = c.get('userId')
  const bindingId = c.req.param('id')
  if (!bindingId) throw new ApiError(ErrCode.USER_BINDING_NOT_FOUND)
  const { linkStore, passwordStore, credentialStore } = await getAuthBundle()

  const links = await linkStore.findByUserId(userId)
  const binding = links.find((l) => l.id === bindingId)
  if (!binding) throw new ApiError(ErrCode.USER_BINDING_NOT_FOUND)

  // Ensure at least one login method remains (password / other OIDC / passkey)
  const [pw, creds] = await Promise.all([
    passwordStore.findByUserId(userId),
    credentialStore.findByUserId(userId),
  ])
  const others = links.filter((l) => l.id !== bindingId)
  if (!pw && creds.length === 0 && others.length === 0) {
    throw new ApiError(ErrCode.USER_CANNOT_REMOVE_ONLY_LOGIN)
  }

  await linkStore.delete(bindingId)
  return c.json({ success: true })
})
