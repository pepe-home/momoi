import { Hono } from 'hono'
import type { Context } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { randomBytes } from 'node:crypto'
import { ErrCode, type ErrParams } from '@momoi/shared/errors'
import type { OidcProvider } from '@momoi/shared/types'
import { env, getConfig, isOidcRegistrationOpen } from '../lib/config.js'
import {
  getAuthBundle,
  isHttps,
  isUserBannedById,
  loginUser,
  touchUserLogin,
  verifyUserSecret,
} from '../lib/auth.js'
import { ApiError } from '../lib/apiError.js'
import { resolveEndpoints, type ResolvedEndpoints } from '../lib/oidc-discovery.js'
import { OidcClient, OidcError } from '@homurajs/auth'
import { createMemoryTtlKv } from '@homurajs/core'

export const oidcRoute = new Hono()

const COOKIE_PATH = '/api/oidc'
const PROVIDER_COOKIE = 'momoi_oidc_provider'
const ORIGIN_COOKIE = 'momoi_oidc_origin'
const COOKIE_MAX_AGE = 600

/** OIDC state（一次性消费）与注册 pending 票据共用内存 TtlKv（单实例部署）。 */
const stateKv = createMemoryTtlKv()
const pendingKv = createMemoryTtlKv()
const PENDING_TTL_MS = 10 * 60_000

function cookieOptions(c: Context) {
  return {
    httpOnly: true,
    sameSite: 'Lax' as const,
    secure: isHttps(c),
    path: COOKIE_PATH,
    maxAge: COOKIE_MAX_AGE,
  }
}

function headerOrigin(c: Context): string | null {
  const raw = c.req.header('origin') || c.req.header('referer')
  if (!raw) return null
  try {
    return new URL(raw).origin
  } catch {
    return null
  }
}

/** 浏览器侧 SPA origin：APP_ORIGIN 白名单优先，否则 Origin/Referer，最后请求 origin。 */
function resolveSpaOrigin(c: Context): string {
  const header = headerOrigin(c)
  if (env.APP_ORIGIN.length > 0) {
    if (header && env.APP_ORIGIN.includes(header)) return header
    return env.APP_ORIGIN[0]!
  }
  return header || new URL(c.req.url).origin
}

/** 只接受同源绝对 URL 或 `/` 开头路径，防开放重定向。 */
function safeReturnTo(raw: string | undefined, spaOrigin: string): string {
  if (!raw) return '/'
  if (raw.startsWith('/')) return raw
  try {
    const u = new URL(raw)
    return u.origin === spaOrigin ? u.toString() : '/'
  } catch {
    return '/'
  }
}

function cleanupCookies(c: Context): void {
  deleteCookie(c, PROVIDER_COOKIE, { path: COOKIE_PATH })
  deleteCookie(c, ORIGIN_COOKIE, { path: COOKIE_PATH })
}

/**
 * 回调失败统一出口：清理临时 cookie 后 302 回 SPA。
 * 错误码经 ?oidc_error_code=<CODE> 传递；params.detail 存在时追加 oidc_error_detail。
 */
function fail(c: Context, code: ErrCode, params?: ErrParams): Response {
  const savedOrigin = getCookie(c, ORIGIN_COOKIE)
  const spaOrigin = savedOrigin || new URL(c.req.url).origin
  cleanupCookies(c)
  const url = new URL('/', spaOrigin)
  url.searchParams.set('oidc_error_code', code)
  if (params?.detail !== undefined) url.searchParams.set('oidc_error_detail', String(params.detail))
  return c.redirect(url.toString())
}

/** discovery 失败 / issuer 不一致统一转成 PROVIDER_ERROR。 */
async function resolveOrFail(c: Context, provider: OidcProvider): Promise<ResolvedEndpoints | Response> {
  try {
    return await resolveEndpoints(provider)
  } catch (err) {
    console.error('[oidc] resolve endpoints failed:', err)
    return fail(c, ErrCode.OIDC_PROVIDER_ERROR, {
      detail: err instanceof Error ? err.message : 'discovery failed',
    })
  }
}

/** 确保 scope 含 openid —— OIDC 硬性要求，管理员没写也补上 */
function scopesOf(provider: OidcProvider): string[] {
  const list = (provider.scopes ?? '').split(/\s+/).filter(Boolean)
  if (!list.includes('openid')) list.unshift('openid')
  return list
}

