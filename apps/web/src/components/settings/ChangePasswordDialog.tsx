import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '../ui/dialog'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { api } from '../../lib/api'
import { isApiError } from '../../lib/apiError'
import { errT } from '../../i18n'

const MIN_PASSWORD = 8

interface ChangePasswordDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ChangePasswordDialog({ open, onOpenChange }: ChangePasswordDialogProps) {
  const { t } = useTranslation()
  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [success, setSuccess] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!oldPassword) {
      setError(t('changePassword.oldPasswordRequired'))
      return
    }
    if (newPassword.length < MIN_PASSWORD) {
      setError(t('changePassword.newPasswordError'))
      return
    }
    if (newPassword !== confirmPassword) {
      setError(t('changePassword.confirmPasswordError'))
      return
    }

    setLoading(true)
    setError('')
    try {
      await api.changePassword(oldPassword, newPassword)
      setSuccess(true)
      setTimeout(() => {
        handleReset()
        onOpenChange(false)
      }, 1500)
    } catch (err) {
      if (isApiError(err) && err.code === 'AUTH_INVALID_CURRENT_PASSWORD') {
        setError(t('changePassword.oldPasswordWrong'))
      } else if (isApiError(err) && err.code === 'USER_PASSWORD_FORMAT') {
        setError(t('changePassword.newPasswordError'))
      } else {
        setError(errT(err))
      }
    } finally {
      setLoading(false)
    }
  }

  const handleReset = () => {
    setOldPassword('')
    setNewPassword('')
    setConfirmPassword('')
    setError('')
    setSuccess(false)
  }

  const handleClose = () => {
    handleReset()
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('changePassword.title')}</DialogTitle>
          <DialogDescription>{t('changePassword.description')}</DialogDescription>
        </DialogHeader>

        {success ? (
          <div className="py-4 text-center">
            <p className="text-sm text-green-600">{t('changePassword.success')}</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <label className="text-sm font-medium">{t('changePassword.oldPassword')}</label>
              <Input
                type="password"
                placeholder={t('changePassword.passwordPlaceholder')}
                value={oldPassword}
                onChange={(e) => setOldPassword(e.target.value)}
                disabled={loading}
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">{t('changePassword.newPassword')}</label>
              <Input
                type="password"
                placeholder={t('changePassword.newPasswordPlaceholder')}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                disabled={loading}
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium">{t('changePassword.confirmPassword')}</label>
              <Input
                type="password"
                placeholder={t('changePassword.confirmPasswordPlaceholder')}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                disabled={loading}
              />
            </div>

            {error && <p className="text-sm text-destructive">{error}</p>}

            <div className="flex gap-2">
              <Button type="button" variant="outline" className="flex-1" onClick={handleClose} disabled={loading}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" className="flex-1" disabled={loading || !oldPassword || !newPassword || !confirmPassword}>
                {loading ? t('common.loading') : t('common.save')}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
