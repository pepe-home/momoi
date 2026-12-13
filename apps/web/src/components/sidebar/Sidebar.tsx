import React, { useState, useRef, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { ScrollArea } from '../ui/scroll-area'
import { Button } from '../ui/button'
import { MarqueeText } from '../ui/MarqueeText'
import { Plus, MessageSquare, MessagesSquare, MoreVertical, Download, Trash2, Pencil, Settings, Users, LogOut, Key, KeyRound, Link, PencilLine, Languages, SunMoon, Wrench, Smartphone, GitMerge, BookOpen, Brain, Map, Scale, FolderPlus, ChevronDown, ChevronRight, Archive } from 'lucide-react'
import { Coins, Info } from 'lucide-react'
import { avatarColor, nameInitial } from '../../lib/avatar'
import { useTranslation } from 'react-i18next'
import type { Conversation, Workspace } from '@momoi/shared/types'
import { api } from '../../lib/api'
import type { Theme } from '../../hooks/useTheme'

interface SidebarProps {
  conversations: Conversation[]
  workspaces: Workspace[]
  activeId: string | null
  onSelect: (id: string) => void
  /** 新建会话；传工作区 id 表示归属该分组，传空串 = 未分组 */
  onNew: (workspaceId?: string) => void
  onRename: (id: string, title: string) => void
  /** 归档会话（服务端软删除：从列表移除、自动解绑 IM，数据保留） */
  onArchive: (id: string) => void
  onExport: (id: string) => void
  /** 打开会话搜索对话框 */
  /** 打开关于对话框（原 GitHub 图标位） */
  onAbout?: () => void
  /** 新建工作区 */
  onNewWorkspace: () => void
  /** 重命名工作区 */
  onRenameWorkspace: (id: string, name: string) => void
  /** 删除工作区：成员会话变为未分组（workspace_id 悬空），文件保留 */
  onDeleteWorkspace: (id: string) => void
  onMerge?: (convId: string) => void
  onManageGroupAgents?: (convId: string) => void
  onManageWorldMembers?: (convId: string) => void
  onEditWorldLaws?: (convId: string) => void
  onContinueOnIm?: (convId: string, agentId: string) => void

  currentUser: string
  onChangePassword?: () => void
  onChangeUsername?: () => void
  onManageSecurityKeys?: () => void
  onLinkAccount?: () => void
  onLogout?: () => void
  language?: string
  onLanguageChange?: (lang: string) => void
  theme?: Theme
  onThemeChange?: (theme: Theme) => void
  onAdminSettings?: () => void
  onDocs?: () => void
  onMemory?: () => void

  /** Stand-alone mode: show a badge next to the app name. */
  standAlone?: boolean
  /** 未读计数：conversation_id → 未读 assistant 消息数 */
  unreadCounts?: Record<string, number>
}

type MenuState =
  | { kind: 'conv'; convId: string; anchorRect: DOMRect }
  | { kind: 'ws'; wsId: string; anchorRect: DOMRect }

// ConversationTitle is now MarqueeText from ../ui/MarqueeText

export const Sidebar = React.memo(function Sidebar({ conversations, workspaces, activeId, onSelect, onNew, onRename, onArchive, onExport, onNewWorkspace, onRenameWorkspace, onDeleteWorkspace, onMerge, onManageGroupAgents, onManageWorldMembers, onEditWorldLaws, onContinueOnIm, currentUser, onAbout, onChangePassword, onChangeUsername, onManageSecurityKeys, onLinkAccount, onLogout, language, onLanguageChange, theme, onThemeChange, onAdminSettings, onDocs, onMemory, standAlone, unreadCounts }: SidebarProps) {
  const LANGUAGE_OPTIONS = ['zh-CN', 'en', 'ja'] as const
  const { t, i18n } = useTranslation()
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  /** 工作区行内重命名（复刻会话重命名交互） */
  const [renamingWsId, setRenamingWsId] = useState<string | null>(null)
  const [wsRenameValue, setWsRenameValue] = useState('')
  /** 工作区折叠状态（持久化到 localStorage） */
  const [wsCollapsed, setWsCollapsed] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem('momoi_ws_collapsed') || '{}') } catch { return {} }
  })
  const inputRef = useRef<HTMLInputElement>(null)
  const wsInputRef = useRef<HTMLInputElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const userPopoverRef = useRef<HTMLDivElement>(null)
  const settingsPopoverRef = useRef<HTMLDivElement>(null)
  const userBtnRef = useRef<HTMLButtonElement>(null)
  const settingsBtnRef = useRef<HTMLButtonElement>(null)
  const [userPopoverOpen, setUserPopoverOpen] = useState(false)
  const [settingsPopoverOpen, setSettingsPopoverOpen] = useState(false)

  /** 积分余额（用户菜单首项）：首次打开菜单时拉取一次，之后复用。
   *  失败静默——余额显示失败不该影响菜单本身。 */
  const [quota, setQuota] = useState<import('@momoi/shared/types').MyQuotaInfo | null>(null)
  /** 余额读取失败：菜单照常可用，但余额位要显示「—」并说明，而不是整块消失 */
  const [quotaFailed, setQuotaFailed] = useState(false)
  const quotaFetchedRef = useRef(false)
  useEffect(() => {
    if (!userPopoverOpen || standAlone || quotaFetchedRef.current) return
    quotaFetchedRef.current = true
    api.getMe()
      .then((r) => { setQuota(r.quota ?? null); setQuotaFailed(false) })
      .catch(() => setQuotaFailed(true))
  }, [userPopoverOpen, standAlone])

  /** 未分组 = 无 workspace_id，或指向已删除的工作区（悬空防御——删除工作区后
   *  成员会话的 workspace_id 原样保留，按未分组渲染但沙箱仍锚定原目录） */
  const ungrouped = conversations.filter(
    (c) => !c.workspace_id || !workspaces.some((w) => w.id === c.workspace_id),
  )
  const membersOf = useCallback(
    (wsId: string) => conversations.filter((c) => c.workspace_id === wsId),
    [conversations],
  )

  const toggleCollapse = useCallback((wsId: string) => {
    setWsCollapsed((prev) => {
      const next = { ...prev, [wsId]: !prev[wsId] }
      try { localStorage.setItem('momoi_ws_collapsed', JSON.stringify(next)) } catch { /* 私有模式等场景忽略 */ }
      return next
    })
  }, [])

  // Stand-alone mode passes none of the user-menu callbacks: the popover would
  // be an empty box, so the user button only displays the identity.
  const userMenuHasItems = !!(onChangeUsername || onChangePassword || onManageSecurityKeys || onLinkAccount || onLogout)

  const closeMenu = useCallback(() => setMenu(null), [])

  const closeAllPopovers = useCallback(() => {
    setUserPopoverOpen(false)
    setSettingsPopoverOpen(false)
  }, [])

  const startRename = useCallback((conv: Conversation) => {
    setRenamingId(conv.id)
    setRenameValue(conv.title)
    closeMenu()
    // Focus input on next render
    requestAnimationFrame(() => inputRef.current?.select())
  }, [closeMenu])

  const commitRename = useCallback(() => {
    if (renamingId) {
      const trimmed = renameValue.trim()
      if (trimmed) {
        onRename(renamingId, trimmed)
      }
    }
    setRenamingId(null)
    setRenameValue('')
  }, [renamingId, renameValue, onRename])

  const cancelRename = useCallback(() => {
    setRenamingId(null)
    setRenameValue('')
  }, [])

  const startWsRename = useCallback((ws: Workspace) => {
    setRenamingWsId(ws.id)
    setWsRenameValue(ws.name)
    closeMenu()
    requestAnimationFrame(() => wsInputRef.current?.select())
  }, [closeMenu])

  const commitWsRename = useCallback(() => {
    if (renamingWsId) {
      const trimmed = wsRenameValue.trim()
      if (trimmed) {
        onRenameWorkspace(renamingWsId, trimmed)
      }
    }
    setRenamingWsId(null)
    setWsRenameValue('')
  }, [renamingWsId, wsRenameValue, onRenameWorkspace])

  const cancelWsRename = useCallback(() => {
    setRenamingWsId(null)
    setWsRenameValue('')
  }, [])

  // Close on outside click / scroll / resize / Escape
  useEffect(() => {
    if (!menu) return
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) closeMenu()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeMenu() }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('touchstart', onPointerDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', closeMenu)
    // Also close when the scroll area scrolls (parent reflows)
    const scroller = document.querySelector('[data-radix-scroll-area-viewport]')
    scroller?.addEventListener('scroll', closeMenu)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('touchstart', onPointerDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', closeMenu)
      scroller?.removeEventListener('scroll', closeMenu)
    }
  }, [menu, closeMenu])

  // Close popovers on outside click / Escape
  useEffect(() => {
    if (!userPopoverOpen && !settingsPopoverOpen) return
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node
      if (userPopoverRef.current && !userPopoverRef.current.contains(target) &&
          !userBtnRef.current?.contains(target)) {
        setUserPopoverOpen(false)
      }
      if (settingsPopoverRef.current && !settingsPopoverRef.current.contains(target) &&
          !settingsBtnRef.current?.contains(target)) {
        setSettingsPopoverOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeAllPopovers() }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('touchstart', onPointerDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', closeAllPopovers)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('touchstart', onPointerDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', closeAllPopovers)
    }
  }, [userPopoverOpen, settingsPopoverOpen, closeAllPopovers])

  /** 单条会话行（工作区分组 / 未分组平铺同源渲染） */
  const renderConversationItem = (conv: Conversation) => (
    <div
      key={conv.id}
      className={`group flex items-center gap-2 px-3 py-2 rounded-md cursor-pointer transition-colors relative ${
        activeId === conv.id
          ? 'bg-accent text-accent-foreground'
          : 'hover:bg-accent/50'
      }`}
      onClick={() => { if (renamingId !== conv.id) onSelect(conv.id) }}
    >
      {/* IM 绑定指示灯：相对图标容器定位，正下方居中 */}
      <span className="relative flex-shrink-0">
        {conv.type === 'world' ? (
          <Map className="h-4 w-4" />
        ) : conv.type === 'group' ? (
          <MessagesSquare className="h-4 w-4" />
        ) : (
          <MessageSquare className="h-4 w-4" />
        )}
        <span className="absolute left-1/2 -translate-x-1/2 top-full -mt-0.5 flex justify-center gap-px">
          {(conv.wechat_bound === 1) && (
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-green-500" title="微信" />
          )}
          {(conv.qq_bound === 1) && (
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-blue-500" title="QQ" />
          )}
        </span>
      </span>
      {renamingId === conv.id ? (
        <input
          ref={inputRef}
          className="flex-1 text-sm bg-background border rounded px-2 py-0.5 outline-none focus:ring-1 focus:ring-ring"
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          onBlur={commitRename}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitRename()
            if (e.key === 'Escape') cancelRename()
          }}
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <MarqueeText text={conv.title === "New Chat" ? t("sidebar.newChat") : conv.title} />
      )}
      {(conv as any).type === 'group' && (conv as any).agent_count > 0 && (
        <span className="text-xs text-muted-foreground/60 flex-shrink-0">
          ({(conv as any).agent_count + 1})
        </span>
      )}
      {unreadCounts?.[conv.id] && unreadCounts[conv.id] > 0 && activeId !== conv.id && (
        <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-xs leading-none flex-shrink-0">
          {unreadCounts[conv.id] > 99 ? '99+' : unreadCounts[conv.id]}
        </span>
      )}
      {renamingId !== conv.id && (
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 flex-shrink-0 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100 group-focus-within:opacity-100"
          onClick={(e) => {
            e.stopPropagation()
            const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
            setMenu((prev) => prev?.kind === 'conv' && prev.convId === conv.id ? null : { kind: 'conv', convId: conv.id, anchorRect: rect })
          }}
        >
          <MoreVertical className="h-3 w-3" />
        </Button>
      )}
    </div>
  )

  /** 「新建」行：每个列表的第一项都是它，不再在别处给出同类按钮 */
  const renderCreateRow = (label: string, onCreate: () => void, Icon: typeof Plus) => (
    <button
      key={label}
      type="button"
      onClick={onCreate}
      className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
    >
      <Icon className="h-4 w-4 flex-shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  )

  return (
    <div className="flex flex-col h-full w-72 bg-card">
      {/* 顶部留白：控件由壳层浮动绘制；app 名与 logo 移入「关于」对话框 */}
      <div className="shrink-0 border-b" style={{ height: '60px' }} aria-hidden="true" />

      {/* 列表标题：本节内的「新建」动作统一放在列表首项，标题行不再放按钮 */}
      <div className="px-4 pt-2 pb-1">
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
          {t('sidebar.workspace')}
        </span>
      </div>

      {/* Workspace folders + ungrouped flat list */}
      <ScrollArea className="flex-1 sidebar-scroll-area">
        <div className="px-2 pb-2 space-y-1">
          {renderCreateRow(t('sidebar.newWorkspace'), onNewWorkspace, FolderPlus)}
          {workspaces.map((ws) => {
            const members = membersOf(ws.id)
            const collapsed = !!wsCollapsed[ws.id]
            return (
              <div key={ws.id}>
                <div
                  className={`group flex items-center gap-2 px-2 py-2 rounded-md cursor-pointer transition-colors text-sm ${
                    renamingWsId === ws.id ? 'bg-accent/50' : 'hover:bg-accent/50'
                  }`}
                  onClick={() => { if (renamingWsId !== ws.id) toggleCollapse(ws.id) }}
                >
                  {/* 箭头（折叠/展开）已表明这一行不是会话，无需再放文件夹图标 */}
                  {collapsed
                    ? <ChevronRight className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
                    : <ChevronDown className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />}
                  {renamingWsId === ws.id ? (
                    <input
                      ref={wsInputRef}
                      className="flex-1 min-w-0 text-sm bg-background border rounded px-2 py-0.5 outline-none focus:ring-1 focus:ring-ring"
                      value={wsRenameValue}
                      onChange={(e) => setWsRenameValue(e.target.value)}
                      onBlur={commitWsRename}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitWsRename()
                        if (e.key === 'Escape') cancelWsRename()
                      }}
                      onClick={(e) => e.stopPropagation()}
                    />
                  ) : (
                    <span className="flex-1 min-w-0 truncate">{ws.name}</span>
                  )}
                  {members.length > 0 && (
                    <span className="text-xs text-muted-foreground/60 flex-shrink-0">({members.length})</span>
                  )}
                  {renamingWsId !== ws.id && (
                    <span className="flex items-center gap-1 flex-shrink-0 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 group-focus-within:opacity-100">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        onClick={(e) => {
                          e.stopPropagation()
                          const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
                          setMenu((prev) => prev?.kind === 'ws' && prev.wsId === ws.id ? null : { kind: 'ws', wsId: ws.id, anchorRect: rect })
                        }}
                      >
                        <MoreVertical className="h-3 w-3" />
                      </Button>
                    </span>
                  )}
                </div>
                {/* 展开态：一枚浅色竖线（树形引导线）+ 其下会话的强制缩进。
                    线心落在箭头中点正下方——列表容器 px-2 + 工作区行 px-2 + 箭头宽
                    14px÷2 = 距侧栏左缘 23px；本容器左缘已在 8px 处，故再缩进 15px。
                    会话额外 pl-2，使高亮块与竖线之间留出呼吸位。 */}
                {!collapsed && (
                  <div className="ml-[15px] border-l border-border/60 pl-2 space-y-1">
                    {renderCreateRow(t('sidebar.newChat'), () => onNew(ws.id), Plus)}
                    {members.map(renderConversationItem)}
                  </div>
                )}
              </div>
            )
          })}
          {/* 未分组平铺列表（含删除工作区后的悬空会话）。
              「未分组」是与「工作区」平等的小节标题，不是工作区的下级：字号/字重/大小写/
              颜色一律与上方「工作区」标题同款（全量 text-muted-foreground，不用 /70 浅色）；
              左缩进也对齐到同一列——本容器已有 px-2，故此处再加 px-2 = 16px，与「工作区」
              标题的 px-4 等宽。无工作区时同样显示（此时工作区小节由占位文案顶替）。 */}
          <div className="px-2 pt-2 pb-1">
            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
              {t('sidebar.ungrouped')}
            </span>
          </div>
          {renderCreateRow(t('sidebar.newChat'), () => onNew(''), Plus)}
          {ungrouped.map(renderConversationItem)}
        </div>
      </ScrollArea>

      {/* Context menu (portal to escape scroll/overflow) */}
      {menu?.kind === 'conv' && createPortal(
        <div
          ref={menuRef}
          className="fixed z-[9999] w-40 rounded-md border bg-popover p-1 shadow-md animate-in fade-in-0 zoom-in-95"
          style={{
            top: menu.anchorRect.bottom + 4,
            left: Math.max(8, menu.anchorRect.right - 160),
          }}
        >
          {/* 世界：编辑世界、世界成员 开头 */}
          {(conversations.find((c) => c.id === menu.convId))?.type === 'world' && onEditWorldLaws && (
            <button
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
              onClick={() => { onEditWorldLaws(menu.convId); closeMenu() }}
            >
              <Scale className="h-3.5 w-3.5" />
              {t('workflow.editWorld')}
            </button>
          )}
          {(conversations.find((c) => c.id === menu.convId))?.type === 'world' && onManageWorldMembers && (
            <button
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
              onClick={() => { onManageWorldMembers(menu.convId); closeMenu() }}
            >
              <Users className="h-3.5 w-3.5" />
              {t('sidebar.worldMembers')}
            </button>
          )}
          {/* 私聊：在 IM 上继续 开头 */}
          {(conversations.find((c) => c.id === menu.convId) as any)?.type === 'direct' && onContinueOnIm && (
            <button
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
              onClick={() => { const c = conversations.find((c) => c.id === menu.convId); onContinueOnIm(menu.convId, (c as any)?.agent_id || ''); closeMenu() }}
            >
              <Smartphone className="h-3.5 w-3.5" />
              {t('sidebar.continueOnIm')}
            </button>
          )}
          {/* 群聊：群成员、合并群聊 开头 */}
          {(conversations.find((c) => c.id === menu.convId) as any)?.type === 'group' && !(conversations.find((c) => c.id === menu.convId) as any)?.qq_bound && onManageGroupAgents && (
            <button
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
              onClick={() => { onManageGroupAgents(menu.convId); closeMenu() }}
            >
              <Users className="h-3.5 w-3.5" />
              {t('sidebar.groupMembers')}
            </button>
          )}
          {(conversations.find((c) => c.id === menu.convId) as any)?.type === 'group' && onMerge && (
            <button
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
              onClick={() => { onMerge(menu.convId); closeMenu() }}
            >
              <GitMerge className="h-3.5 w-3.5" />
              {t('sidebar.mergeGroupChat')}
            </button>
          )}
          {/* 三者通用：重命名、另存为 Markdown、归档 始终排在最后 */}
          <button
            className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
            onClick={() => {
              const conv = conversations.find((c) => c.id === menu.convId)
              if (conv) startRename(conv)
            }}
          >
            <Pencil className="h-3.5 w-3.5" />
            {t('sidebar.rename')}
          </button>
          <button
            className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
            onClick={() => { onExport(menu.convId); closeMenu() }}
          >
            <Download className="h-3.5 w-3.5" />
            {t('sidebar.saveAsMd')}
          </button>
          <button
            className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm text-destructive hover:bg-destructive/10 transition-colors"
            onClick={() => { onArchive(menu.convId); closeMenu() }}
          >
            <Archive className="h-3.5 w-3.5" />
            {t('sidebar.archive')}
          </button>
        </div>,
        document.body,
      )}

      {/* Workspace menu (portal) */}
      {menu?.kind === 'ws' && createPortal(
        <div
          ref={menuRef}
          className="fixed z-[9999] w-40 rounded-md border bg-popover p-1 shadow-md animate-in fade-in-0 zoom-in-95"
          style={{
            top: menu.anchorRect.bottom + 4,
            left: Math.max(8, menu.anchorRect.right - 160),
          }}
        >
          <button
            className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
            onClick={() => {
              const ws = workspaces.find((w) => w.id === menu.wsId)
              if (ws) startWsRename(ws)
            }}
          >
            <Pencil className="h-3.5 w-3.5" />
            {t('sidebar.renameWorkspace')}
          </button>
          <button
            className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm text-destructive hover:bg-destructive/10 transition-colors"
            onClick={() => { onDeleteWorkspace(menu.wsId); closeMenu() }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('sidebar.deleteWorkspace')}
          </button>
        </div>,
        document.body,
      )}

      {/* Bottom bar — user info + settings */}
      <div className="border-t flex items-center justify-between px-3" style={{ height: '60px' }}>
        {/* Left: user button with popover */}
        <button
          ref={userBtnRef}
          className="flex items-center gap-2 min-w-0 hover:bg-accent/50 rounded-md px-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => { setSettingsPopoverOpen(false); if (userMenuHasItems) setUserPopoverOpen(!userPopoverOpen) }}
        >
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold leading-none"
            style={avatarColor(currentUser)}
          >
            {nameInitial(currentUser)}
          </span>
          <span className="text-sm truncate">{currentUser}</span>
        </button>

        {/* Right: GitHub + settings button with popover（GitHub 从顶栏下移至此，
            置于设置左侧；样式沿用顶栏那枚，与设置按钮同尺寸同色） */}
        <span className="flex items-center gap-1">
          {onAbout && (
            <button
              type="button"
              onClick={() => { closeAllPopovers(); onAbout() }}
              title={t('about.title')}
              aria-label={t('about.title')}
              className="h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Info className="h-4 w-4" />
            </button>
          )}
          <button
            ref={settingsBtnRef}
            className="h-8 w-8 inline-flex items-center justify-center rounded-md hover:bg-accent/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => { setUserPopoverOpen(false); setSettingsPopoverOpen(!settingsPopoverOpen) }}
          >
            <Settings className="h-4 w-4 text-muted-foreground" />
          </button>
        </span>
      </div>

      {/* User popover */}
      {userPopoverOpen && createPortal(
        <div
          ref={userPopoverRef}
          className="fixed z-[9999] w-40 rounded-md border bg-popover p-1 shadow-md animate-in fade-in-0 zoom-in-95"
          style={{
            bottom: '68px',
            left: '12px',
          }}
        >
          {/* 积分余额：菜单首项，比其余条目更大更醒目（只读展示，不可点击） */}
          {!standAlone && (quota || quotaFailed) && (
            <div className="mb-1 rounded-sm bg-accent/40 px-3 py-2">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Coins className="h-3.5 w-3.5" />
                {t('menu.creditBalance')}
              </div>
              <div className="mt-1 flex items-baseline gap-1">
                {quotaFailed ? (
                  <span className="text-sm text-muted-foreground">{t('common.notAvailable')}</span>
                ) : (
                  <>
                    <span className="text-lg font-semibold leading-none tabular-nums">
                      {quota!.remaining_credits === null ? '∞' : quota!.remaining_credits.toFixed(2)}
                    </span>
                    {quota!.limit_credits !== null && (
                      <span className="text-xs text-muted-foreground tabular-nums">/ {quota!.limit_credits.toFixed(2)}</span>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
          {onChangeUsername && (
            <button
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
              onClick={() => { closeAllPopovers(); onChangeUsername() }}
            >
              <PencilLine className="h-3.5 w-3.5" />
              {t('menu.changeUsername')}
            </button>
          )}
          {onChangePassword && (
            <button
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
              onClick={() => { closeAllPopovers(); onChangePassword() }}
            >
              <Key className="h-3.5 w-3.5" />
              {t('menu.changePassword')}
            </button>
          )}
          {onManageSecurityKeys && (
            <button
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
              onClick={() => { closeAllPopovers(); onManageSecurityKeys() }}
            >
              <KeyRound className="h-3.5 w-3.5" />
              {t('menu.securityKeys')}
            </button>
          )}
          {onLinkAccount && (
            <button
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
              onClick={() => { closeAllPopovers(); onLinkAccount() }}
            >
              <Link className="h-3.5 w-3.5" />
              {t('menu.linkAccount')}
            </button>
          )}
          {onLogout && (
            <button
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm text-destructive hover:bg-destructive/10 transition-colors"
              onClick={() => { closeAllPopovers(); onLogout() }}
            >
              <LogOut className="h-3.5 w-3.5" />
              {t('menu.logout')}
            </button>
          )}
        </div>,
        document.body,
      )}

      {/* Settings popover */}
      {settingsPopoverOpen && createPortal(
        <div
          ref={settingsPopoverRef}
          className="fixed z-[9999] w-44 rounded-md border bg-popover p-1 shadow-md animate-in fade-in-0 zoom-in-95"
          style={{
            bottom: '68px',
            left: '100px',
          }}
        >
          {/* Language — cycle through options */}
          <button
            className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
            onClick={() => {
              const idx = (LANGUAGE_OPTIONS as readonly string[]).indexOf(language ?? 'zh-CN')
              onLanguageChange?.((LANGUAGE_OPTIONS as readonly string[])[(idx + 1) % LANGUAGE_OPTIONS.length])
            }}
          >
            <Languages className="h-3.5 w-3.5" />
            <span className="flex-1 text-left">{t('menu.language')}</span>
            <span className="text-xs text-muted-foreground">
              {{ 'zh-CN': t('menu.languageZhCN'), en: t('menu.languageEn'), ja: t('menu.languageJa') }[(language as string) ?? 'zh-CN']}
            </span>
          </button>

          {/* Theme — cycle light/dark */}
          <button
            className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
            onClick={() => onThemeChange?.(theme === 'dark' ? 'light' : 'dark')}
          >
            <SunMoon className="h-3.5 w-3.5" />
            <span className="flex-1 text-left">{t('menu.theme')}</span>
            <span className="text-xs text-muted-foreground">
              {theme === 'dark' ? t('menu.themeDark') : t('menu.themeLight')}
            </span>
          </button>

          {/* Docs */}
          {onDocs && (
            <button
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
              onClick={() => { closeAllPopovers(); onDocs() }}
            >
              <BookOpen className="h-3.5 w-3.5" />
              <span className="flex-1 text-left">{t('menu.docs')}</span>
            </button>
          )}
          {/* Memory management */}
          {onMemory && (
            <button
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
              onClick={() => { closeAllPopovers(); onMemory() }}
            >
              <Brain className="h-3.5 w-3.5" />
              <span className="flex-1 text-left">{t('menu.memory')}</span>
            </button>
          )}
          {/* Admin settings */}
          {onAdminSettings && (
            <button
              className="flex w-full items-center gap-2 rounded-sm px-2 py-2 text-sm hover:bg-accent/60 transition-colors"
              onClick={() => { closeAllPopovers(); onAdminSettings() }}
            >
              <Wrench className="h-3.5 w-3.5" />
              <span className="flex-1 text-left">{t('menu.adminSettings')}</span>
            </button>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
})
