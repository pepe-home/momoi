import * as React from 'react'
import { cn } from '../../lib/utils'

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => (
    <textarea
      className={cn(
        'flex min-h-[80px] w-full rounded-xl border border-input bg-(--inset-bg) px-3.5 py-2.5 text-sm text-foreground shadow-[inset_0_1px_2px_rgba(20,34,64,0.04)] transition-[border-color,box-shadow,background-color] placeholder:text-muted-foreground/70 hover:border-input focus-visible:border-primary/60 focus-visible:bg-(--inset-hover) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35 disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      ref={ref}
      {...props}
    />
  ),
)
Textarea.displayName = 'Textarea'

export { Textarea }
