import { Hono } from 'hono'
import type { Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { randomBytes } from 'node:crypto'
import { ErrCode } from '@momoi/shared/errors'
import {
  getAuthBundle,
  isHttps,
  isUserBannedById,
  loginUser,
  touchUserLogin,
} from '../lib/auth.js'
import { ApiError } from '../lib/apiError.js'
import { userAuthMiddleware } from '../middleware/userAuth.js'
import { WebAuthProvider, WebAuthnError } from '@homurajs/auth/webauthn'
import type { LocalUser } from '@homurajs/auth'
import { createMemoryTtlKv } from '@homurajs/core'

/**
 * WebAuthn / FIDO2 薄路由（momoi 错误信封）。
 *
 * 保留 momoi 的 /api/user/webauthn/* 形状；内部用 homura WebAuthProvider：
 * 注册、无用户名登录、多密钥列表/改名/删除。challenge 绑定稳定 HttpOnly cookie。
 *
 * RP 上下文按请求推导（不再用环境变量开关）：
 * - rpId = 访问域名（Host / X-Forwarded-Host，去掉端口）
 * - rpName = 当前注册用户的用户名
 * - origin = 当前站点（X-Forwarded-Proto + Host）；dev / 本机放宽到 localhost 常用端口
 *
 * challenge 存储必须在所有请求间共享，因此 `challengeKv` 是模块级单例——
 * provider 虽按请求新建（rpId/origin 各不相同），但 options 与 verify 必须命中同一份 challenge。
 */
export const webauthnRoute = new Hono()

const BIND_COOKIE = 'momoi_wa_bind'
const BIND_COOKIE_PATH = '/api/user/webauthn'
const BIND_COOKIE_MAX_AGE = 30 * 24 * 3600

const challengeKv = createMemoryTtlKv()

function firstHeaderValue(raw: string | undefined): string {
  return (raw || '').split(',')[0]?.trim().toLowerCase() || ''
}

/** 拆分 Host（兼容 IPv6 字面量 `[::1]:11408`）为 hostname / port。 */
function splitHost(host: string): { hostname: string; port: string } {
  if (host.startsWith('[')) {
    const end = host.indexOf(']')
    if (end !== -1) return { hostname: host.slice(0, end + 1), port: host.slice(end + 2) }
  }
  const idx = host.lastIndexOf(':')
  if (idx === -1) return { hostname: host, port: '' }
  return { hostname: host.slice(0, idx), port: host.slice(idx + 1) }
}

function isLoopbackHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
}

/** rpId = 请求域名（不含端口与协议）。 */
function requestRpId(c: Context): string {
  const host = firstHeaderValue(c.req.header('x-forwarded-host') || c.req.header('host'))
  return splitHost(host).hostname
}

/** 允许的 origin：生产只认当前站点；dev / 本机放宽（Vite 5173 与直连 11408）。 */
function requestOrigins(c: Context): string[] {
  const host = firstHeaderValue(c.req.header('x-forwarded-host') || c.req.header('host'))
  const proto =
    firstHeaderValue(c.req.header('x-forwarded-proto')) ||
    new URL(c.req.url).protocol.replace(':', '')
  const derived = `${proto}://${host}`

  // 生产环境只接受请求自身的 origin，避免任意 Origin 头被采信。
  if (process.env.NODE_ENV === 'production' && !isLoopbackHost(splitHost(host).hostname)) {
    return [derived]
  }

  const origins = new Set<string>([derived])
  for (const name of ['localhost', '127.0.0.1']) {
    for (const port of [5173, 11408]) {
      origins.add(`http://${name}:${port}`)
      origins.add(`https://${name}:${port}`)
    }
  }
  // dev 下 Vite changeOrigin 会把 Host 改写成后端地址，浏览器 origin 只能从请求头取。
  const browserOrigin = (c.req.header('origin') || '').trim()
  if (browserOrigin) origins.add(browserOrigin)
  return [...origins]
}

async function getWebauthn(c: Context, rpName?: string): Promise<WebAuthProvider> {
  const { userStore, credentialStore } = await getAuthBundle()
  const rpId = requestRpId(c) || 'localhost'
  return new WebAuthProvider({
    rpId,
    rpName: rpName || rpId,
    origin: requestOrigins(c),
    credentialStore,
    userStore,
    challengeKv,
    // passkey 无用户名登录要求 discoverable credential
    policy: { residentKey: 'required', userVerification: 'preferred', attestationType: 'none' },
  })
}

function webauthnError(e: unknown, status?: number): ApiError {
  const detail = e instanceof WebAuthnError
    ? e.message
    : e instanceof Error
      ? e.message
      : String(e)
  return new ApiError(ErrCode.WEBAUTHN_FAILED, { detail }, status ? { status } : undefined)
}

function ensureBindCookie(c: Context): string {
  const existing = getCookie(c, BIND_COOKIE)
  if (existing) return existing
  const bind = randomBytes(16).toString('base64url')
  setCookie(c, BIND_COOKIE, bind, {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isHttps(c),
    path: BIND_COOKIE_PATH,
    maxAge: BIND_COOKIE_MAX_AGE,
  })
  return bind
}

