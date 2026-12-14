import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'

/**
 * 面板内控件。整页的「主角控件」用 liquid-glass 的真实玻璃（GlassButton /
 * GlassButtonGroup / GlassActionButton）；对话框、表单、列表行里的次级动作
 * 用这一套无引擎的材质按钮——玻璃只叠在有纵深的地方，不在磨砂面板上再套一层磨砂。
 */
const buttonVariants = cva(
  'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full text-sm font-medium transition-[background-color,color,box-shadow,transform] duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-45',
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-[0_12px_28px_-14px_hsl(var(--primary)/0.95)] hover:brightness-110',
        destructive:
          'bg-destructive text-destructive-foreground shadow-[0_12px_28px_-14px_hsl(var(--destructive)/0.9)] hover:brightness-110',
        outline: 'chrome text-foreground hover:bg-(--inset-hover)',
        secondary: 'inset-surface text-foreground hover:bg-(--inset-hover)',
        ghost: 'text-muted-foreground hover:bg-(--inset-hover) hover:text-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-10 px-4',
        sm: 'h-8 px-3 text-xs',
        lg: 'h-12 px-6',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
)

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button'
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
  },
)
Button.displayName = 'Button'

export { Button, buttonVariants }
