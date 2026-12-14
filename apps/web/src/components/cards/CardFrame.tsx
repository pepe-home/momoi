import type { ReactNode } from 'react'

/**
 * 卡片统一外壳：圆角边框卡 + 可选标题。
 * 样式与消息气泡同族（面板内的次级材质面），宽度止于 2xl——
 * 卡片比文本气泡更宽，但不占满整个消息列。
 */
export function CardFrame({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="inset-surface my-2 w-full max-w-2xl rounded-2xl text-card-foreground">
      {title && (
        <div className="px-4 pt-3 text-sm font-semibold leading-tight truncate">{title}</div>
      )}
      <div className={title ? 'p-4 pt-3' : 'p-4'}>{children}</div>
    </div>
  )
}
