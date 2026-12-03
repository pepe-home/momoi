import { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { Loading } from '@/components/ui/spinner'
import { TabbedDialog } from '@/components/shell/TabbedDialog'

// The whole admin UI (tab content + tabs) loads as ONE chunk through the
// panel barrel — see components/admin/panel.tsx. Most users never visit
// admin settings, so this keeps the ~80 KB (gzip) out of the main bundle
// without fragmenting it into per-tab chunks.
const AdminSettingsDialog = lazy(() =>
  import('@/components/admin/panel').then(m => ({ default: m.AdminSettingsDialog })))

const DEFAULT_ADMIN_TAB = 'gateway'

interface UseAdminPanelOptions {
  isAdminUser: boolean
  standAlone: boolean
  onConfigChanged: () => void
}

export function useAdminPanel({ isAdminUser, standAlone, onConfigChanged }: UseAdminPanelOptions) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<string>(DEFAULT_ADMIN_TAB)

  // Re-fetch app config only when the dialog closes (not on mount)
  const prevOpenRef = useRef(false)
  useEffect(() => {
    if (prevOpenRef.current && !open) {
      onConfigChanged()
    }
    prevOpenRef.current = open
  }, [open, onConfigChanged])

  // Route guard: #/settings/{tab} — shares the tab tree with docs / memories,
  // so only sync when the hash names a settings route; another panel's hash
  // must not close this dialog.
  useEffect(() => {
    const syncAdminRoute = () => {
      const match = window.location.hash.match(/^#\/settings(?:\/(\w+))?$/)
      if (!match) return
      if (!isAdminUser) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search)
        return
      }
      const next = match[1]
      if (next) {
        const normalized = next === 'branding' ? 'experience' : next
        setTab(standAlone && normalized === 'users' ? DEFAULT_ADMIN_TAB : normalized)
      }
      setOpen(true)
    }
    syncAdminRoute()
    window.addEventListener('hashchange', syncAdminRoute)
    return () => window.removeEventListener('hashchange', syncAdminRoute)
  }, [isAdminUser, standAlone])

  const openDialog = useCallback(() => {
    window.history.pushState(null, '', `#/settings/${tab}`)
    setOpen(true)
  }, [tab])

  const close = useCallback(() => {
    setOpen(false)
    if (window.location.hash.startsWith('#/settings')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
  }, [])

  const handleTabChange = useCallback((next: string) => {
    setTab(next)
    window.history.replaceState(null, '', `#/settings/${next}`)
  }, [])

  const dialog = open ? (
    <Suspense fallback={
      <TabbedDialog open title={t('settings.title')} description={t('settings.title')} onClose={close}>
        <Loading className="h-full" size="lg" />
      </TabbedDialog>
    }>
      <AdminSettingsDialog open onClose={close} tab={tab} onTabChange={handleTabChange} standAlone={standAlone} />
    </Suspense>
  ) : null

  return { dialog, open: openDialog, panelOpen: open, close }
}
