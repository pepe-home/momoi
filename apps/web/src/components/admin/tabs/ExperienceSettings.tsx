import { useState, useEffect, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Input } from '../../ui/input'
import { Button } from '../../ui/button'
import { Switch } from '../../ui/switch'
import { Loading } from '../../ui/spinner'
import { AlertTriangle, RotateCcw } from 'lucide-react'
import { api } from '../../../lib/api'
import { errT } from '../../../i18n'
import { Field, SaveStatus, SectionTitle } from '../FormField'
import { useAutoSave } from '../../../hooks/useAutoSave'
import { useToast } from '../../ui/toast'

/** 首页推荐问题条数（空对话展示） */
const RECOMMENDED_QUESTION_COUNT = 3
/** 聊天常用追问条数上限（非空对话输入框上方气泡） */
const FOLLOWUP_QUESTION_COUNT = 5
/** 每条问题的软性长度上限 */
const QUESTION_MAX_LENGTH = 20

export function ExperienceSettings() {
  const { t } = useTranslation()
  const { toast } = useToast()
  const [config, setConfig] = useState<any>(null)
  /** 配置读取失败：失败时不能停在无限加载，要给原因与重试 */
  const [loadError, setLoadError] = useState<unknown>(null)
  const [questions, setQuestions] = useState<string[]>(() => Array(RECOMMENDED_QUESTION_COUNT).fill(''))
  const [followups, setFollowups] = useState<string[]>(() => Array(FOLLOWUP_QUESTION_COUNT).fill(''))
  const faviconInputRef = useRef<HTMLInputElement>(null)
  const backgroundInputRef = useRef<HTMLInputElement>(null)

  // 自动保存读最新状态（闭包捕获会拿到旧值）
  const configRef = useRef<any>(null)
  configRef.current = config
  const questionsRef = useRef<string[]>(questions)
  questionsRef.current = questions
  const followupsRef = useRef<string[]>(followups)
  followupsRef.current = followups

  /**
   * 改完即存（见 hooks/useAutoSave.ts）。
   * 校验放在提交前：任何一项超长都拒绝提交并提示，不写入半截数据。
   */
  const autoSave = useAutoSave({
    save: async () => {
      if (!configRef.current) return
      const rq = questionsRef.current.map((q) => q.trim()).filter(Boolean)
      const fq = followupsRef.current.map((q) => q.trim()).filter(Boolean)
      // 软限制：每条问题 ≤ 20 字。超长则整次不提交（同一份 config 原子写入）
      if (rq.some((q) => q.length > QUESTION_MAX_LENGTH)) throw new Error('QUESTION_TOO_LONG')
      if (fq.some((q) => q.length > QUESTION_MAX_LENGTH)) throw new Error('FOLLOWUP_TOO_LONG')

      const c = configRef.current
      await api.updateConfig({
        app_name: c.app_name,
        app_favicon: c.app_favicon,
        app_background: c.app_background,
        show_github: c.show_github,
        recommended_questions: rq,
        followup_questions: fq,
      })
    },
    onError: (err: unknown) => {
      const msg = (err as Error)?.message
      if (msg === 'QUESTION_TOO_LONG') toast({ title: t('settings.questionTooLong'), variant: 'error' })
      else if (msg === 'FOLLOWUP_TOO_LONG') toast({ title: t('settings.followupTooLong'), variant: 'error' })
      else console.error(err)
    },
  })

  /** 同步更新 configRef 再触发保存（setConfig 异步，saveNow 读 ref 会拿到旧值）。 */
  const patchConfig = useCallback((next: Record<string, unknown>, mode: 'now' | 'soon' | 'blur') => {
    const current = configRef.current
    if (!current) return
    const updated = { ...current, ...next }
    configRef.current = updated
    setConfig(updated)
    if (mode === 'now') autoSave.saveNow()
    else if (mode === 'soon') autoSave.saveSoon()
    else autoSave.markDirty()
  }, [autoSave])

  const loadConfig = useCallback(() => {
    setLoadError(null)
    api.getConfig().then((c) => {
      setConfig(c)
      const rq = c.recommended_questions || []
      setQuestions((prev) => prev.map((_, i) => rq[i] || ''))
      const fq = c.followup_questions || []
      setFollowups((prev) => prev.map((_, i) => fq[i] || ''))
    }).catch((err) => {
      console.error(err)
      setLoadError(err)
    })
  }, [])

  useEffect(() => { loadConfig() }, [loadConfig])

  const handleFaviconChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      patchConfig({ app_favicon: reader.result as string }, 'soon')
    }
    reader.readAsDataURL(file)
  }

  const handleBackgroundChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      patchConfig({ app_background: reader.result as string }, 'soon')
    }
    reader.readAsDataURL(file)
  }

  /** 通用问题输入组：带长度计数器，超长标红；失焦时提交（校验在 save 内） */
  const renderQuestionInputs = (values: string[], setValues: (v: string[]) => void, placeholderKey: string, ariaLabel?: string) => (
    <div className="space-y-2 mt-1">
      {values.map((val, i) => (
        <div className="relative" key={i}>
          <Input
            value={val}
            onChange={(e) => {
              const next = [...values]
              next[i] = e.target.value
              setValues(next)
              autoSave.markDirty()
            }}
            onBlur={() => autoSave.saveSoon()}
            placeholder={t(placeholderKey, { n: i + 1 })}
            aria-label={ariaLabel ? `${ariaLabel} ${i + 1}` : undefined}
            className="pr-12"
          />
          <span className={`absolute right-3 top-1/2 -translate-y-1/2 text-xs ${val.length > QUESTION_MAX_LENGTH ? 'text-destructive' : 'text-muted-foreground'}`}>
            {val.length}/{QUESTION_MAX_LENGTH}
          </span>
        </div>
      ))}
    </div>
  )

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
      <SectionTitle>{t('settings.sectionBrand')}</SectionTitle>
      <div className="space-y-4">
        <Field label={t('settings.appName')}>
          {(id) => (
            <Input
              id={id}
              value={config.app_name || ''}
              onChange={(e) => { patchConfig({ app_name: e.target.value }, 'blur') }}
              onBlur={() => autoSave.saveSoon()}
              className="mt-1"
              placeholder={t('settings.appNamePlaceholder')}
            />
          )}
        </Field>
        <Field label={t('settings.appFavicon')}>
          {() => (
            <div className="flex items-center gap-4 mt-1">
              {config.app_favicon ? (
                <img src={config.app_favicon} alt={t('settings.sectionFaviconAlt')} className="h-8 w-8 rounded" />
              ) : (
                <div className="h-8 w-8 rounded bg-foreground/[0.06] flex items-center justify-center text-xs text-muted-foreground">{t('settings.placeholderDefaultFavicon')}</div>
              )}
              <input ref={faviconInputRef} type="file" accept="image/*" className="hidden" onChange={handleFaviconChange} />
              <Button variant="outline" size="sm" onClick={() => faviconInputRef.current?.click()}>
                {t('settings.uploadFavicon')}
              </Button>
              {config.app_favicon && (
                <Button variant="ghost" size="sm" onClick={() => { patchConfig({ app_favicon: '' }, 'soon') }}>
                  {t('common.remove')}
                </Button>
              )}
            </div>
          )}
        </Field>
        <Field label={t('settings.appBackground')}>
          {() => (
            <div className="flex items-center gap-4 mt-1">
              {config.app_background ? (
                <div
                  role="img"
                  aria-label={t('settings.sectionBackgroundPreview')}
                  className="h-12 w-12 rounded border"
                  style={{ backgroundImage: `url(${config.app_background})`, backgroundSize: 'cover', backgroundPosition: 'center' }}
                />
              ) : (
                <div className="h-12 w-12 rounded bg-foreground/[0.06] flex items-center justify-center text-xs text-muted-foreground">{t('settings.placeholderNoBackground')}</div>
              )}
              <input ref={backgroundInputRef} type="file" accept="image/*" className="hidden" onChange={handleBackgroundChange} />
              <Button variant="outline" size="sm" onClick={() => backgroundInputRef.current?.click()}>
                {t('settings.uploadBackground')}
              </Button>
              {config.app_background && (
                <Button variant="ghost" size="sm" onClick={() => { patchConfig({ app_background: '' }, 'soon') }}>
                  {t('common.remove')}
                </Button>
              )}
            </div>
          )}
        </Field>
        <Field inline label={t('settings.showGithub')}>
          {(id) => (
            <Switch id={id} checked={config.show_github !== false} onCheckedChange={(v) => patchConfig({ show_github: v }, 'now')} />
          )}
        </Field>
      </div>

      <SectionTitle>{t('settings.sectionQuestions')}</SectionTitle>
      <div className="space-y-4">
        {/* 分节标题即这组输入的含义，字段内不再重复标签；无障碍名称由 aria-label 承载 */}
        <fieldset>
          <legend className="sr-only">{t('settings.recommendedQuestions')}</legend>
          {renderQuestionInputs(questions, setQuestions, 'settings.questionPlaceholder', t('settings.recommendedQuestions'))}
        </fieldset>
        <fieldset>
          <legend className="text-sm font-medium mb-1">{t('settings.followupQuestions')}</legend>
          {renderQuestionInputs(followups, setFollowups, 'settings.followupPlaceholder', t('settings.followupQuestions'))}
        </fieldset>
      </div>

      <SaveStatus saving={autoSave.saving} error={autoSave.error} onRetry={autoSave.retry} />
    </div>
  )
}

