import React, { useState, useRef, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { ScrollArea } from '../ui/scroll-area'
import { Button } from '../ui/button'
import { MarqueeText } from '../ui/MarqueeText'
import { GlassButtonGroup, GlassButtonGroupItem } from '../liquid-glass'
import { Plus, MessageSquare, MessagesSquare, MoreVertical, Download, Trash2, Pencil, Settings, Users, LogOut, Key, KeyRound, Link, PencilLine, Languages, SunMoon, Wrench, Smartphone, GitMerge, BookOpen, Brain, Map, Scale, FolderPlus, ChevronDown, ChevronRight, Archive, Search, PanelLeftClose } from 'lucide-react'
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
  /** 侧栏顶部的应用名（标题行） */
  appName?: string
  /** 收起本栏：控件属于它控制的面板，不浮在面板之上 */
  onToggleSidebar?: () => void
  /** 打开会话搜索 */
  onOpenSearch?: () => void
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

/** 行内与菜单项共用的材质与状态：一处定义，全栏一致 */
const MENU_PANEL = 'panel fixed z-[9999] overflow-hidden rounded-[20px] p-1.5 animate-[menu-in_180ms_cubic-bezier(.2,.8,.2,1)]'
const MENU_ITEM = 'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] text-foreground/90 transition-colors hover:bg-foreground/[0.06]'
const MENU_ITEM_DANGER = 'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-[13px] text-destructive transition-colors hover:bg-destructive/10'
const ROW_ACTIVE = 'bg-(--inset-hover) text-foreground shadow-[0_1px_2px_rgba(20,34,64,0.06)] ring-1 ring-black/[0.04] dark:ring-white/10'
const ROW_IDLE = 'text-foreground/85 hover:bg-foreground/[0.05]'

export const Sidebar = React.memo(function Sidebar({ conversations, workspaces, activeId, onSelect, onNew, onRename, onArchive, onExport, onNewWorkspace, onRenameWorkspace, onDeleteWorkspace, onMerge, onManageGroupAgents, onManageWorldMembers, onEditWorldLaws, onContinueOnIm, currentUser, appName, onToggleSidebar, onOpenSearch, onAbout, onChangePassword, onChangeUsername, onManageSecurityKeys, onLinkAccount, onLogout, language, onLanguageChange, theme, onThemeChange, onAdminSettings, onDocs, onMemory, standAlone, unreadCounts }: SidebarProps) {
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
      className={`group relative flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-[9px] text-[13px] transition-colors ${
        activeId === conv.id ? ROW_ACTIVE : ROW_IDLE
      }`}
      onClick={() => { if (renamingId !== conv.id) onSelect(conv.id) }}
    >
      {/* IM 绑定指示灯：相对图标容器定位，正下方居中 */}
      <span className="relative flex-shrink-0">
        {conv.type === 'world' ? (
          <Map className="h-4 w-4 text-muted-foreground" />
        ) : conv.type === 'group' ? (
          <MessagesSquare className="h-4 w-4 text-muted-foreground" />
        ) : (
          <MessageSquare className="h-4 w-4 text-muted-foreground" />
        )}
        <span className="absolute left-1/2 top-full -mt-0.5 flex -translate-x-1/2 justify-center gap-px">
          {(conv.wechat_bound === 1) && (
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500 shadow-[0_0_0_1.5px_var(--inset-bg)]" title="微信" />
          )}
          {(conv.qq_bound === 1) && (
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-sky-500 shadow-[0_0_0_1.5px_var(--inset-bg)]" title="QQ" />
          )}
        </span>
      </span>
      {renamingId === conv.id ? (
        <input
          ref={inputRef}
          className="min-w-0 flex-1 rounded-lg border border-input bg-(--inset-bg) px-2 py-0.5 text-[13px] outline-none focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring/35"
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
        <span className="flex-shrink-0 text-[11px] tabular-nums text-muted-foreground/70">
          ({(conv as any).agent_count + 1})
        </span>
      )}
      {unreadCounts?.[conv.id] && unreadCounts[conv.id] > 0 && activeId !== conv.id && (
        <span className="inline-flex h-[18px] min-w-[18px] flex-shrink-0 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-semibold leading-none text-primary-foreground">
          {unreadCounts[conv.id] > 99 ? '99+' : unreadCounts[conv.id]}
        </span>
      )}
      {renamingId !== conv.id && (
        <Button
          variant="ghost"
          size="icon"
          className="h-6 w-6 flex-shrink-0 rounded-full text-muted-foreground transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100 group-focus-within:opacity-100"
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
      className="flex w-full items-center gap-2 rounded-xl px-2.5 py-[9px] text-[13px] text-muted-foreground transition-colors hover:bg-foreground/[0.05] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45"
    >
      <Icon className="h-4 w-4 flex-shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  )

  const sectionLabel = (text: string) => (
    <div className="px-2.5 pb-1 pt-2">
      <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/75">
        {text}
      </span>
    </div>
  )

  return (
    <div className="flex h-full w-full flex-col">
      {/* 顶栏：品牌居左，本栏的两个动作（搜索 / 收起）居右——它们控制的就是这一栏 */}
      <div className="flex h-[60px] shrink-0 items-center gap-2 px-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br from-[#7c8cff] to-[#0a84ff] text-[13px] font-semibold text-white shadow-[0_8px_18px_-8px_rgba(10,132,255,0.9)]"
          >
            {nameInitial(appName || 'M')}
          </span>
          <span className="min-w-0 truncate text-[13px] font-semibold tracking-[-0.01em]">
            {appName}
          </span>
        </div>
        <GlassButtonGroup aria-label={appName || 'Momoi'} className="bg-white/75 dark:bg-white/10">
          {onOpenSearch && (
            <GlassButtonGroupItem aria-label={t('sidebar.searchConversations')} onClick={onOpenSearch}>
              <Search className="h-4 w-4" />
            </GlassButtonGroupItem>
          )}
          {onToggleSidebar && (
            <GlassButtonGroupItem aria-label={t('sidebar.toggle')} onClick={onToggleSidebar}>
              <PanelLeftClose className="h-4 w-4" />
            </GlassButtonGroupItem>
          )}
        </GlassButtonGroup>
      </div>

      {/* 列表标题：本节内的「新建」动作统一放在列表首项，标题行不再放按钮 */}
      {sectionLabel(t('sidebar.workspace'))}

      {/* Workspace folders + ungrouped flat list */}
      <ScrollArea className="sidebar-scroll-area flex-1">
        <div className="space-y-1 px-2 pb-3">
          {renderCreateRow(t('sidebar.newWorkspace'), onNewWorkspace, FolderPlus)}
          {workspaces.map((ws) => {
            const members = membersOf(ws.id)
            const collapsed = !!wsCollapsed[ws.id]
            return (
              <div key={ws.id}>
                <div
                  className={`group flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-[9px] text-[13px] transition-colors ${
                    renamingWsId === ws.id ? 'bg-(--inset-hover)' : ROW_IDLE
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
                      className="min-w-0 flex-1 rounded-lg border border-input bg-(--inset-bg) px-2 py-0.5 text-[13px] outline-none focus-visible:border-primary/60 focus-visible:ring-2 focus-visible:ring-ring/35"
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
                    <span className="min-w-0 flex-1 truncate font-medium">{ws.name}</span>
                  )}
                  {members.length > 0 && (
                    <span className="flex-shrink-0 text-[11px] tabular-nums text-muted-foreground/70">({members.length})</span>
                  )}
                  {renamingWsId !== ws.id && (
                    <span className="flex flex-shrink-0 items-center gap-1 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 group-focus-within:opacity-100">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6 rounded-full text-muted-foreground"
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
                    线心落在箭头中点正下方——列表容器 px-2 + 工作区行 px-2.5 + 箭头宽
                    14px÷2 = 距侧栏左缘 25px；本容器左缘已在 8px 处，故再缩进 17px。 */}
                {!collapsed && (
                  <div className="ml-[17px] space-y-1 border-l border-border/50 pl-1.5">
                    {renderCreateRow(t('sidebar.newChat'), () => onNew(ws.id), Plus)}
                    {members.map(renderConversationItem)}
                  </div>
                )}
              </div>
            )
          })}
          {/* 未分组平铺列表（含删除工作区后的悬空会话）。
              「未分组」是与「工作区」平等的小节标题，不是工作区的下级。 */}
          {sectionLabel(t('sidebar.ungrouped'))}
          {renderCreateRow(t('sidebar.newChat'), () => onNew(''), Plus)}
          {ungrouped.map(renderConversationItem)}
        </div>
      </ScrollArea>

      {/* Context menu (portal to escape scroll/overflow) */}
      {menu?.kind === 'conv' && createPortal(
        <div
          ref={menuRef}
          className={`${MENU_PANEL} w-44`}
          style={{
            top: menu.anchorRect.bottom + 6,
            left: Math.max(8, menu.anchorRect.right - 176),
          }}
        >
          {/* 世界：编辑世界、世界成员 开头 */}
          {(conversations.find((c) => c.id === menu.convId))?.type === 'world' && onEditWorldLaws && (
            <button
              className={MENU_ITEM}
              onClick={() => { onEditWorldLaws(menu.convId); closeMenu() }}
            >
              <Scale className="h-3.5 w-3.5 text-muted-foreground" />
              {t('workflow.editWorld')}
            </button>
          )}
          {(conversations.find((c) => c.id === menu.convId))?.type === 'world' && onManageWorldMembers && (
            <button
              className={MENU_ITEM}
              onClick={() => { onManageWorldMembers(menu.convId); closeMenu() }}
            >
              <Users className="h-3.5 w-3.5 text-muted-foreground" />
              {t('sidebar.worldMembers')}
            </button>
          )}
          {/* 私聊：在 IM 上继续 开头 */}
          {(conversations.find((c) => c.id === menu.convId) as any)?.type === 'direct' && onContinueOnIm && (
            <button
              className={MENU_ITEM}
              onClick={() => { const c = conversations.find((c) => c.id === menu.convId); onContinueOnIm(menu.convId, (c as any)?.agent_id || ''); closeMenu() }}
            >
              <Smartphone className="h-3.5 w-3.5 text-muted-foreground" />
              {t('sidebar.continueOnIm')}
            </button>
          )}
          {/* 群聊：群成员、合并群聊 开头 */}
          {(conversations.find((c) => c.id === menu.convId) as any)?.type === 'group' && !(conversations.find((c) => c.id === menu.convId) as any)?.qq_bound && onManageGroupAgents && (
            <button
              className={MENU_ITEM}
              onClick={() => { onManageGroupAgents(menu.convId); closeMenu() }}
            >
              <Users className="h-3.5 w-3.5 text-muted-foreground" />
              {t('sidebar.groupMembers')}
            </button>
          )}
          {(conversations.find((c) => c.id === menu.convId) as any)?.type === 'group' && onMerge && (
            <button
              className={MENU_ITEM}
              onClick={() => { onMerge(menu.convId); closeMenu() }}
            >
              <GitMerge className="h-3.5 w-3.5 text-muted-foreground" />
              {t('sidebar.mergeGroupChat')}
            </button>
          )}
          {/* 三者通用：重命名、另存为 Markdown、归档 始终排在最后 */}
          <button
            className={MENU_ITEM}
            onClick={() => {
              const conv = conversations.find((c) => c.id === menu.convId)
              if (conv) startRename(conv)
            }}
          >
            <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
            {t('sidebar.rename')}
          </button>
          <button
            className={MENU_ITEM}
            onClick={() => { onExport(menu.convId); closeMenu() }}
          >
            <Download className="h-3.5 w-3.5 text-muted-foreground" />
            {t('sidebar.saveAsMd')}
          </button>
          <div className="mx-1 my-1 h-px bg-border/60" />
          <button
            className={MENU_ITEM_DANGER}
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
          className={`${MENU_PANEL} w-44`}
          style={{
            top: menu.anchorRect.bottom + 6,
            left: Math.max(8, menu.anchorRect.right - 176),
          }}
        >
          <button
            className={MENU_ITEM}
            onClick={() => {
              const ws = workspaces.find((w) => w.id === menu.wsId)
              if (ws) startWsRename(ws)
            }}
          >
            <Pencil className="h-3.5 w-3.5 text-muted-foreground" />
            {t('sidebar.renameWorkspace')}
          </button>
          <div className="mx-1 my-1 h-px bg-border/60" />
          <button
            className={MENU_ITEM_DANGER}
            onClick={() => { onDeleteWorkspace(menu.wsId); closeMenu() }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {t('sidebar.deleteWorkspace')}
          </button>
        </div>,
        document.body,
      )}

      {/* Bottom bar — user info + settings */}
      <div className="flex h-[60px] flex-shrink-0 items-center gap-2 border-t border-border/50 px-3">
        {/* Left: user button with popover */}
        <button
          ref={userBtnRef}
          className="flex min-w-0 items-center gap-2 rounded-full py-1 pl-1 pr-2.5 transition-colors hover:bg-foreground/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45"
          onClick={() => { setSettingsPopoverOpen(false); if (userMenuHasItems) setUserPopoverOpen(!userPopoverOpen) }}
        >
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold leading-none"
            style={avatarColor(currentUser)}
          >
            {nameInitial(currentUser)}
          </span>
          <span className="truncate text-[13px] font-medium">{currentUser}</span>
        </button>

        {/* Right: 关于 + 设置（同尺寸同色，紧贴右缘） */}
        <span className="ml-auto flex items-center gap-1">
          {onAbout && (
            <button
              type="button"
              onClick={() => { closeAllPopovers(); onAbout() }}
              title={t('about.title')}
              aria-label={t('about.title')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border/60 bg-foreground/[0.04] text-muted-foreground transition-colors hover:bg-foreground/[0.08] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45"
            >
              <Info className="h-4 w-4" />
            </button>
          )}
          <button
            ref={settingsBtnRef}
            aria-label={t('settings.title')}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border/60 bg-foreground/[0.04] text-muted-foreground transition-colors hover:bg-foreground/[0.08] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/45"
            onClick={() => { setUserPopoverOpen(false); setSettingsPopoverOpen(!settingsPopoverOpen) }}
          >
            <Settings className="h-4 w-4" />
          </button>
        </span>
      </div>

      {/* User popover */}
      {userPopoverOpen && createPortal(
        <div
          ref={userPopoverRef}
          className={`${MENU_PANEL} w-44`}
          style={{
            bottom: '72px',
            left: '14px',
          }}
        >
          {/* 积分余额：菜单首项，比其余条目更大更醒目（只读展示，不可点击） */}
          {!standAlone && (quota || quotaFailed) && (
            <div className="inset-surface mb-1 rounded-2xl px-3 py-2">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Coins className="h-3.5 w-3.5" />
                {t('menu.creditBalance')}
              </div>
              <div className="mt-1 flex items-baseline gap-1">
                {quotaFailed ? (
                  <span className="text-[13px] text-muted-foreground">{t('common.notAvailable')}</span>
                ) : (
                  <>
                    <span className="text-lg font-semibold leading-none tabular-nums">
                      {quota!.remaining_credits === null ? '∞' : quota!.remaining_credits.toFixed(2)}
                    </span>
                    {quota!.limit_credits !== null && (
                      <span className="text-[11px] tabular-nums text-muted-foreground">/ {quota!.limit_credits.toFixed(2)}</span>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
          {onChangeUsername && (
            <button
              className={MENU_ITEM}
              onClick={() => { closeAllPopovers(); onChangeUsername() }}
            >
              <PencilLine className="h-3.5 w-3.5 text-muted-foreground" />
              {t('menu.changeUsername')}
            </button>
          )}
          {onChangePassword && (
            <button
              className={MENU_ITEM}
              onClick={() => { closeAllPopovers(); onChangePassword() }}
            >
              <Key className="h-3.5 w-3.5 text-muted-foreground" />
              {t('menu.changePassword')}
            </button>
          )}
          {onManageSecurityKeys && (
            <button
              className={MENU_ITEM}
              onClick={() => { closeAllPopovers(); onManageSecurityKeys() }}
            >
              <KeyRound className="h-3.5 w-3.5 text-muted-foreground" />
              {t('menu.securityKeys')}
            </button>
          )}
          {onLinkAccount && (
            <button
              className={MENU_ITEM}
              onClick={() => { closeAllPopovers(); onLinkAccount() }}
            >
              <Link className="h-3.5 w-3.5 text-muted-foreground" />
              {t('menu.linkAccount')}
            </button>
          )}
          {onLogout && (
            <>
              <div className="mx-1 my-1 h-px bg-border/60" />
              <button
                className={MENU_ITEM_DANGER}
                onClick={() => { closeAllPopovers(); onLogout() }}
              >
                <LogOut className="h-3.5 w-3.5" />
                {t('menu.logout')}
              </button>
            </>
          )}
        </div>,
        document.body,
      )}

      {/* Settings popover */}
      {settingsPopoverOpen && createPortal(
        <div
          ref={settingsPopoverRef}
          className={`${MENU_PANEL} w-48`}
          style={{
            bottom: '72px',
            left: '104px',
          }}
        >
          {/* Language — cycle through options */}
          <button
            className={MENU_ITEM}
            onClick={() => {
              const idx = (LANGUAGE_OPTIONS as readonly string[]).indexOf(language ?? 'zh-CN')
              onLanguageChange?.((LANGUAGE_OPTIONS as readonly string[])[(idx + 1) % LANGUAGE_OPTIONS.length])
            }}
          >
            <Languages className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="flex-1 text-left">{t('menu.language')}</span>
            <span className="text-[11px] text-muted-foreground">
              {{ 'zh-CN': t('menu.languageZhCN'), en: t('menu.languageEn'), ja: t('menu.languageJa') }[(language as string) ?? 'zh-CN']}
            </span>
          </button>

          {/* Theme — cycle light/dark */}
          <button
            className={MENU_ITEM}
            onClick={() => onThemeChange?.(theme === 'dark' ? 'light' : 'dark')}
          >
            <SunMoon className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="flex-1 text-left">{t('menu.theme')}</span>
            <span className="text-[11px] text-muted-foreground">
              {theme === 'dark' ? t('menu.themeDark') : t('menu.themeLight')}
            </span>
          </button>

          {/* Docs */}
          {onDocs && (
            <>
              <div className="mx-1 my-1 h-px bg-border/60" />
              <button
                className={MENU_ITEM}
                onClick={() => { closeAllPopovers(); onDocs() }}
              >
                <BookOpen className="h-3.5 w-3.5 text-muted-foreground" />
                <span className="flex-1 text-left">{t('menu.docs')}</span>
              </button>
            </>
          )}
          {/* Memory management */}
          {onMemory && (
            <button
              className={MENU_ITEM}
              onClick={() => { closeAllPopovers(); onMemory() }}
            >
              <Brain className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="flex-1 text-left">{t('menu.memory')}</span>
            </button>
          )}
          {/* Admin settings */}
          {onAdminSettings && (
            <button
              className={MENU_ITEM}
              onClick={() => { closeAllPopovers(); onAdminSettings() }}
            >
              <Wrench className="h-3.5 w-3.5 text-muted-foreground" />
              <span className="flex-1 text-left">{t('menu.adminSettings')}</span>
            </button>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
})
