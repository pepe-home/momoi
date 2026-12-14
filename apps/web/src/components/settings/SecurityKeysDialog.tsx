import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { startRegistration } from '@simplewebauthn/browser'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../ui/dialog'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { api, type WebauthnCredentialInfo } from '../../lib/api'
import { errT } from '../../i18n'

interface SecurityKeysDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function SecurityKeysDialog({ open, onOpenChange }: SecurityKeysDialogProps) {
  const { t } = useTranslation()
  const [credentials, setCredentials] = useState<WebauthnCredentialInfo[]>([])
  const [keyName, setKeyName] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const load = async () => {
    try {
      const { credentials: list } = await api.listWebauthnCredentials()
      setCredentials(list)
    } catch (err) {
      setError(errT(err))
    }
  }

  useEffect(() => {
    if (open) {
      setError('')
      void load()
    }
  }, [open])

  const addKey = async () => {
    setLoading(true)
    setError('')
    try {
      const options = await api.webauthnRegisterOptions()
      const { challengeKey, ...optionsJSON } = options
      const response = await startRegistration({
        optionsJSON: optionsJSON as unknown as Parameters<typeof startRegistration>[0]['optionsJSON'],
      })
      await api.webauthnRegisterVerify(response, keyName.trim() || undefined, challengeKey)
      setKeyName('')
      await load()
    } catch (err) {
      setError(errT(err))
    } finally {
      setLoading(false)
    }
  }

  const renameKey = async (credential: WebauthnCredentialInfo) => {
    const name = window.prompt(t('securityKeys.renamePrompt'), credential.displayName ?? '')
    if (!name?.trim()) return
    setError('')
    try {
      await api.renameWebauthnCredential(credential.id, name.trim())
      await load()
    } catch (err) {
      setError(errT(err))
    }
  }

  const deleteKey = async (credential: WebauthnCredentialInfo) => {
    if (!window.confirm(t('securityKeys.deleteConfirm'))) return
    setError('')
    try {
      await api.deleteWebauthnCredential(credential.id)
      await load()
    } catch (err) {
      setError(errT(err))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('securityKeys.title')}</DialogTitle>
          <DialogDescription>{t('securityKeys.description')}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {credentials.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('securityKeys.noKeys')}</p>
          ) : (
            credentials.map((cred) => (
              <div key={cred.id} className="flex items-center justify-between rounded-2xl inset-surface px-3 py-2">
                <div className="min-w-0">
                  <span className="text-sm font-medium">
                    {cred.displayName || `${cred.id.slice(0, 12)}…`}
                  </span>
                  <p className="text-xs text-muted-foreground">
                    {cred.deviceType}
                    {cred.backedUp ? ` · ${t('securityKeys.backedUp')}` : ''}
                    {cred.lastUsedAt
                      ? ` · ${t('securityKeys.lastUsed', { date: new Date(cred.lastUsedAt).toLocaleDateString() })}`
                      : ` · ${t('securityKeys.neverUsed')}`}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button variant="ghost" size="sm" onClick={() => void renameKey(cred)}>
                    {t('securityKeys.rename')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:text-destructive"
                    onClick={() => void deleteKey(cred)}
                  >
                    {t('securityKeys.remove')}
                  </Button>
                </div>
              </div>
            ))
          )}

          {error && <p className="text-sm text-destructive">{error}</p>}

          <div className="space-y-2 border-t pt-3">
            <Input
              placeholder={t('securityKeys.keyNamePlaceholder')}
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              disabled={loading}
            />
            <Button className="w-full" onClick={() => void addKey()} disabled={loading}>
              {loading ? t('common.loading') : t('securityKeys.addKey')}
            </Button>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t('common.ok')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
