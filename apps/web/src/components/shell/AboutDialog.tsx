import { useTranslation } from 'react-i18next'
import { Github } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Button } from '../ui/button'

interface AboutDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  appName: string
  /** 管理员在「体验」页关闭 GitHub 入口时，这里也不显示链接 */
  showGithub?: boolean
}

/**
 * 关于：一行一项的左对齐列表（名称 / 版本 / 源码）。
 * 只读窗口，没有可编辑字段，因此不设「保存」类操作，关闭即离开。
 */
export function AboutDialog({ open, onOpenChange, appName, showGithub = true }: AboutDialogProps) {
  // 构建期注入的完整 commit hash（vite.config.ts 的 resolveGitHash，与引导页彩蛋同源）
  const version = (import.meta.env.VITE_GIT_HASH ?? 'unknown').slice(0, 7)
  const { t } = useTranslation()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('about.title')}</DialogTitle>
          <DialogDescription className="sr-only">{t('about.description', { name: appName })}</DialogDescription>
        </DialogHeader>

        <dl className="inset-surface flex flex-col divide-y divide-border/60 overflow-hidden rounded-2xl text-[13px]">
          <div className="flex items-baseline justify-between gap-4 px-3.5 py-3">
            <dt className="shrink-0 text-muted-foreground">{t('about.name')}</dt>
            <dd className="min-w-0 truncate text-right">{appName}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-4 px-3.5 py-3">
            <dt className="shrink-0 text-muted-foreground">{t('about.version')}</dt>
            <dd className="truncate text-right font-mono text-xs">{version}</dd>
          </div>
          {showGithub && (
            <div className="flex items-baseline justify-between gap-4 px-3.5 py-3">
              <dt className="shrink-0 text-muted-foreground">{t('about.source')}</dt>
              <dd className="min-w-0">
                <a
                  href="https://github.com/pepe-home/momoi"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex max-w-full items-center gap-1.5 truncate rounded-sm hover:underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Github className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">github.com/pepe-home/momoi</span>
                </a>
              </dd>
            </div>
          )}
        </dl>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.ok')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
