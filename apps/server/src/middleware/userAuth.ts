import type { Context, Next } from 'hono'
import { getCookie } from 'hono/cookie'
import { ErrCode } from '@momoi/shared/errors'
import { STAND_ALONE } from '../lib/standalone.js'
import { getAuthBundle } from '../lib/auth.js'
import { ApiError } from '../lib/apiError.js'

/**
 * User auth middleware.
 *
 * 真正的验签/续期在全局 sessionMiddleware（homura）里完成；momoiIdentityBridge
 * 已把 claims.sub（稳定 user id）注入 `userId`/`username`，并逐请求检查封禁。
 * 这里只做「有没有身份」的 401 判定，保持既有错误码契约：
 *   - 完全没带 cookie/token → UNAUTHORIZED
 *   - 带了 token 但无效/被封禁/用户不存在 → AUTH_INVALID_TOKEN
 *
 * Stand-alone 模式：identity 是固定 'admin' 用户；bridge 注入其稳定 id。
 */
export async function userAuthMiddleware(c: Context, next: Next) {
  if (!STAND_ALONE && !c.get('auth')) {
    const { sessions } = await getAuthBundle()
    const hasToken = Boolean(
      getCookie(c, sessions.cookies.access) ||
        getCookie(c, sessions.cookies.refresh) ||
        c.req.header('authorization'),
    )
    throw new ApiError(hasToken ? ErrCode.AUTH_INVALID_TOKEN : ErrCode.UNAUTHORIZED)
  }
  if (!c.get('userId')) {
    throw new ApiError(ErrCode.AUTH_INVALID_TOKEN)
  }
  await next()
}
