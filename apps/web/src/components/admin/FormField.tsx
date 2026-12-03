import { useId } from 'react'
import { AlertTriangle, Loader2, RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '../ui/button'
import { errT } from '../../i18n'

/**
 * 后台设置字段的统一样式件。
 *
 * 为什么要有这层：原来的 `<label>` 是裸标签，与输入框既无结构从属（点击标签不聚焦），
 * 开关也只是「横排相邻」——读者靠猜。这里把两件事固定下来：
 *   · 标签与控件通过 id 绑定（文本类），开关用整行可点的 label 包住按钮；
 *   · 字段间距由组件统一给，不再各处手写 space-y 猜层级。
 *
 * 注意：不要把多个控件塞进同一个 Field（label 只能绑定一个）。
 */

interface FieldProps {
  label: string
  /** 控件本身；传入的 `id` 已与 label 绑定 */
  children: (id: string) => React.ReactNode
  /** 字段下方的常驻说明。只用于「怎么填」，不用于救信息的火（见 /ui） */
  hint?: string
  /** 开关行：整行可点，控件排在标签右侧 */
  inline?: boolean
}

export function Field({ label, children, hint, inline }: FieldProps) {
  const id = useId()

  if (inline) {
    return (
      <div>
        <label htmlFor={id} className="flex cursor-pointer select-none items-center gap-3 text-sm font-medium">
          {label}
          {children(id)}
        </label>
        {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
      </div>
    )
  }

  return (
    <div>
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {children(id)}
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

/**
 * 分节标题：把一屏字段收成 2–3 组，组间留白大于组内，靠空间关系分组而非分割线。
 * 首个分节不加上边距，由容器留出（见 GatewaySettings）。
 */
export function SectionTitle({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <div className="mt-6 mb-3 first:mt-0">
      <h3 className="text-sm font-semibold">{children}</h3>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

/** 两列并排的一组字段（窄屏回落单列） */
export function FieldGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
}

/**
 * 自动保存状态条：静默成功是常态，所以只在「保存中 / 失败」时发声。
 * 失败时必须可见且可重试——此刻改动只在本地，关掉页面就丢了。
 */
export function SaveStatus({ saving, error, onRetry }: {
  saving: boolean
  error: unknown
  onRetry: () => void
}) {
  const { t } = useTranslation()
  if (saving) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" role="status">
        <Loader2 className="h-3 w-3 animate-spin" />
        {t('common.saving')}
      </span>
    )
  }
  if (error) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-destructive" role="alert">
        <AlertTriangle className="h-3 w-3 flex-shrink-0" />
        <span className="max-w-[min(28rem,60vw)] truncate" title={errT(error)}>
          {t('settings.saveFailed', { message: errT(error) })}
        </span>
        <Button variant="ghost" size="sm" className="h-6 px-1.5 text-xs text-destructive" onClick={onRetry}>
          <RotateCcw className="mr-1 h-3 w-3" />
          {t('common.retry')}
        </Button>
      </span>
    )
  }
  return null
}

