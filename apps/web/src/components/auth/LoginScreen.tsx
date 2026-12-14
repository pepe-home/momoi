import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { startAuthentication } from '@simplewebauthn/browser'
import { Fingerprint, ShieldCheck } from 'lucide-react'
import { Button } from '../ui/button'
import { GlassActionButton } from '../liquid-glass'
import { GlassInput } from '../liquid-glass/glass-input'
import { api } from '../../lib/api'
import { ApiError } from '../../lib/apiError'
import { errT } from '../../i18n'

interface LoginScreenProps {
  onLogin: (username: string) => void
  /** 应用名：登录页顶部品牌位（服务端配置的 app_name） */
  appName?: string
}

const MIN_PASSWORD = 8

export function LoginScreen({ onLogin, appName }: LoginScreenProps) {
  const { t } = useTranslation()
  const [step, setStep] = useState<'username' | 'password' | 'register' | 'closed'>('username')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [oidcProviders, setOidcProviders] = useState<Array<{ id: string; name: string }>>([])
  const [webauthnEnabled, setWebauthnEnabled] = useState(false)

  useEffect(() => {
    api.getOidcProviders().then((r) => setOidcProviders(r.providers)).catch(() => {})
    api.getAuthMethods()
      .then((m) => setWebauthnEnabled(m.webauthn))
      .catch(() => setWebauthnEnabled(false))
    const params = new URLSearchParams(window.location.search)
    const oidcErrorCode = params.get('oidc_error_code')
    if (oidcErrorCode) {
      const detail = params.get('oidc_error_detail')
      setError(errT(new ApiError(oidcErrorCode, 0, detail ? { detail } : undefined)))
      const url = new URL(window.location.href)
      url.searchParams.delete('oidc_error_code')
      url.searchParams.delete('oidc_error_detail')
      history.replaceState(null, '', url.toString())
    }
  }, [])

  /**
   * 统一的动作外壳：清空旧提示 → 执行 → 失败时把可读错误摆到字段下方，
   * 再把错误抛回去让 GlassActionButton 自己变回 idle（并让用户知道可以重按）。
   */
  const runAction = async (fn: () => Promise<void>) => {
    setError('')
    try {
      await fn()
    } catch (err) {
      setError(errT(err))
      throw err
    }
  }

  const submitUsername = () => runAction(async () => {
    if (!username.trim()) return
    const status = await api.getUserStatus(username.trim())
    if (status.has_password) {
      setStep('password')
    } else if (status.direct_registration_open) {
      setStep('register')
    } else {
      setStep('closed')
    }
  })

  const submitPassword = () => runAction(async () => {
    if (!password) return
    const result = await api.verifyPassword(username.trim(), password)
    onLogin(result.user.username)
  })

  const submitRegister = () => runAction(async () => {
    if (password.length < MIN_PASSWORD) {
      setError(t('login.passwordFormatError'))
      throw new Error('password-too-short')
    }
    if (password !== confirm) {
      setError(t('login.passwordMismatch'))
      throw new Error('password-mismatch')
    }
    const result = await api.registerPassword(username.trim(), password)
    onLogin(result.user.username)
  })

  const handlePasskeyLogin = async () => {
    setLoading(true)
    setError('')
    try {
      const options = await api.webauthnLoginOptions()
      const { challengeKey, ...optionsJSON } = options
      const response = await startAuthentication({
        optionsJSON: optionsJSON as unknown as Parameters<typeof startAuthentication>[0]['optionsJSON'],
      })
      const result = await api.webauthnLoginVerify(response, challengeKey)
      onLogin(result.user.username)
    } catch (err) {
      setError(errT(err))
    } finally {
      setLoading(false)
    }
  }

  const back = () => {
    setStep('username')
    setPassword('')
    setConfirm('')
    setError('')
  }

  const title =
    step === 'username' ? t('login.title')
      : step === 'password' ? t('login.verifyTitle')
        : step === 'register' ? t('login.setTitle')
          : t('login.noAccessTitle')

  const subtitle =
    step === 'username' ? t('login.subtitle')
      : step === 'closed' ? t('login.noAccessMessage')
        : t('login.subtitleWithUser', { username })

  const oidcButtons = oidcProviders.length > 0 && (
    <div className="space-y-3">
      <div className="relative">
        <div className="absolute inset-0 flex items-center" aria-hidden="true">
          <span className="w-full border-t border-border/60" />
        </div>
        <div className="relative flex justify-center">
          <span className="panel rounded-full px-2.5 text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
            {t('login.oidcDivider')}
          </span>
        </div>
      </div>
      <div className="space-y-2">
        {oidcProviders.map((p) => (
          <Button
            key={p.id}
            variant="outline"
            className="w-full"
            onClick={() => { window.location.href = `/api/oidc/${p.id}/login` }}
          >
            {t('login.oidcLoginWith', { provider: p.name })}
          </Button>
        ))}
      </div>
    </div>
  )

  const errorNote = error ? (
    <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-[12px] leading-relaxed text-destructive">
      {error}
    </p>
  ) : null

  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden bg-background px-4">
      {/* 极光底：登录卡是一片磨砂浮在纵深之上，玻璃控件才有东西可弯折 */}
      <div className="app-aurora" aria-hidden="true" />

      <div className="relative z-10 w-full max-w-[400px] py-8">
        {/* 品牌位：首次进入看到的唯一标识 */}
        <div className="mb-6 flex flex-col items-center gap-2.5 text-center">
          <span
            aria-hidden="true"
            className="flex h-12 w-12 items-center justify-center rounded-[16px] bg-gradient-to-br from-[#7c8cff] to-[#0a84ff] text-lg font-semibold text-white shadow-[0_18px_36px_-16px_rgba(10,132,255,0.9)]"
          >
            {(appName || 'M').charAt(0).toUpperCase()}
          </span>
          <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">{title}</h1>
          <p className="max-w-[320px] text-[13px] leading-relaxed text-muted-foreground">{subtitle}</p>
        </div>

        <div className="panel rounded-[28px] p-6">
          {step === 'username' && (
            <div className="space-y-5">
              <form
                onSubmit={(e) => { e.preventDefault(); void submitUsername() }}
                className="space-y-4"
              >
                <GlassInput
                  autoFocus
                  size="lg"
                  className="w-full"
                  placeholder={t('login.usernamePlaceholder')}
                  aria-label={t('login.usernamePlaceholder')}
                  autoComplete="username"
                  value={username}
                  onValueChange={(v) => setUsername(v)}
                  disabled={loading}
                />
                {errorNote}
                <GlassActionButton
                  size="lg"
                  className="w-full"
                  type="button"
                  pendingLabel={t('common.loading')}
                  disabled={!username.trim() || loading}
                  onAction={submitUsername}
                >
                  {t('login.submit')}
                </GlassActionButton>
              </form>

              {webauthnEnabled && (
                <Button variant="outline" className="w-full" onClick={() => void handlePasskeyLogin()} disabled={loading}>
                  <Fingerprint className="h-4 w-4" />
                  {t('login.passkeyLogin')}
                </Button>
              )}
              {oidcButtons}
            </div>
          )}

          {step === 'password' && (
            <form onSubmit={(e) => { e.preventDefault(); void submitPassword() }} className="space-y-4">
              <GlassInput
                autoFocus
                size="lg"
                type="password"
                className="w-full"
                placeholder={t('login.passwordPlaceholder')}
                aria-label={t('login.passwordPlaceholder')}
                autoComplete="current-password"
                value={password}
                onValueChange={(v) => setPassword(v)}
                disabled={loading}
              />
              {errorNote}
              <GlassActionButton
                size="lg"
                className="w-full"
                type="button"
                pendingLabel={t('common.loading')}
                disabled={!password || loading}
                onAction={submitPassword}
              >
                {t('login.verify')}
              </GlassActionButton>
              <Button type="button" variant="ghost" className="w-full" onClick={back}>
                {t('login.back')}
              </Button>
            </form>
          )}

          {step === 'register' && (
            <form onSubmit={(e) => { e.preventDefault(); void submitRegister() }} className="space-y-4">
              <GlassInput
                autoFocus
                size="lg"
                type="password"
                className="w-full"
                placeholder={t('login.newPasswordPlaceholder')}
                aria-label={t('login.newPasswordPlaceholder')}
                autoComplete="new-password"
                value={password}
                onValueChange={(v) => setPassword(v)}
                disabled={loading}
              />
              <GlassInput
                size="lg"
                type="password"
                className="w-full"
                placeholder={t('login.confirmPasswordPlaceholder')}
                aria-label={t('login.confirmPasswordPlaceholder')}
                autoComplete="new-password"
                value={confirm}
                onValueChange={(v) => setConfirm(v)}
                disabled={loading}
              />
              {errorNote}
              <GlassActionButton
                size="lg"
                className="w-full"
                type="button"
                pendingLabel={t('common.loading')}
                disabled={!password || !confirm || loading}
                onAction={submitRegister}
              >
                {t('login.setPassword')}
              </GlassActionButton>
              <Button type="button" variant="ghost" className="w-full" onClick={back}>
                {t('login.back')}
              </Button>
            </form>
          )}

          {step === 'closed' && (
            <Button variant="outline" className="w-full" onClick={back}>
              {t('login.back')}
            </Button>
          )}
        </div>

        {/* 安全说明：一条就够，说明登录凭据由本机服务器校验 */}
        <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground/80">
          <ShieldCheck className="h-3.5 w-3.5" />
          {appName || 'Momoi'}
        </p>
      </div>
    </div>
  )
}