function requireUserId(c: Context): string {
  const userId = c.get('userId')
  if (!userId) throw new ApiError(ErrCode.UNAUTHORIZED)
  return userId
}

async function readJson<T>(c: Context): Promise<Partial<T>> {
  return (await c.req.json<T>().catch(() => ({}))) as Partial<T>
}

// ── 注册（需登录）───────────────────────────────────

webauthnRoute.post('/register/options', userAuthMiddleware, async (c) => {
  const userId = requireUserId(c)
  try {
    const { userStore } = await getAuthBundle()
    const user = await userStore.findById(userId)
    // rpName 用注册用户的用户名：同一实例多账号时，系统钥匙串里能区分是谁的密钥。
    const provider = await getWebauthn(c, user?.username ?? undefined)
    return c.json(await provider.generateRegistrationOptions(userId))
  } catch (e) {
    throw webauthnError(e)
  }
})

webauthnRoute.post('/register/verify', userAuthMiddleware, async (c) => {
  const userId = requireUserId(c)
  const body = await readJson<{ response?: unknown; displayName?: string; challengeKey?: string }>(c)
  if (!body.response) throw new ApiError(ErrCode.WEBAUTHN_FAILED, { detail: 'missing response' })
  try {
    const provider = await getWebauthn(c)
    const result = await provider.verifyRegistration(
      userId,
      body.response as never,
      body.displayName,
      body.challengeKey,
    )
    return c.json({ success: true, credential_id: result.id })
  } catch (e) {
    throw webauthnError(e)
  }
})

// ── 登录（匿名；无用户名）────────────────────────────

webauthnRoute.post('/login/options', async (c) => {
  const body = await readJson<{ userId?: string }>(c)
  const binding = ensureBindCookie(c)
  try {
    const provider = await getWebauthn(c)
    const { options, challengeKey } = await provider.generateAuthenticationOptions(body.userId, {
      binding,
    })
    return c.json({ ...options, challengeKey })
  } catch (e) {
    throw webauthnError(e)
  }
})

webauthnRoute.post('/login/verify', async (c) => {
  const body = await readJson<{ response?: unknown; challengeKey?: string; userId?: string }>(c)
  if (!body.response) throw new ApiError(ErrCode.WEBAUTHN_FAILED, { detail: 'missing response' })
  const binding = getCookie(c, BIND_COOKIE)
  if (!binding) throw new ApiError(ErrCode.WEBAUTHN_FAILED, { detail: 'challenge binding missing' })

  let user: LocalUser
  try {
    const provider = await getWebauthn(c)
    user = await provider.verifyAuthentication(body.response as never, body.challengeKey, {
      expectedUserId: body.userId,
      binding,
    })
  } catch (e) {
    throw webauthnError(e, 401)
  }
  if (await isUserBannedById(user.id)) throw new ApiError(ErrCode.USER_DISABLED)
  await touchUserLogin(user.id)
  await loginUser(c, user)
  return c.json({ success: true, user: { username: user.username } })
})

// ── 凭证管理（需登录）────────────────────────────────

webauthnRoute.get('/credentials', userAuthMiddleware, async (c) => {
  const userId = requireUserId(c)
  const provider = await getWebauthn(c)
  const creds = await provider.listCredentials(userId)
  return c.json({
    credentials: creds.map((cred) => ({
      id: cred.id,
      displayName: cred.displayName,
      deviceType: cred.deviceType,
      backedUp: cred.backedUp === 1,
      createdAt: cred.createdAt,
      lastUsedAt: cred.lastUsedAt,
    })),
  })
})

webauthnRoute.post('/credentials/rename', userAuthMiddleware, async (c) => {
  const userId = requireUserId(c)
  const body = await readJson<{ credentialId?: string; displayName?: string }>(c)
  if (!body.credentialId || !body.displayName) {
    throw new ApiError(ErrCode.WEBAUTHN_FAILED, { detail: 'missing fields' })
  }
  try {
    const provider = await getWebauthn(c)
    await provider.renameCredential(userId, body.credentialId, body.displayName)
    return c.json({ success: true })
  } catch (e) {
    throw webauthnError(e)
  }
})

webauthnRoute.post('/credentials/delete', userAuthMiddleware, async (c) => {
  const userId = requireUserId(c)
  const body = await readJson<{ credentialId?: string }>(c)
  if (!body.credentialId) {
    throw new ApiError(ErrCode.WEBAUTHN_FAILED, { detail: 'missing credentialId' })
  }
  const { passwordStore, linkStore } = await getAuthBundle()
  const provider = await getWebauthn(c)

  const creds = await provider.listCredentials(userId)
  if (creds.length === 1 && creds[0]?.id === body.credentialId) {
    const [pw, links] = await Promise.all([
      passwordStore.findByUserId(userId),
      linkStore.findByUserId(userId),
    ])
    if (!pw && links.length === 0) {
      throw new ApiError(ErrCode.WEBAUTHN_LAST_CREDENTIAL)
    }
  }

  try {
    await provider.deleteCredential(userId, body.credentialId)
    return c.json({ success: true })
  } catch (e) {
    throw webauthnError(e)
  }
})
