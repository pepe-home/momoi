import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '../ui/dialog'
import { GlassButton, GlassTabs } from '../liquid-glass'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'

/**
 * 带 tab 的页面式对话框：文档 / 记忆 / 设置共用外壳。
 *
 * 左侧竖排 tab 给出分区与当前位置，右侧是单一内容区——
 * 比横向 tab 更适合长内容与窄屏（横向 tab 会在手机上溢出）。
 * 分区切换用玻璃分段控件：选中项是那片会「游走」的透镜。
 * 关闭方式遵循 DialogContent 的约定：显式按钮，本壳只提供右上角关闭。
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
  const hasTabs = !!tabs && tabs.length > 0

  return (
    <Dialog open={open}>
      <DialogContent
        className="flex h-[84vh] max-h-[760px] w-[calc(100%-2rem)] max-w-4xl flex-col gap-0 overflow-hidden p-0"
      >
        <DialogTitle className="sr-only">{title}</DialogTitle>
        <DialogDescription className="sr-only">{description}</DialogDescription>

        {/* 标题栏贯穿整个对话框，左侧 tab 栏从它下方开始 */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/50 px-4">
          <h2 className="min-w-0 truncate text-sm font-semibold tracking-[-0.01em]">{title}</h2>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {actions}
            <GlassButton
              size="sm"
              aria-label={t('common.close')}
              className="w-8 !px-0"
              icon={<X className="h-3.5 w-3.5" />}
              onClick={onClose}
            />
          </div>
        </div>

        <div className="flex min-h-0 flex-1">
          {hasTabs && (
            <nav className="hidden w-[188px] shrink-0 flex-col gap-2 overflow-y-auto border-r border-border/50 p-3 sm:flex">
              <GlassTabs
                aria-label={title}
                orientation="vertical"
                size="md"
                className="w-full"
                value={activeTab ?? null}
                options={tabs!.map(({ value, label, Icon }) => ({
                  value,
                  label,
                  icon: <Icon className="h-4 w-4" />,
                }))}
                onValueChange={(v) => onTabChange?.(v)}
              />
            </nav>
          )}

          <div className="flex min-w-0 flex-1 flex-col">
            {hasTabs && (
              <div className="shrink-0 border-b border-border/50 px-3 py-2.5 sm:hidden">
                <Select value={activeTab ?? ''} onValueChange={(v) => onTabChange?.(v)}>
                  <SelectTrigger aria-label={title}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {tabs!.map(({ value, label, Icon }) => (
                      <SelectItem key={value} value={value}>
                        <span className="flex items-center gap-2">
                          <Icon className="h-3.5 w-3.5" />
                          {label}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
