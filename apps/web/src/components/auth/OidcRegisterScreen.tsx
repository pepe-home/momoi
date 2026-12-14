import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../ui/button'
import { GlassActionButton, GlassTabs } from '../liquid-glass'
import { GlassInput } from '../liquid-glass/glass-input'
import { AmbientBackdrop } from '../shell/AmbientBackdrop'
import { api } from '../../lib/api'
import { errT } from '../../i18n'

const MIN_PASSWORD = 8

interface OidcRegisterScreenProps {
  token: string
  onLogin: (username: string) => void
}

export function OidcRegisterScreen({ token, onLogin }: OidcRegisterScreenProps) {
  const { t } = useTranslation()
  const [tab, setTab] = useState<'link' | 'create'>('link')

  const [linkUsername, setLinkUsername] = useState('')
  const [linkPassword, setLinkPassword] = useState('')

  const [newUsername, setNewUsername] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleLink = async () => {
    if (!linkUsername.trim() || !linkPassword) return
    setLoading(true)
    setError('')
    try {
      const result = await api.oidcRegister({
        token,
        action: 'link',
        username: linkUsername.trim(),
        password: linkPassword,
      })
      onLogin(result.username)
    } catch (err) {
      setError(errT(err))
      throw err
    } finally {
      setLoading(false)
    }
  }

  const handleCreate = async () => {
    if (!newUsername.trim()) return
    if (newPassword.length < MIN_PASSWORD) {
      setError(t('oidcRegister.passwordFormatError'))
      throw new Error('password-too-short')
    }
    if (newPassword !== confirmPassword) {
      setError(t('oidcRegister.passwordMismatch'))
      throw new Error('password-mismatch')
    }
    setLoading(true)
    setError('')
    try {
      const result = await api.oidcRegister({
        token,
        action: 'create',
        username: newUsername.trim(),
        password: newPassword,
      })
      onLogin(result.username)
    } catch (err) {
      setError(errT(err))
      throw err
    } finally {
      setLoading(false)
    }
  }

  const errorNote = error ? (
    <p role="alert" className="rounded-xl bg-destructive/10 px-3 py-2 text-[12px] leading-relaxed text-destructive">
      {error}
    </p>
  ) : null

  return (
    <div className="relative flex h-full items-center justify-center overflow-hidden bg-background px-4">
      <AmbientBackdrop />

      <div className="relative z-10 w-full max-w-[420px] py-8">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <h1 className="text-[22px] font-semibold leading-tight tracking-[-0.02em]">{t('oidcRegister.title')}</h1>
          <p className="max-w-[340px] text-[13px] leading-relaxed text-muted-foreground">{t('oidcRegister.subtitle')}</p>
        </div>

        <div className="panel rounded-[28px] p-6">
          <GlassTabs
            aria-label={t('oidcRegister.title')}
            size="lg"
            className="mb-5 w-full"
            value={tab}
            options={[
              { value: 'link', label: t('oidcRegister.linkTab') },
              { value: 'create', label: t('oidcRegister.createTab') },
            ]}
            onValueChange={(v) => { setTab(v as 'link' | 'create'); setError('') }}
          />

          {tab === 'link' ? (
            <form onSubmit={(e) => { e.preventDefault(); void handleLink() }} className="space-y-4">
              <p className="text-[13px] leading-relaxed text-muted-foreground">{t('oidcRegister.linkDescription')}</p>
              <GlassInput
                autoFocus
                size="lg"
                className="w-full"
                placeholder={t('login.usernamePlaceholder')}
                aria-label={t('login.usernamePlaceholder')}
                autoComplete="username"
                value={linkUsername}
                onValueChange={(v) => setLinkUsername(v)}
                disabled={loading}
              />
              <GlassInput
                size="lg"
                type="password"
                className="w-full"
                placeholder={t('oidcRegister.passwordPlaceholder')}
                aria-label={t('oidcRegister.passwordPlaceholder')}
                autoComplete="current-password"
                value={linkPassword}
                onValueChange={(v) => setLinkPassword(v)}
                disabled={loading}
              />
              {errorNote}
              <GlassActionButton
                size="lg"
                className="w-full"
                type="button"
                pendingLabel={t('common.loading')}
                disabled={!linkUsername.trim() || !linkPassword || loading}
                onAction={handleLink}
              >
                {t('oidcRegister.linkSubmit')}
              </GlassActionButton>
            </form>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); void handleCreate() }} className="space-y-4">
              <p className="text-[13px] leading-relaxed text-muted-foreground">{t('oidcRegister.createDescription')}</p>
              <GlassInput
                autoFocus
                size="lg"
                className="w-full"
                placeholder={t('login.usernamePlaceholder')}
                aria-label={t('login.usernamePlaceholder')}
                autoComplete="username"
                value={newUsername}
                onValueChange={(v) => setNewUsername(v)}
                disabled={loading}
              />
              <GlassInput
                size="lg"
                type="password"
                className="w-full"
                placeholder={t('oidcRegister.passwordPlaceholder')}
                aria-label={t('oidcRegister.passwordPlaceholder')}
                autoComplete="new-password"
                value={newPassword}
                onValueChange={(v) => setNewPassword(v)}
                disabled={loading}
              />
              <GlassInput
                size="lg"
                type="password"
                className="w-full"
                placeholder={t('login.confirmPasswordPlaceholder')}
                aria-label={t('login.confirmPasswordPlaceholder')}
                autoComplete="new-password"
                value={confirmPassword}
                onValueChange={(v) => setConfirmPassword(v)}
                disabled={loading}
              />
              {errorNote}
              <GlassActionButton
                size="lg"
                className="w-full"
                type="button"
                pendingLabel={t('common.loading')}
                disabled={!newUsername.trim() || !newPassword || !confirmPassword || loading}
                onAction={handleCreate}
              >
                {t('oidcRegister.createSubmit')}
              </GlassActionButton>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
