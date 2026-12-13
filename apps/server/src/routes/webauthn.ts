import { Hono } from 'hono'
import type { Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { randomBytes } from 'node:crypto'
import { ErrCode } from '@momoi/shared/errors'
import { env } from '../lib/config.js'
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
 */
export const webauthnRoute = new Hono()

const BIND_COOKIE = 'momoi_wa_bind'
const BIND_COOKIE_PATH = '/api/user/webauthn'
const BIND_COOKIE_MAX_AGE = 30 * 24 * 3600

let providerPromise: Promise<WebAuthProvider> | null = null

function getWebauthn(): Promise<WebAuthProvider> {
  if (!providerPromise) {
    providerPromise = getAuthBundle().then(({ userStore, credentialStore }) =>
      new WebAuthProvider({
        rpId: env.WEBAUTHN_RP_ID,
        rpName: env.WEBAUTHN_RP_NAME || env.WEBAUTHN_RP_ID,
        origin: env.WEBAUTHN_ORIGIN,
        credentialStore,
        userStore,
        challengeKv: createMemoryTtlKv(),
        // passkey 无用户名登录要求 discoverable credential
        policy: { residentKey: 'required', userVerification: 'preferred', attestationType: 'none' },
      }),
    )
  }
  return providerPromise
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
    const provider = await getWebauthn()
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
    const provider = await getWebauthn()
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
    const provider = await getWebauthn()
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
    const provider = await getWebauthn()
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
  const provider = await getWebauthn()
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
    const provider = await getWebauthn()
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
  const provider = await getWebauthn()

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
