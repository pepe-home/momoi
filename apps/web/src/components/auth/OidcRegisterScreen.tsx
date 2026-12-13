import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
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

  const handleLink = async (e: React.FormEvent) => {
    e.preventDefault()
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
    } finally {
      setLoading(false)
    }
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newUsername.trim()) return
    if (newPassword.length < MIN_PASSWORD) {
      setError(t('oidcRegister.passwordFormatError'))
      return
    }
    if (newPassword !== confirmPassword) {
      setError(t('oidcRegister.passwordMismatch'))
      return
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
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex items-center justify-center h-screen bg-background">
      <div className="w-full max-w-sm p-6 space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-2xl font-bold">{t('oidcRegister.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('oidcRegister.subtitle')}</p>
        </div>

        <div className="flex border-b">
          <button
            className={`flex-1 pb-2 text-sm font-medium border-b-2 transition-colors ${tab === 'link' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
            onClick={() => { setTab('link'); setError('') }}
          >
            {t('oidcRegister.linkTab')}
          </button>
          <button
            className={`flex-1 pb-2 text-sm font-medium border-b-2 transition-colors ${tab === 'create' ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
            onClick={() => { setTab('create'); setError('') }}
          >
            {t('oidcRegister.createTab')}
          </button>
        </div>

        {tab === 'link' ? (
          <form onSubmit={handleLink} className="space-y-4">
            <p className="text-sm text-muted-foreground">{t('oidcRegister.linkDescription')}</p>
            <Input
              autoFocus
              placeholder={t('login.usernamePlaceholder')}
              value={linkUsername}
              onChange={(e) => setLinkUsername(e.target.value)}
              disabled={loading}
            />
            <Input
              type="password"
              placeholder={t('oidcRegister.passwordPlaceholder')}
              value={linkPassword}
              onChange={(e) => setLinkPassword(e.target.value)}
              disabled={loading}
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={!linkUsername.trim() || !linkPassword || loading}>
              {loading ? t('common.loading') : t('oidcRegister.linkSubmit')}
            </Button>
          </form>
        ) : (
          <form onSubmit={handleCreate} className="space-y-4">
            <p className="text-sm text-muted-foreground">{t('oidcRegister.createDescription')}</p>
            <Input
              autoFocus
              placeholder={t('login.usernamePlaceholder')}
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              disabled={loading}
            />
            <Input
              type="password"
              placeholder={t('oidcRegister.passwordPlaceholder')}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              disabled={loading}
            />
            <Input
              type="password"
              placeholder={t('login.confirmPasswordPlaceholder')}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              disabled={loading}
            />
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={!newUsername.trim() || !newPassword || !confirmPassword || loading}>
              {loading ? t('common.loading') : t('oidcRegister.createSubmit')}
            </Button>
          </form>
        )}
      </div>
    </div>
  )
}
