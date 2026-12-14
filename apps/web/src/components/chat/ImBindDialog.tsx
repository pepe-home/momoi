import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog'
import { Button } from '../ui/button'
import { WechatBindPanel } from './WechatBindPanel'
import { QqBindPanel } from './QqBindPanel'

interface ImBindDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  convId: string
  /** 该会话的 agent_id —— QQ per-agent 绑定需用 */
  agentId: string
}

type Channel = 'select' | 'wechat' | 'qq'

/**
 * 「在 IM 上继续」对话框：先选渠道（微信 / QQ），再进入对应绑定面板。
 * 两渠道绑定完全正交 —— 一个会话可同时绑定微信与 QQ。
 */
export function ImBindDialog({ open, onOpenChange, convId, agentId }: ImBindDialogProps) {
  const { t } = useTranslation()
  const [channel, setChannel] = useState<Channel>('select')

  // 关闭时重置回选择页，下次打开从头开始
  useEffect(() => {
    if (!open) setChannel('select')
  }, [open])

  const title = channel === 'wechat'
    ? t('wechatBind.title')
    : channel === 'qq'
      ? t('qqBind.title')
      : t('imBind.title')

  const description = channel === 'wechat'
    ? undefined
    : channel === 'qq'
      ? undefined
      : t('imBind.description')

  const handleClose = () => onOpenChange(false)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        {/* 渠道面板视图下左上角有返回按钮，标题右移避让 */}
        <DialogHeader className={channel !== 'select' ? 'pl-8' : undefined}>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>

        {channel === 'select' && (
          <div className="flex flex-col gap-2 py-2">
            <button
              className="flex items-center rounded-2xl inset-surface px-4 py-3 text-left font-medium transition-colors hover:bg-(--inset-hover)"
              onClick={() => setChannel('wechat')}
            >
              {t('imBind.wechat')}
            </button>
            <button
              className="flex items-center rounded-2xl inset-surface px-4 py-3 text-left font-medium transition-colors hover:bg-(--inset-hover)"
              onClick={() => setChannel('qq')}
            >
              {t('imBind.qq')}
            </button>
          </div>
        )}

        {/* key 强制重挂载：切渠道等价于重新打开 dialog（微信重取二维码、QQ 重查状态） */}
        {channel === 'wechat' && (
          <WechatBindPanel key="wechat" convId={convId} onBack={() => setChannel('select')} onComplete={handleClose} />
        )}
        {channel === 'qq' && (
          <QqBindPanel key="qq" convId={convId} agentId={agentId} onBack={() => setChannel('select')} onComplete={handleClose} />
        )}

        {/* 唯一的取消入口：遮罩点击与 Esc 都不再关闭对话框 */}
        <DialogFooter>
          <Button variant="outline" onClick={handleClose}>
            {t('common.cancel')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
