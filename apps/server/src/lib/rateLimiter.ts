/**
 * 内存级 IP 速率限制器 — 仅用于 PIN 登录
 *
 * 规则：同一 IP 连续 5 次 PIN 错误 → 封禁 5 分钟
 * 状态仅存于内存，重启服务即全部清除
 */

interface IpEntry {
  failures: number
  blockedUntil: number | null // epoch ms, null = 未封禁但已有失败记录
  lastAttempt: number // epoch ms, 最近一次尝试时间
}

const MAX_FAILURES = 5
const BLOCK_DURATION_MS = 5 * 60 * 1000 // 5 分钟

const ipMap = new Map<string, IpEntry>()

// 定时清理过期条目（每分钟跑一次，防止内存泄漏）。
// 清理条件：(1) 已封禁且封禁期已过；(2) 未封禁但 10 分钟内无活动（扫描器残留）。
const CLEANUP_INTERVAL_MS = 60_000
const IDLE_TTL_MS = 10 * 60_000
setInterval(() => {
  const now = Date.now()
  for (const [ip, entry] of ipMap) {
    if (entry.blockedUntil !== null && entry.blockedUntil <= now) {
      ipMap.delete(ip)
    } else if (entry.blockedUntil === null && now - entry.lastAttempt > IDLE_TTL_MS) {
      ipMap.delete(ip)
    }
  }
}, CLEANUP_INTERVAL_MS)

/**
 * 从请求中提取客户端 IP
 */
export function getClientIp(c: any): string {
  // 优先取反向代理转发的真实 IP
  const forwarded = c.req.header('x-forwarded-for')
  if (forwarded) {
    return forwarded.split(',')[0].trim()
  }
  // 兜底：Node.js raw request 的 socket 地址
  try {
    const raw = c.req.raw as Request & { socket?: { remoteAddress?: string } }
    if (raw?.socket?.remoteAddress) {
      return raw.socket.remoteAddress
    }
  } catch {
    // ignore
  }
  return '127.0.0.1'
}

/**
 * 是否为本地/内网来源。
 *
 * 本地请求（loopback / RFC1918 / IPv6 ULA / link-local）不做限流，方便本机与内网调试。
 * ⚠ 反向代理必须正确设置 X-Forwarded-For：否则所有请求都会被识别为代理自身地址
 *   （通常是 127.0.0.1），从而整体跳过限流。直连暴露时 XFF 也可被伪造。
 */
export function isLocalIp(ip: string): boolean {
  if (!ip) return false
  let addr = ip.trim().toLowerCase()

  // [::1]:port / [fe80::1%eth0]
  if (addr.startsWith('[')) {
    const end = addr.indexOf(']')
    if (end > 0) addr = addr.slice(1, end)
  }
  if (addr.includes('%')) addr = addr.split('%')[0]!
  // 127.0.0.1:1234
  if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(addr)) addr = addr.slice(0, addr.lastIndexOf(':'))
  // IPv4-mapped IPv6
  if (addr.startsWith('::ffff:')) addr = addr.slice(7)

  if (addr === 'localhost' || addr === '::' || addr === '::1') return true

  const parts = addr.split('.')
  if (parts.length === 4) {
    const nums = parts.map(Number)
    if (nums.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
      const [a, b] = nums
      if (a === 0 || a === 10 || a === 127) return true
      if (a === 172 && b! >= 16 && b! <= 31) return true
      if (a === 192 && b === 168) return true
      if (a === 169 && b === 254) return true // link-local
    }
  }

  // IPv6 ULA fc00::/7 与 link-local fe80::/10
  if (addr.startsWith('fc') || addr.startsWith('fd')) return true
  if (/^fe[89ab]/.test(addr)) return true

  return false
}

/**
 * 检查 IP 是否处于封禁状态。
 * 返回 null 表示放行；返回 { seconds } 表示封禁中（seconds = 剩余秒数），
 * 由调用方据此抛出 USER_RATE_LIMITED。
 */
export function checkIpBlocked(ip: string): { seconds: number } | null {
  if (isLocalIp(ip)) return null
  const entry = ipMap.get(ip)
  if (!entry) return null

  if (entry.blockedUntil === null) return null

  const now = Date.now()
  if (now >= entry.blockedUntil) {
    // 封禁已过期，清理
    ipMap.delete(ip)
    return null
  }

  const remaining = Math.ceil((entry.blockedUntil - now) / 1000)
  return { seconds: remaining }
}

/**
 * 记录一次 PIN 验证失败。
 * 若达到阈值则封禁该 IP。
 */
export function recordPinFailure(ip: string): void {
  if (isLocalIp(ip)) return
  const entry = ipMap.get(ip)
  if (!entry) {
    ipMap.set(ip, { failures: 1, blockedUntil: null, lastAttempt: Date.now() })
    return
  }

  // 已封禁中不再累加
  if (entry.blockedUntil !== null && entry.blockedUntil > Date.now()) {
    return
  }

  entry.failures += 1
  entry.lastAttempt = Date.now()

  if (entry.failures >= MAX_FAILURES) {
    entry.blockedUntil = Date.now() + BLOCK_DURATION_MS
  }
}

/**
 * PIN 验证成功后清除该 IP 的失败记录
 */
export function clearPinFailures(ip: string): void {
  ipMap.delete(ip)
}