/**
 * Admin panel barrel — the single lazy-loading boundary for all admin UI.
 *
 * useAdminPanel dynamic-imports ONLY this module; everything below (main pane
 * + all tab components) is statically wired and therefore bundled into one
 * chunk. Admins download the whole panel once on first open instead of a
 * scatter of per-tab chunks. Keep new admin components statically imported
 * from here rather than adding new lazy boundaries.
 */
import { useTranslation } from 'react-i18next'
import { TabbedDialog } from '@/components/shell/TabbedDialog'
import { ADMIN_TABS, AdminPanelMain } from './AdminPanelMain'

interface AdminSettingsDialogProps {
  open: boolean
  onClose: () => void
  tab: string
  onTabChange: (tab: string) => void
  standAlone: boolean
}

export function AdminSettingsDialog({ open, onClose, tab, onTabChange, standAlone }: AdminSettingsDialogProps) {
  const { t } = useTranslation()
  return (
    <TabbedDialog
      open={open}
      title={t('settings.title')}
      description={t('settings.title')}
      tabs={ADMIN_TABS.filter(({ value }) => !(standAlone && value === 'users')).map(({ value, labelKey, Icon }) => ({
        value,
        label: t(labelKey),
        Icon,
      }))}
      activeTab={tab}
      onTabChange={onTabChange}
      onClose={onClose}
    >
      <AdminPanelMain activeTab={tab} standAlone={standAlone} />
    </TabbedDialog>
  )
}
