import { useState, useEffect, useRef, forwardRef, useImperativeHandle, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '../../ui/input'
import { Switch } from '../../ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { Loading } from '../../ui/spinner'
import { AlertTriangle, Eye, EyeOff, RotateCcw } from 'lucide-react'
import { api } from '../../../lib/api'
import { useAutoSave } from '../../../hooks/useAutoSave'
import { errT } from '../../../i18n'
import { Button } from '../../ui/button'
import { Field, FieldGrid, SaveStatus, SectionTitle } from '../FormField'
import { WorkBuddyCredentialPanel } from './WorkBuddyCredentialPanel'
import type { GatewaySource } from '@momoi/shared/types'

export interface GatewaySettingsHandle {
  loadFromEnv: () => void
}

interface GatewaySettingsProps {
  /** 上游类型变化时通知父级（决定右上角是否显示「从环境变量加载」） */
  onSourceChange?: (source: GatewaySource) => void
}

const normalizeSource = (value: unknown): GatewaySource =>
  value === 'workbuddy' ? value : 'custom'

export const GatewaySettings = forwardRef<GatewaySettingsHandle, GatewaySettingsProps>(function GatewaySettings(
  { onSourceChange },
  ref,
) {
  const { t } = useTranslation()
  const [config, setConfig] = useState<any>(null)
  /** 配置读取失败（区别于「尚未读完」）：失败时不能停在无限加载，要给原因与重试 */
  const [loadError, setLoadError] = useState<unknown>(null)
  const [showApiKey, setShowApiKey] = useState(false)

  // 自动保存读最新 config（不能在 hook 里闭包捕获，否则存的是旧值）
  const configRef = useRef<any>(null)
  configRef.current = config

  const source: GatewaySource = normalizeSource(config?.gateway_source)

  /** 改完即存：开关/下拉立即，文本/数字失焦（见 hooks/useAutoSave.ts）。
   *  成功静默（后台设置不弹成功提示），失败由 api 层统一 toast。 */
  const autoSave = useAutoSave({
    save: async () => {
      if (!configRef.current) return
      await api.updateConfig(configRef.current)
    },
  })

  const loadConfig = useCallback(() => {
    setLoadError(null)
    api.getConfig().then((cfg) => {
      setConfig(cfg)
      onSourceChange?.(normalizeSource(cfg.gateway_source))
    }).catch((err) => {
      console.error(err)
      setLoadError(err)
    })
    // onSourceChange 在父级是稳定 setState，无需进 deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { loadConfig() }, [loadConfig])

  /** 改一个字段并（按类型）触发保存。
   *  ⚠ 必须同步更新 configRef：setConfig 是异步渲染，紧接着的 saveNow 若读 ref
   *  会拿到旧值（开关/下拉会存成上一次的状态）。 */
  const patch = useCallback((next: Record<string, unknown>, mode: 'now' | 'blur') => {
    const current = configRef.current
    if (!current) return
    const updated = { ...current, ...next }
    configRef.current = updated
    setConfig(updated)
    if (mode === 'now') autoSave.saveNow()
    else autoSave.markDirty()   // 实际提交由字段的 onBlur 触发
  }, [autoSave])

  const handleLoadFromEnv = useCallback(async () => {
    try {
      const envGateway = await api.getEnvGateway()
      const current = configRef.current
      if (current) {
        const updated = {
          ...current,
          api_endpoint: envGateway.api_endpoint,
          api_key: envGateway.api_key,
        }
        configRef.current = updated
        setConfig(updated)
      }
      // 只填了表单，仍需一次性落地；否则用户以为已生效却在下次失焦时才存
      autoSave.saveNow()
    } catch (err) {
      console.error(err)
    }
  }, [autoSave])

  const handleSourceChange = useCallback((value: string) => {
    const next = normalizeSource(value)
    const current = configRef.current
    if (current) {
      const updated = { ...current, gateway_source: next }
      configRef.current = updated
      setConfig(updated)
    }
    onSourceChange?.(next)
    autoSave.saveNow()
  }, [onSourceChange, autoSave])

  useImperativeHandle(ref, () => ({ loadFromEnv: handleLoadFromEnv }), [handleLoadFromEnv])

  if (loadError) {
    return (
      <div className="flex items-center gap-2 rounded-2xl inset-surface border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
        <AlertTriangle className="h-4 w-4 flex-shrink-0" />
        <span className="flex-1 min-w-0">
          {t('settings.loadFailed')}
          <span className="ml-1 text-destructive/70 break-all">{errT(loadError)}</span>
        </span>
        <Button variant="outline" size="sm" className="flex-shrink-0" onClick={loadConfig}>
          <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
          {t('common.retry')}
        </Button>
      </div>
    )
  }
  if (!config) return <Loading className="py-16" />

  return (
    <div>
      <SectionTitle>{t('settings.sectionModel')}</SectionTitle>
      <div className="space-y-4">
        <Field label={t('settings.gatewaySource')}>
          {(id) => (
            <Select value={source} onValueChange={handleSourceChange}>
              <SelectTrigger id={id} className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="custom">{t('settings.gatewaySourceCustom')}</SelectItem>
                <SelectItem value="workbuddy">{t('settings.gatewaySourceWorkBuddy')}</SelectItem>
              </SelectContent>
            </Select>
          )}
        </Field>

        {source === 'custom' ? (
          <>
            <Field label={t('settings.apiEndpoint')}>
              {(id) => (
                <Input id={id} value={config.api_endpoint || ''} onChange={(e) => patch({ api_endpoint: e.target.value }, 'blur')} onBlur={() => autoSave.saveSoon()} className="mt-1" />
              )}
            </Field>
            <Field label={t('settings.apiKey')}>
              {(id) => (
                <div className="relative mt-1">
                  <Input
                    id={id}
                    type={showApiKey ? 'text' : 'password'}
                    value={config.api_key || ''}
                    onChange={(e) => patch({ api_key: e.target.value }, 'blur')}
                    onBlur={() => autoSave.saveSoon()}
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey(!showApiKey)}
                    aria-label={t(showApiKey ? 'settings.hideApiKey' : 'settings.showApiKey')}
                    aria-pressed={showApiKey}
                    className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-(--inset-hover) transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              )}
            </Field>
          </>
        ) : (
          <WorkBuddyCredentialPanel />
        )}

        <Field label={t('settings.contextWindow')}>
          {(id) => (
            <Input
              id={id}
              type="number"
              min={1}
              value={config.context_window ?? 128000}
              onChange={(e) => patch({ context_window: Number(e.target.value) || 128000 }, 'blur')}
              onBlur={() => autoSave.saveSoon()}
              className="mt-1"
            />
          )}
        </Field>
      </div>

      <SectionTitle hint={t('settings.sectionFeaturesHint')}>{t('settings.sectionFeatures')}</SectionTitle>
      <div className="space-y-3">
        <Field inline label={t('settings.supportInfiniteMode')}>
          {(id) => (
            <Switch id={id} checked={config.support_infinite_mode !== false} onCheckedChange={(v) => patch({ support_infinite_mode: v }, 'now')} />
          )}
        </Field>
        <Field inline label={t('settings.supportAttachments')}>
          {(id) => (
            <Switch id={id} checked={!!config.support_attachments} onCheckedChange={(v) => patch({ support_attachments: v }, 'now')} />
          )}
        </Field>
        <Field inline label={t('settings.useExternalImageHosting')}>
          {(id) => (
            <Switch id={id} checked={!!config.use_external_image_hosting} onCheckedChange={(v) => patch({ use_external_image_hosting: v }, 'now')} />
          )}
        </Field>
        <Field inline label={t('settings.allowImConversations')}>
          {(id) => (
            <Switch id={id} checked={config.allow_im_conversations !== false} onCheckedChange={(v) => patch({ allow_im_conversations: v }, 'now')} />
          )}
        </Field>
      </div>

      {/* 限流：分桶滑动窗口，见 middleware/requestGate.ts */}
      <SectionTitle>{t('settings.sectionLimits')}</SectionTitle>
      <div className="space-y-4">
        <Field inline label={t('settings.rateLimitEnabled')} hint={t('settings.rateLimitHint')}>
          {(id) => (
            <Switch id={id} checked={config.rate_limit_enabled !== false} onCheckedChange={(v) => patch({ rate_limit_enabled: v }, 'now')} />
          )}
        </Field>
        <FieldGrid>
          <Field label={t('settings.rateLimitGenerate')}>
            {(id) => (
              <Input
                id={id}
                type="number"
                min={0}
                value={config.rate_limit_generate_per_min ?? 10}
                onChange={(e) => patch({ rate_limit_generate_per_min: Math.max(0, Number(e.target.value) || 0) }, 'blur')} onBlur={() => autoSave.saveSoon()}
                className="mt-1"
              />
            )}
          </Field>
          <Field label={t('settings.rateLimitRest')}>
            {(id) => (
              <Input
                id={id}
                type="number"
                min={0}
                value={config.rate_limit_rest_per_min ?? 120}
                onChange={(e) => patch({ rate_limit_rest_per_min: Math.max(0, Number(e.target.value) || 0) }, 'blur')} onBlur={() => autoSave.saveSoon()}
                className="mt-1"
              />
            )}
          </Field>
        </FieldGrid>
        {/* 实例总额度：与各用户个人额度先到者拦截，见 lib/quota.ts */}
        <Field label={t('settings.instanceQuota')} hint={t('settings.instanceQuotaHint')}>
          {(id) => (
            <Input
              id={id}
              type="number"
              min={0}
              value={config.instance_weekly_quota_mtok ?? 0}
              onChange={(e) => patch({ instance_weekly_quota_mtok: Math.max(0, Number(e.target.value) || 0) }, 'blur')} onBlur={() => autoSave.saveSoon()}
              className="mt-1"
            />
          )}
        </Field>
      </div>

      <SaveStatus saving={autoSave.saving} error={autoSave.error} onRetry={autoSave.retry} />
    </div>
  )
})

