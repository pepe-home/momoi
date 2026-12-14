import { useState, useEffect, useCallback, useMemo, lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { Loading } from '@/components/ui/spinner'
import { TabbedDialog } from '@/components/shell/TabbedDialog'
import { api } from '@/lib/api'
import type { UserAgentMemory } from '@momoi/shared/types'

// Lazy-load memory panel components — most users never visit the memory page.
const MemorySidebar = lazy(() => import('@/components/memory/MemorySidebar').then(m => ({ default: m.MemorySidebar })))
const MemoryManager = lazy(() => import('@/components/memory/MemoryManager').then(m => ({ default: m.MemoryManager })))

interface UseMemoryPanelOptions {
  agents: Array<{ id: string; name: string; avatar: string; voice_enabled?: boolean }>
}

export function useMemoryPanel({ agents }: UseMemoryPanelOptions) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [memoryEntries, setMemoryEntries] = useState<UserAgentMemory[]>([])
  const [memoryAgentId, setMemoryAgentId] = useState<string | null>(null)
  const [memoriesLoading, setMemoriesLoading] = useState(false)

  // Route guard: #/memories/{agentId} — 仅在 hash 指向记忆路由时介入。
  useEffect(() => {
    const syncMemoryRoute = () => {
      const match = window.location.hash.match(/^#\/memories(?:\/([^/]+))?$/)
      if (!match) return
      api.listMemories().then((r) => setMemoryEntries(r.memories)).catch(() => {})
      if (match[1]) setMemoryAgentId(decodeURIComponent(match[1]))
      setOpen(true)
    }
    syncMemoryRoute()
    window.addEventListener('hashchange', syncMemoryRoute)
    return () => window.removeEventListener('hashchange', syncMemoryRoute)
  }, [])

  const refreshMemories = useCallback(() => {
    setMemoriesLoading(true)
    api.listMemories()
      .then((r) => setMemoryEntries(r.memories))
      .catch(() => {})
      .finally(() => setMemoriesLoading(false))
  }, [])

  const openDialog = useCallback(() => {
    api.listMemories().then((r) => {
      setMemoryEntries(r.memories)
      const stillValid = (id: string | null): string | null =>
        id && (agents.some((a) => a.id === id) || r.memories.some((m) => m.agent_id === id)) ? id : null
      setMemoryAgentId((prev) =>
        stillValid(prev) ?? stillValid(r.memories[0]?.agent_id ?? null) ?? agents[0]?.id ?? null
      )
    }).catch(() => {})
    window.history.pushState(null, '', '#/memories')
    setOpen(true)
  }, [agents])

  const close = useCallback(() => {
    setOpen(false)
    if (window.location.hash.startsWith('#/memories')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
  }, [])

  const handleSelectAgent = useCallback((agentId: string) => {
    setMemoryAgentId(agentId)
    window.history.replaceState(null, '', `#/memories/${encodeURIComponent(agentId)}`)
  }, [])

  const activeMemoryAgent = useMemo(() =>
    memoryAgentId && (agents.some((a) => a.id === memoryAgentId) || memoryEntries.some((m) => m.agent_id === memoryAgentId))
      ? memoryAgentId
      : agents[0]?.id ?? null,
    [memoryAgentId, agents, memoryEntries]
  )

  const dialog = (
    <Suspense fallback={
      <TabbedDialog open title={t('memory.title')} description={t('memory.title')} onClose={close}>
        <Loading className="h-full" size="lg" />
      </TabbedDialog>
    }>
      <TabbedDialog open={open} title={t('memory.title')} description={t('memory.title')} onClose={close}>
        <div className="flex h-full min-h-0">
          <MemorySidebar
            agents={agents}
            memories={memoryEntries}
            activeAgentId={activeMemoryAgent}
            onSelect={handleSelectAgent}
          />
          <div className="flex-1 overflow-y-auto min-h-0">
            <div className="mx-auto max-w-3xl px-6 pb-6 pt-6">
              <MemoryManager
                agentId={activeMemoryAgent}
                agent={activeMemoryAgent ? agents.find((a) => a.id === activeMemoryAgent) ?? null : null}
                memories={memoryEntries}
                loading={memoriesLoading}
                onChanged={refreshMemories}
              />
            </div>
          </div>
        </div>
      </TabbedDialog>
    </Suspense>
  )

  return { dialog, open: openDialog, panelOpen: open, close }
}
