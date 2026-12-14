import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { ScrollArea } from '../ui/scroll-area'
import { MarqueeText } from '../ui/MarqueeText'
import type { UserAgentMemory } from '@momoi/shared/types'

interface MemorySidebarProps {
  agents: Array<{ id: string; name: string; avatar: string }>
  memories: UserAgentMemory[]
  activeAgentId: string | null
  onSelect: (agentId: string) => void
}

/** Memory view sidebar — agent navigation with per-agent memory counts.
 *  Orphaned entries (agent deleted; no FK cascade) get their own tail group
 *  so users can still see and clean up the leftover rows. */
export function MemorySidebar({ agents, memories, activeAgentId, onSelect }: MemorySidebarProps) {
  const { t } = useTranslation()

  const { counts, orphanIds } = useMemo(() => {
    const counts = new Map<string, number>()
    const known = new Set(agents.map((a) => a.id))
    const orphanIds: string[] = []
    for (const m of memories) {
      counts.set(m.agent_id, (counts.get(m.agent_id) || 0) + 1)
      if (!known.has(m.agent_id) && !orphanIds.includes(m.agent_id)) orphanIds.push(m.agent_id)
    }
    return { counts, orphanIds }
  }, [agents, memories])

  const renderRow = (id: string, name: string, avatar: string) => {
    const count = counts.get(id) || 0
    return (
      <button
        key={id}
        className={`flex h-9 w-full min-w-0 items-center gap-2 overflow-hidden rounded-xl px-2.5 text-left text-[13px] transition-colors ${
          activeAgentId === id
            ? 'bg-(--inset-hover) font-medium text-foreground'
            : 'text-muted-foreground hover:text-foreground hover:bg-(--inset-hover)'
        }`}
        onClick={() => onSelect(id)}
      >
        {avatar ? (
          <img src={avatar} alt="" className="w-5 h-5 rounded-full object-cover flex-shrink-0" />
        ) : (
          <div className="w-5 h-5 rounded-full bg-foreground/[0.06] flex items-center justify-center text-xs font-medium flex-shrink-0">
            {name.charAt(0)}
          </div>
        )}
        <MarqueeText text={name} />
        {count > 0 && (
          <span className="ml-auto inline-flex items-center rounded-full bg-foreground/[0.06] text-secondary-foreground px-2 text-xs shrink-0">
            {count}
          </span>
        )}
      </button>
    )
  }

  return (
    <div className="flex h-full w-[188px] shrink-0 flex-col border-r border-border/50 bg-transparent">
      {/* Agent list */}
      <ScrollArea className="flex-1 sidebar-scroll-area">
        <div className="w-full space-y-2 p-3">
          <div className="space-y-0.5">
            {agents.map((a) => renderRow(a.id, a.name, a.avatar))}
          </div>

          {orphanIds.length > 0 && (
            <div>
              <h3 className="mb-1 px-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/75">
                {t('memory.unknownAgent')}
              </h3>
              <div className="space-y-0.5">
                {orphanIds.map((id) => renderRow(id, t('memory.unknownAgent'), ''))}
              </div>
            </div>
          )}

          {agents.length === 0 && orphanIds.length === 0 && (
            <p className="text-sm text-muted-foreground text-center py-8">{t('memory.empty')}</p>
          )}
        </div>
      </ScrollArea>
    </div>
  )
}
