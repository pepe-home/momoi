import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { Button } from '../ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'
import { cn } from '../../lib/utils'

/**
 * 带 tab 的页面式对话框：文档 / 记忆 / 设置共用外壳。
 *
 * 左侧竖排 tab 给出分区与当前位置，右侧是单一内容区——
 * 比横向 tab 更适合长内容与窄屏（横向 tab 会在手机上溢出）。
 * 关闭方式遵循 DialogContent 的约定：显式按钮，本壳只提供关闭图标。
 */
export interface TabbedDialogTab {
  value: string
  label: string
  Icon: React.ComponentType<{ className?: string }>
}

interface TabbedDialogProps {
  open: boolean
  title: string
  description: string
  tabs?: TabbedDialogTab[]
  activeTab?: string
  onTabChange?: (value: string) => void
  /** 右侧附加动作（如文档目录），排在内容区标题栏右端 */
  actions?: React.ReactNode
  children: React.ReactNode
  onClose: () => void
}

export function TabbedDialog({
  open,
  title,
  description,
  tabs,
  activeTab,
  onTabChange,
  actions,
  children,
  onClose,
}: TabbedDialogProps) {
  const { t } = useTranslation()

  return (
    <Dialog open={open}>
      <DialogContent
        className="flex h-[80vh] max-h-[720px] w-[calc(100%-2rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <DialogDescription className="sr-only">{description}</DialogDescription>

        {/* 标题栏贯穿整个对话框，左侧 tab 栏从它下方开始 */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b px-3">
          {tabs && tabs.length > 0 ? (
            <h2 className="hidden truncate px-1 text-sm font-semibold sm:block">{title}</h2>
          ) : (
            <h2 className="truncate px-1 text-sm font-semibold">{title}</h2>
          )}
          {tabs && tabs.length > 0 && (
            <div className="flex gap-1 overflow-x-auto sm:hidden">
              {tabs.map(({ value, label, Icon }) => (
                <Button
                  key={value}
                  variant={activeTab === value ? 'secondary' : 'ghost'}
                  size="sm"
                  className="gap-1.5"
                  onClick={() => onTabChange?.(value)}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </Button>
              ))}
            </div>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {actions}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground"
              onClick={onClose}
              title={t('common.close')}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1">
          {tabs && tabs.length > 0 && (
            <nav className="hidden w-40 shrink-0 flex-col gap-0.5 overflow-y-auto border-r bg-muted/30 p-2 sm:flex">
              {tabs.map(({ value, label, Icon }) => (
                <button
                  key={value}
                  onClick={() => onTabChange?.(value)}
                  className={cn(
                    'flex h-9 items-center gap-2.5 rounded-md px-3 text-sm font-normal transition-colors text-left',
                    activeTab === value
                      ? 'bg-accent text-accent-foreground'
                      : 'text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </nav>
          )}

          <div className="flex min-w-0 flex-1 flex-col">
            <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
