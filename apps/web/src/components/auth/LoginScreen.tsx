import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { startAuthentication } from '@simplewebauthn/browser'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { api } from '../../lib/api'
import { ApiError } from '../../lib/apiError'
import { errT } from '../../i18n'

interface LoginScreenProps {
  onLogin: (username: string) => void
}

const MIN_PASSWORD = 8

export function LoginScreen({ onLogin }: LoginScreenProps) {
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

  const handleUsernameSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!username.trim()) return
    setLoading(true)
    setError('')
    try {
      const status = await api.getUserStatus(username.trim())
      if (status.has_password) {
        setStep('password')
      } else if (status.direct_registration_open) {
        setStep('register')
      } else {
        setStep('closed')
      }
    } catch (err) {
      setError(errT(err))
    } finally {
      setLoading(false)
    }
  }

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!password) return
    setLoading(true)
    setError('')
    try {
      const result = await api.verifyPassword(username.trim(), password)
      onLogin(result.user.username)
    } catch (err) {
      setError(errT(err))
    } finally {
      setLoading(false)
    }
  }

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault()
    if (password.length < MIN_PASSWORD) {
      setError(t('login.passwordFormatError'))
      return
    }
    if (password !== confirm) {
      setError(t('login.passwordMismatch'))
      return
    }
    setLoading(true)
    setError('')
    try {
      const result = await api.registerPassword(username.trim(), password)
      onLogin(result.user.username)
    } catch (err) {
      setError(errT(err))
    } finally {
      setLoading(false)
    }
  }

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

  const oidcButtons = oidcProviders.length > 0 && (
    <div className="space-y-3">
      <div className="relative">
        <div className="absolute inset-0 flex items-center">
          <span className="w-full border-t" />
        </div>
        <div className="relative flex justify-center text-xs uppercase">
          <span className="bg-background px-2 text-muted-foreground">{t('login.oidcDivider')}</span>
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

  return (
    <div className="flex items-center justify-center h-screen bg-background">
      <div className="w-full max-w-sm p-6 space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-2xl font-bold">
            {step === 'username'
              ? t('login.title')
              : step === 'password'
                ? t('login.verifyTitle')
                : step === 'register'
                  ? t('login.setTitle')
                  : t('login.noAccessTitle')}
          </h1>
          <p className="text-sm text-muted-foreground">
            {step === 'username'
              ? t('login.subtitle')
              : step === 'closed'
                ? t('login.noAccessMessage')
                : t('login.subtitleWithUser', { username })}
          </p>
        </div>

        {step === 'username' && (
          <>
            <form onSubmit={handleUsernameSubmit} className="space-y-4">
              <Input
                autoFocus
                placeholder={t('login.usernamePlaceholder')}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={loading}
              />
              {error && <p className="text-sm text-destructive">{error}</p>}
              <Button type="submit" className="w-full" disabled={!username.trim() || loading}>
                {loading ? t('common.loading') : t('login.submit')}
              </Button>
            </form>

            {webauthnEnabled && (
              <Button variant="outline" className="w-full" onClick={() => void handlePasskeyLogin()} disabled={loading}>
                {t('login.passkeyLogin')}
              </Button>
            )}
            {oidcButtons}
          </>
        )}

        {step === 'password' && (
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <Input
              autoFocus
              type="password"
              placeholder={t('login.passwordPlaceholder')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={loading}
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={!password || loading}>
              {loading ? t('common.loading') : t('login.verify')}
            </Button>
            <Button type="button" variant="ghost" className="w-full" onClick={back}>
              {t('login.back')}
            </Button>
          </form>
        )}

        {step === 'register' && (
          <form onSubmit={handleRegister} className="space-y-4">
            <Input
              autoFocus
              type="password"
              placeholder={t('login.newPasswordPlaceholder')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={loading}
            />
            <Input
              type="password"
              placeholder={t('login.confirmPasswordPlaceholder')}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              disabled={loading}
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={!password || !confirm || loading}>
              {loading ? t('common.loading') : t('login.setPassword')}
            </Button>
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
    </div>
  )
}
