/**
 * 由用户名派生的头像。
 *
 * 规则：取首个字符（CJK 一个字、拉丁一个字母），色相由名字哈希决定——
 * 同一个名字永远同一色相，不同名字尽量拉开。
 * 配色是鲜艳浅底 + 饱满深字（同色相）：hsl(H 78% 84%) 底、hsl(H 88% 30%) 字，
 * 底偏浅但饱和度高，字饱和度更高、亮度更低，种子色相在字上清晰可辨。
 * 亮暗模式下都保持足够对比，也不会像深底那样在黑底上糊成一团。
 * 返回的键名是 CSS 属性（background / color），直接展开进 inline style；
 * 颜色全是字面值，不引用主题 CSS 变量，因此不随亮/暗主题变动。
 */

/** 稳定的字符串哈希（FNV-1a 32 位）：同名字跨会话同色相 */
export function nameHash(name: string): number {
  let h = 0x811c9dc5
  for (const ch of name) {
    h ^= ch.codePointAt(0) ?? 0
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** 首字符：按字素取第一个，避免把代理对拆开（emoji、部分汉字扩展区）。原样返回，不转大写。 */
export function nameInitial(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return '?'
  const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  for (const { segment } of seg.segment(trimmed)) return segment
  return trimmed.charAt(0)
}

/** 头像配色：鲜艳浅底 + 同色相饱和深字。键名直接是 CSS 属性，可直接展开进 style */
export function avatarColor(name: string): { background: string; color: string } {
  const hue = nameHash(name) % 360
  // 底保持高饱和的浅色调；字用更饱和、更深的一档，让种子色相一眼可辨
  return {
    background: `hsl(${hue} 78% 84%)`,
    color: `hsl(${hue} 88% 30%)`,
  }
}