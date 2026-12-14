import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, Download, FileText, Folder } from 'lucide-react'
import { ScrollArea } from '../ui/scroll-area'
import { Loading } from '../ui/spinner'
import { api } from '../../lib/api'
import { cn } from '../../lib/utils'
import type { WorkspaceEntry } from '@momoi/shared/types'

interface WorkspacePanelProps {
  /** 当前会话的归属工作区（null = 未分组）：未分组时展示该会话自己的沙箱 */
  workspaceId: string | null
  workspaceName: string | null
  /** 当前会话：沙箱文件按会话 id 寻址（工作区共享时即整个工作区目录） */
  activeConversationId: string | null
}

/** 人类可读文件大小 */
function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function fileUrl(conversationId: string, path: string): string {
  const name = path.split('/').pop() || path
  return `/api/files/${conversationId}/file/${path.split('/').map(encodeURIComponent).join('/')}?name=${encodeURIComponent(name)}`
}

/**
 * 右栏 · 当前工作区产物，以文件树呈现。
 *
 * 数据源是会话沙箱本身：同一 workspace 的会话共享 data/workspaces/ws-<id>，
 * 因此无论从哪里进入看到的都是同一棵树。目录按需展开、懒加载子目录。
 * 没有任何文件时整块留白——空状态不渲染、更不渲染成加载失败。
 */
export function WorkspacePanel({ workspaceId, workspaceName, activeConversationId }: WorkspacePanelProps) {
  const { t } = useTranslation()
  const [loading, setLoading] = useState(true)
  const [rootEntries, setRootEntries] = useState<WorkspaceEntry[]>([])
  // 目录相对路径 → 子项；undefined = 未加载，null = 加载失败（按空目录处理）
  const [childrenByDir, setChildrenByDir] = useState<Record<string, WorkspaceEntry[] | null>>({})
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setRootEntries([])
    setChildrenByDir({})
    setExpanded(new Set())
    if (!activeConversationId) {
      setLoading(false)
      return
    }
    api.listWorkspaceFiles(activeConversationId)
      .then((r) => { if (!cancelled) setRootEntries(r.entries) })
      // 会话尚未落盘等情形按「无产物」处理
      .catch(() => { if (!cancelled) setRootEntries([]) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [activeConversationId, workspaceId])

  const toggleDir = useCallback((path: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
    if (!activeConversationId) return
    setChildrenByDir((prev) => {
      if (path in prev) return prev
      void api.listWorkspaceFiles(activeConversationId, path)
        .then((r) => setChildrenByDir((p) => ({ ...p, [path]: r.entries })))
        .catch(() => setChildrenByDir((p) => ({ ...p, [path]: null })))
      return prev
    })
  }, [activeConversationId])

  const files = rootEntries.filter((e) => e.type === 'file')

  const renderEntries = (entries: WorkspaceEntry[], prefix: string, depth: number): ReactNode =>
    entries
      .slice()
      .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'directory' ? -1 : 1))
      .map((entry) => {
        const path = prefix ? `${prefix}/${entry.name}` : entry.name
        const pad = { paddingLeft: `${8 + depth * 14}px` }
        if (entry.type === 'directory') {
          const open = expanded.has(path)
          const kids = childrenByDir[path]
          return (
            <li key={path}>
              <button
                className="flex w-full min-w-0 items-center gap-1.5 rounded-xl py-1.5 pr-2 text-left text-[13px] transition-colors hover:bg-(--inset-hover) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45"
                style={pad}
                onClick={() => toggleDir(path)}
                aria-expanded={open}
              >
                <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
                <Folder className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{entry.name}</span>
              </button>
              {open && kids && kids.length > 0 && (
                <ul className="space-y-0.5">{renderEntries(kids, path, depth + 1)}</ul>
              )}
            </li>
          )
        }
        return (
          <li key={path}>
            <a
              href={activeConversationId ? fileUrl(activeConversationId, path) : undefined}
              download
              className="group flex min-w-0 items-center gap-2 rounded-xl py-1.5 pr-2 text-[13px] transition-colors hover:bg-(--inset-hover) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45"
              style={pad}
              title={path}
            >
              <FileText className="h-4 w-4 shrink-0 text-muted-foreground" />
              <span className="flex-1 min-w-0 truncate">{entry.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums shrink-0">{formatSize(entry.size)}</span>
              <Download className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
            </a>
          </li>
        )
      })

  return (
    <div className="flex h-full flex-col">
      {/* 标题行：开关与刷新由壳层浮动按钮承担，面板内不再重复 */}
      {/* 标题行：标题 + 文件数纵向堆叠（与左栏顶栏同构），50px 高度对齐 60px 外壳行 */}
      <div className="flex shrink-0 flex-col justify-center border-b border-border/50 px-4" style={{ height: '60px' }}>
        <h2 className="text-sm font-semibold leading-tight truncate">
          {workspaceName || t('artifacts.title')}
        </h2>
        {!loading && rootEntries.length > 0 && (
          <span className="text-xs leading-tight text-muted-foreground tabular-nums truncate">
            {t('artifacts.count', { count: files.length })}
          </span>
        )}
      </div>

      <ScrollArea className="flex-1">
        <div className="p-2.5">
          {loading ? (
            <Loading className="py-16" />
          ) : rootEntries.length > 0 ? (
            <ul className="space-y-0.5">{renderEntries(rootEntries, '', 0)}</ul>
          ) : null}
        </div>
      </ScrollArea>
    </div>
  )
}