function makeClient(provider: OidcProvider, endpoints: ResolvedEndpoints, redirectUri: string): OidcClient {
  return new OidcClient({
    clientId: provider.client_id,
    clientSecret: provider.client_secret,
    redirectUri,
    scopes: scopesOf(provider),
    issuer: provider.issuer,
    endpoints: {
      authorizeUrl: endpoints.authorization_endpoint,
      tokenUrl: endpoints.token_endpoint,
      userinfoUrl: endpoints.userinfo_endpoint ?? '',
    },
    stateKv,
    signingAlgs: endpoints.signingAlgs,
    jwksUri: endpoints.jwks_uri ?? undefined,
    // 保留 momoi 旧行为：非标 provider 可无 id_token / 无 userinfo
    requireIdToken: false,
    requireUserinfo: false,
    tokenEndpointAuthMethod:
      endpoints.tokenAuthMethods.length > 0 &&
      !endpoints.tokenAuthMethods.includes('client_secret_post') &&
      endpoints.tokenAuthMethods.includes('client_secret_basic')
        ? 'basic'
        : 'post',
    mapUser: (raw) => {
      const u = raw as { sub?: unknown; name?: unknown; picture?: unknown; email?: unknown }
      if (typeof u.sub !== 'string' || !u.sub) throw new Error('missing sub')
      return {
        sub: u.sub,
        nickname: typeof u.name === 'string' ? u.name : undefined,
        avatarUrl: typeof u.picture === 'string' && u.picture ? u.picture : undefined,
      }
    },
  })
}

function mapOidcError(e: OidcError): ErrCode {
  switch (e.code) {
    case 'invalid_state': return ErrCode.OIDC_INVALID_STATE
    case 'missing_code': return ErrCode.OIDC_NO_AUTH_CODE
    case 'token_failed': return ErrCode.OIDC_TOKEN_EXCHANGE_FAILED
    case 'userinfo_failed': return ErrCode.OIDC_PROVIDER_ERROR
    case 'missing_id_token':
    case 'id_token_invalid':
    case 'sub_mismatch':
      return ErrCode.OIDC_ID_TOKEN_INVALID
    case 'map_failed': return ErrCode.OIDC_PROVIDER_ERROR
  }
}

oidcRoute.get('/providers', async (c) => {
  const config = await getConfig()
  return c.json({ providers: config.oidc_providers.map((p) => ({ id: p.id, name: p.name })) })
})

oidcRoute.get('/:providerId/login', async (c) => {
  const providerId = c.req.param('providerId')
  const config = await getConfig()
  const provider = config.oidc_providers.find((p) => p.id === providerId)
  if (!provider) throw new ApiError(ErrCode.OIDC_UNKNOWN_PROVIDER)

  const spaOrigin = resolveSpaOrigin(c)
  const redirectUri = `${spaOrigin}${COOKIE_PATH}/callback`
  const endpoints = await resolveOrFail(c, provider)
  if (endpoints instanceof Response) return endpoints

  const client = makeClient(provider, endpoints, redirectUri)
  const returnTo = safeReturnTo(c.req.query('returnTo'), spaOrigin)
  const url = await client.authorizeUrl(returnTo)

  setCookie(c, PROVIDER_COOKIE, providerId, cookieOptions(c))
  setCookie(c, ORIGIN_COOKIE, spaOrigin, cookieOptions(c))
  return c.redirect(url)
})

