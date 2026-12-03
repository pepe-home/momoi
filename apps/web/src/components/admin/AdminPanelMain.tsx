import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { ArrowLeftRight, Bot, Globe, MessageSquare, Palette, Plus, Puzzle, RotateCcw, Server, Upload, Users } from 'lucide-react'

import { AgentManager, type AgentManagerHandle } from './tabs/AgentManager'
import { GatewaySettings, type GatewaySettingsHandle } from './tabs/GatewaySettings'
import { ExperienceSettings } from './tabs/ExperienceSettings'
import { ConfigTransfer } from './tabs/ConfigTransfer'
import { McpManager, type McpManagerHandle } from './tabs/McpManager'
import { SkillManager, type SkillManagerHandle } from './tabs/SkillManager'
import { ReviewPanel } from './tabs/ReviewPanel'
import { UserManager } from './tabs/UserManager'
import type { GatewaySource } from '@momoi/shared/types'

export const ADMIN_TABS = [
  { value: 'config', labelKey: 'settings.tabConfig', Icon: ArrowLeftRight },
  { value: 'gateway', labelKey: 'settings.tabGateway', Icon: Globe },
  { value: 'experience', labelKey: 'settings.tabExperience', Icon: Palette },
  { value: 'agent', labelKey: 'settings.tabAgent', Icon: Bot },
  { value: 'mcp', labelKey: 'settings.tabMcp', Icon: Server },
  { value: 'skills', labelKey: 'settings.tabSkills', Icon: Puzzle },
  { value: 'users', labelKey: 'settings.tabUsers', Icon: Users },
  { value: 'review', labelKey: 'settings.tabReview', Icon: MessageSquare },
] as const

interface AdminPanelMainProps {
  activeTab: string
  standAlone: boolean
}

/**
 * Admin panel content, hosted inside the tabbed settings dialog.
 *
 * Imported (together with the tab list) only through the panel barrel in
 * `./panel.tsx` — the single lazy-loading boundary for all admin UI.
 * Statically importing the tab components keeps them in one chunk; do not
 * lazy-load individual tabs.
 */
export function AdminPanelMain({ activeTab, standAlone }: AdminPanelMainProps) {
  const { t } = useTranslation()
  const agentRef = useRef<AgentManagerHandle>(null)
  const gatewayRef = useRef<GatewaySettingsHandle>(null)
  const mcpRef = useRef<McpManagerHandle>(null)
  const skillRef = useRef<SkillManagerHandle>(null)
  // 上游类型决定右上角动作：仅自配置时提供「从环境变量加载」；
  // WorkBuddy 的登录入口在凭证面板内，头部不再显示任何动作。
  const [gatewaySource, setGatewaySource] = useState<GatewaySource>('custom')

  const showHeader =
    activeTab === 'agent' || activeTab === 'mcp' || activeTab === 'skills' ||
    (activeTab === 'gateway' && gatewaySource === 'custom')

  const headerActions = (
    <>
      {activeTab === 'agent' && (
        <Button variant="outline" size="sm" onClick={() => agentRef.current?.triggerCreate()}>
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          {t('settings.agentAdd')}
        </Button>
      )}
      {activeTab === 'gateway' && gatewaySource === 'custom' && (
        <Button variant="outline" size="sm" onClick={() => gatewayRef.current?.loadFromEnv()}>
          <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
          {t('settings.gatewayLoadFromEnv')}
        </Button>
      )}
      {activeTab === 'mcp' && (
        <Button variant="outline" size="sm" onClick={() => mcpRef.current?.triggerAdd()}>
          <Plus className="mr-1.5 h-3.5 w-3.5" />
          {t('settings.mcpAddServer')}
        </Button>
      )}
      {activeTab === 'skills' && (
        <Button variant="outline" size="sm" onClick={() => skillRef.current?.triggerUpload()}>
          <Upload className="mr-1.5 h-3.5 w-3.5" />
          {t('settings.uploadSkill')}
        </Button>
      )}
    </>
  )

  return (
    <div className="flex h-full flex-col min-w-0">
      {/* 动作条只在该 tab 有动作时出现，避免空条占位；壳层的标题栏已提供关闭入口 */}
      {showHeader && (
        <div className="flex items-center justify-end px-4 py-3 shrink-0">
          <div className="flex items-center gap-1.5">{headerActions}</div>
        </div>
      )}
      <div className="flex-1 overflow-y-auto min-h-0">
        <div className="max-w-3xl mx-auto px-6 pb-6" style={{ paddingTop: showHeader ? '4px' : '24px' }}>
          {activeTab === 'agent' && <AgentManager ref={agentRef} />}
          {activeTab === 'gateway' && <GatewaySettings ref={gatewayRef} onSourceChange={setGatewaySource} />}
          {activeTab === 'config' && <ConfigTransfer />}
          {activeTab === 'experience' && <ExperienceSettings />}
          {activeTab === 'mcp' && <McpManager ref={mcpRef} />}
          {activeTab === 'skills' && <SkillManager ref={skillRef} />}
          {activeTab === 'users' && !standAlone && <UserManager />}
          {activeTab === 'review' && <ReviewPanel />}
        </div>
      </div>
    </div>
  )
}
