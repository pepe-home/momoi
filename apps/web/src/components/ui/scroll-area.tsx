import * as React from 'react'
import * as ScrollAreaPrimitive from '@radix-ui/react-scroll-area'
import { cn } from '../../lib/utils'

/**
 * 滚动容器。
 *
 * Radix 的滚动能力由「是否挂载了 Scrollbar」决定（没挂载时 Viewport 的
 * overflow 是 hidden，整个容器就滚不动），所以这里保留一根不可见、不可交互的
 * 竖条：它蒙层定位、不占宽，也不绘制。原生滚动条在 globals.css 里统一零宽隐藏，
 * 当前滚动位置由 `ScrollIndicator` 叠加层显示——只在用户滚动时出现。
 */
const ScrollArea = React.forwardRef<
  React.ElementRef<typeof ScrollAreaPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof ScrollAreaPrimitive.Root>
>(({ className, children, ...props }, ref) => (
  <ScrollAreaPrimitive.Root ref={ref} className={cn('relative overflow-hidden', className)} {...props}>
    <ScrollAreaPrimitive.Viewport className="h-full w-full rounded-[inherit]">
      {children}
    </ScrollAreaPrimitive.Viewport>
    <ScrollAreaPrimitive.ScrollAreaScrollbar
      orientation="vertical"
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 right-0 flex w-0 touch-none select-none flex-col border-0 p-0 opacity-0"
    >
      <ScrollAreaPrimitive.ScrollAreaThumb className="relative flex-1 rounded-full bg-transparent" />
    </ScrollAreaPrimitive.ScrollAreaScrollbar>
  </ScrollAreaPrimitive.Root>
))
ScrollArea.displayName = ScrollAreaPrimitive.Root.displayName

export { ScrollArea }