oidcRoute.get('/callback', async (c) => {
  const code = c.req.query('code')
  const state = c.req.query('state')
  const error = c.req.query('error')
  const providerId = getCookie(c, PROVIDER_COOKIE) || null
  const savedOrigin = getCookie(c, ORIGIN_COOKIE) || null
  const spaOrigin = savedOrigin || new URL(c.req.url).origin

  if (error) {
    return fail(c, ErrCode.OIDC_PROVIDER_ERROR, { detail: error })
  }
  if (!state) {
    return fail(c, ErrCode.OIDC_INVALID_STATE)
  }
  if (!code) {
    return fail(c, ErrCode.OIDC_NO_AUTH_CODE)
  }
  if (!providerId) {
    return fail(c, ErrCode.OIDC_UNKNOWN_PROVIDER)
  }

  const config = await getConfig()
  const provider = config.oidc_providers.find((p) => p.id === providerId)
  if (!provider) {
    return fail(c, ErrCode.OIDC_UNKNOWN_PROVIDER)
  }

  const endpoints = await resolveOrFail(c, provider)
  if (endpoints instanceof Response) return endpoints
  const redirectUri = `${spaOrigin}${COOKIE_PATH}/callback`
  const client = makeClient(provider, endpoints, redirectUri)

  try {
    const { user: idpUser, returnTo } = await client.callback({ code, state })
    const { linkStore, userStore } = await getAuthBundle()

    // 1) 已有绑定 → 直接登录
    const link = await linkStore.findByProvider(providerId, idpUser.sub)
    if (link) {
      const user = await userStore.findById(link.userId)
      if (!user) return fail(c, ErrCode.OIDC_LINKED_USER_NOT_FOUND)
      if (await isUserBannedById(user.id)) return fail(c, ErrCode.USER_DISABLED)
      await touchUserLogin(user.id)
      await loginUser(c, user)
      cleanupCookies(c)
      return c.redirect(returnTo)
    }

    // 2) 当前已登录 → 自动绑定到当前账户（稳定 id）
    const currentUserId = c.get('userId')
    if (currentUserId) {
      try {
        await linkStore.create({
          userId: currentUserId,
          provider: providerId,
          providerSub: idpUser.sub,
          rawProfile: null,
        })
      } catch {
        return fail(c, ErrCode.OIDC_ALREADY_LINKED)
      }
      const user = await userStore.findById(currentUserId)
      if (!user) return fail(c, ErrCode.USER_DISABLED)
      await touchUserLogin(user.id)
      cleanupCookies(c)
      return c.redirect(returnTo)
    }

    // 3) 新用户 → 注册页（开启）或错误
    if (!(await isOidcRegistrationOpen())) {
      return fail(c, ErrCode.OIDC_REGISTRATION_CLOSED)
    }
    const token = randomBytes(24).toString('base64url')
    await pendingKv.set(
      token,
      JSON.stringify({
        providerId,
        providerSub: idpUser.sub,
        name: idpUser.nickname ?? null,
        picture: idpUser.avatarUrl ?? null,
        returnTo,
      }),
      PENDING_TTL_MS,
    )
    const url = new URL('/', spaOrigin)
    url.searchParams.set('oidc_register', token)
    cleanupCookies(c)
    return c.redirect(url.toString())
  } catch (err) {
    if (err instanceof OidcError) {
      return fail(c, mapOidcError(err), { detail: err.message })
    }
    console.error('[oidc] callback failed:', err)
    return fail(c, ErrCode.OIDC_PROVIDER_ERROR, {
      detail: err instanceof Error ? err.message : 'Unknown error',
    })
  }
})

// POST /api/oidc/register — 消费一次性 pending 票据，绑定已有账户或创建新账户
oidcRoute.post('/register', async (c) => {
  const body = (await c.req
    .json<{
      token?: string
      action?: 'link' | 'create'
      username?: string
      password?: string
      pin?: string
    }>()
    .catch(() => ({}))) as {
    token?: string
    action?: 'link' | 'create'
    username?: string
    password?: string
    pin?: string
  }
  const { token, action } = body
  const username = body.username?.trim()
  const secret = body.password ?? body.pin ?? ''
  if (!token || !action || !username || !secret) throw new ApiError(ErrCode.OIDC_MISSING_FIELDS)
  if (secret.length < 8) throw new ApiError(ErrCode.USER_PASSWORD_FORMAT)

  const raw = await pendingKv.take(token)
  if (!raw) throw new ApiError(ErrCode.OIDC_INVALID_PENDING)
  const pending = JSON.parse(raw) as {
    providerId: string
    providerSub: string
    name: string | null
    picture: string | null
    returnTo: string
  }

  const { linkStore, userStore, password } = await getAuthBundle()
  const existingLink = await linkStore.findByProvider(pending.providerId, pending.providerSub)
  if (existingLink) throw new ApiError(ErrCode.OIDC_ALREADY_LINKED)

  if (action === 'link') {
    const user = await verifyUserSecret(username, secret)
    if (!user) {
      // 允许用户重试：票据放回
      await pendingKv.set(token, raw, PENDING_TTL_MS)
      throw new ApiError(ErrCode.AUTH_INVALID_PASSWORD)
    }
    if (await isUserBannedById(user.id)) throw new ApiError(ErrCode.USER_DISABLED)
    await linkStore.create({
      userId: user.id,
      provider: pending.providerId,
      providerSub: pending.providerSub,
      rawProfile: null,
    })
    await touchUserLogin(user.id)
    await loginUser(c, user)
    return c.json({ username: user.username })
  }

  // create
  if (!(await isOidcRegistrationOpen())) throw new ApiError(ErrCode.OIDC_REGISTRATION_CLOSED)
  const conflict = await userStore.findByUsername(username)
  if (conflict) {
    await pendingKv.set(token, raw, PENDING_TTL_MS)
    throw new ApiError(ErrCode.USER_NAME_TAKEN)
  }
  const user = await userStore.create({ username })
  await password.setPassword(user.id, secret)
  await linkStore.create({
    userId: user.id,
    provider: pending.providerId,
    providerSub: pending.providerSub,
    rawProfile: null,
  })
  await touchUserLogin(user.id)
  await loginUser(c, user)
  return c.json({ username: user.username })
})
