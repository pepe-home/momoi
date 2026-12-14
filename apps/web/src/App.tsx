import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useGroupChat } from './hooks/useGroupChat'
import { useTheme } from './hooks/useTheme'
import { useAdminPanel } from './hooks/useAdminPanel'
import { useDocsPanel } from './hooks/useDocsPanel'
import { useMemoryPanel } from './hooks/useMemoryPanel'
import { Sidebar } from './components/sidebar/Sidebar'
import { NewWorkflowDialog, type WorldDraft, type WorkflowConfig } from './components/sidebar/NewWorkflowDialog'
import { LawsEditor, type WorldEditDraft } from './components/sidebar/LawsEditor'
import { ChatPanel } from './components/chat/ChatPanel'
import { ChangePasswordDialog } from './components/settings/ChangePasswordDialog'
import { ChangeUsernameDialog } from './components/settings/ChangeUsernameDialog'
import { LinkedAccountsDialog } from './components/settings/LinkedAccountsDialog'
import { SecurityKeysDialog } from './components/settings/SecurityKeysDialog'
import { ImBindDialog } from './components/chat/ImBindDialog'
import { LoginScreen } from './components/auth/LoginScreen'
import { OidcRegisterScreen } from './components/auth/OidcRegisterScreen'
import { Button } from './components/ui/button'
import { Input } from './components/ui/input'
import { useToast } from './components/ui/toast'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from './components/ui/dialog'
import { ConversationSearchDialog } from './components/sidebar/ConversationSearchDialog'
import { PanelLeft, PanelLeftClose, PanelRight, PanelRightClose, Check, Eye, EyeOff } from 'lucide-react'
import { WorkspacePanel } from './components/shell/WorkspacePanel'
import { AmbientBackdrop } from './components/shell/AmbientBackdrop'
import { withViewTransition } from './lib/viewTransition'
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem } from './components/liquid-glass'
import { AboutDialog } from './components/shell/AboutDialog'
import { api, getUser, clearSession } from './lib/api'
import { ensureLocale, errT } from './i18n'
import type { WorldStateDef, WorldStateValues } from '@momoi/shared/types'

// LawsEditor props 的稳定空值引用：身份参与 useEffect 依赖，不能每次渲染新建
// （新建会让「编辑世界」对话框在打开状态下每次渲染都重置未保存的草稿）
const EMPTY_WORLD_STATES: WorldStateDef[] = []
const EMPTY_WORLD_VALUES: WorldStateValues = {}

/**
 * 视口宽度：innerWidth / clientWidth / screen.width 三者取最小。
 *
 * 部分 Android 内置浏览器（含「桌面版网站」模式）把 innerWidth 报成 ~980，
 * 只看它会把窄屏误判成桌面：侧栏按桌面布局常驻展开，挤掉主区且收不回来。
 * 屏幕物理宽度不会骗人，取最小值即可给出正确的窄 / 宽判断。
 */
function viewportWidth(): number {
  if (typeof window === 'undefined') return 1024
  const widths = [
    // 视觉视口是「缩放后真正看到」的 CSS 宽度，钉钉这类会放大布局视口的 WebView
    // 只有它能给出窄屏的真相。
    window.visualViewport?.width ?? 0,
    window.innerWidth,
    document.documentElement?.clientWidth ?? 0,
    window.screen?.width ?? 0,
  ].filter((n) => Number.isFinite(n) && n > 0)
  return widths.length > 0 ? Math.min(...widths) : 1024
}

/**
 * 是否走移动端布局（覆盖层侧栏 + 全宽主区）。
 *
 * 只看宽度不够：钉钉等 Android 内置浏览器把 innerWidth 报成 ~980，screen.width
 * 是 1080 物理像素，min() 依然判成桌面——侧栏按桌面常驻展开、挤住主区。
 * 这里再叠加两个与缩放无关的信号：触屏指针与用户代理。
 */
function isMobileLayout(): boolean {
  if (typeof window === 'undefined') return false
  // 手机 UA 是唯一不受「布局视口被放大 / 媒体查询被改写」影响的信号：
  // 钉钉（Chrome 105 内核）会把 innerWidth 报成 ~980，纯宽度判定全部失效。
  if (/Android|iPhone|iPod|iPad|Mobile/i.test(navigator.userAgent || '')) return true
  const width = viewportWidth()
  if (width < 768) return true
  try {
    if (window.matchMedia('(pointer: coarse)').matches && width < 1100) return true
  } catch {
    /* 老内核不支持媒体查询也不影响：UA 已经兜底 */
  }
  return false
}

export function App() {
  const { t, i18n } = useTranslation()
  const { toast } = useToast()
  const chat = useGroupChat()
  // v7 exhaustive-deps：闭包内经 chat.fn() 成员链「调用」要求把根对象（每渲染
  // 新建）列入 deps → useCallback 失效。解构为裸标识符即可保留逐成员 memo
  // （useChat/useGroupChat 的函数成员均逐个 useCallback，引用稳定）。
  const { selectConversation } = chat
  const { theme, setTheme } = useTheme()
  /** 主题切换：整页交叉淡入（View Transitions），类名与状态同批落定 */
  const changeTheme = useCallback((next: 'light' | 'dark') => {
    withViewTransition(() => {
      const root = document.documentElement
      root.classList.remove('light', 'dark')
      root.classList.add(next)
      setTheme(next)
    }, 'theme')
  }, [setTheme])

  const [verbose, setVerbose] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('momoi_verbose') === 'true'
    }
    return false
  })
  const [oidcRegisterToken, setOidcRegisterToken] = useState<string | null>(null)
  const [appName, setAppName] = useState('Momoi')
  const [backgroundImage, setBackgroundImage] = useState('')
  const [supportAttachments, setSupportAttachments] = useState(false)
  const [supportInfiniteMode, setSupportInfiniteMode] = useState(true)
  const [allowImConversations, setAllowImConversations] = useState(true)
  const [showGithub, setShowGithub] = useState(true)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [recommendedQuestions, setRecommendedQuestions] = useState<string[]>([])
  const [followupQuestions, setFollowupQuestions] = useState<string[]>([])
  const [contextWindow, setContextWindow] = useState(128000)
  const [currentUser, setCurrentUser] = useState<string | null>(() => getUser())
  // Admin status of the logged-in user (ADMIN usernames from server .env)
  const [isAdminUser, setIsAdminUser] = useState(false)
  // Passkey 是否可用（服务端默认开启，RP 由访问域名推导）；决定侧栏「安全密钥」入口
  const [webauthnEnabled, setWebauthnEnabled] = useState(false)
  // Stand-alone mode: null = unknown yet (waiting for /api/app-name), true =
  // single-user no-auth deployment (auto-login as the fixed 'admin')
  const [standAlone, setStandAlone] = useState<boolean | null>(null)

  // OIDC callback → pending registration token; session itself is cookie-based
  // and restored by the boot effect below.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const oidcRegister = params.get('oidc_register')
    if (oidcRegister) {
      setOidcRegisterToken(oidcRegister)
      const url = new URL(window.location.href)
      url.searchParams.delete('oidc_register')
      history.replaceState(null, '', url.toString())
    }
  }, [])
  const [sidebarOpen, setSidebarOpen] = useState(() => !isMobileLayout())
  const [agents, setAgents] = useState<Array<{ id: string; name: string; avatar: string; standing_art?: string; voice_enabled?: boolean }>>([])
  const [agentsLoading, setAgentsLoading] = useState(true)
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null)
  // 移动端判定走 JS（不依赖 CSS 媒体查询）——钉钉 Android 内置内核会丢弃
  // 响应式规则，导致侧边栏在那里永远展开、无法收起。
  const [isMobile, setIsMobile] = useState(() => isMobileLayout())
  /** 右栏（当前工作区产物）：桌面收起为 0 宽，移动端浮层滑入 */
  const [artifactsOpen, setArtifactsOpen] = useState(false)

  // Group chat: agent selection dialog
  const [groupDialogOpen, setGroupDialogOpen] = useState(false)
  const [selectedGroupAgents, setSelectedGroupAgents] = useState<string[]>([])
  const [groupManageOpen, setGroupManageOpen] = useState(false)
  const [groupManageConvId, setGroupManageConvId] = useState<string | null>(null)
  const [infiniteMode, setInfiniteMode] = useState(false)
  /** 世界法则编辑器：isWorldMode 时顶栏法则按钮打开 */
  const [lawsEditorOpen, setLawsEditorOpen] = useState(false)
  const [savingLaws, setSavingLaws] = useState(false)

  // Delete confirmation
  const [deleteConvId, setDeleteConvId] = useState<string | null>(null)
  const [deleteConvTitle, setDeleteConvTitle] = useState('')

  // Workspace dialogs（搜索 / 新建 / 删除确认）
  const [searchOpen, setSearchOpen] = useState(false)
  const [newWsOpen, setNewWsOpen] = useState(false)
  const [newWsName, setNewWsName] = useState('')
  const [deleteWsId, setDeleteWsId] = useState<string | null>(null)
  const [deleteWsName, setDeleteWsName] = useState('')

  // Merge group chats
  const [mergeSourceId, setMergeSourceId] = useState<string | null>(null)
  const [mergeSelectedIds, setMergeSelectedIds] = useState<string[]>([])

  // Toggle infinite mode: notify server to enable/disable the loop
  const handleInfiniteModeChange = async (enabled: boolean) => {
    setInfiniteMode(enabled)
    if (chat.activeId) {
      api.setInfiniteMode(chat.activeId, enabled).catch(console.error)
    }
  }

  // Ensure a conversation exists for file upload — create one lazily if needed
  const ensureConversation = useCallback(async (): Promise<string> => {
    if (chat.activeId) return chat.activeId
    // 草稿态（尚未发出首条消息）：上传附件需要真实会话 ID（workspace 落盘）。
    // 按当前草稿类型创建对应会话 —— 群聊草稿带 agent_ids，避免误建成单聊。
    // 工作区跟随输入框下拉的当前选择，与首条消息建会路径保持一致。
    const wsId = chat.newChatWorkspaceId
    if (chat.draftType === 'group') {
      const agentIds = chat.groupAgents.map((a: { id: string }) => a.id)
      const { conversation } = await api.createGroupConversation(agentIds, wsId)
      await selectConversation(conversation.id)
      return conversation.id
    }
    if (chat.draftType === 'world') {
      const agentIds = chat.groupAgents.map((a: { id: string }) => a.id)
      const laws = chat.worldInfo?.laws ?? ''
      const { conversation } = await api.createWorld(laws, agentIds, wsId, chat.worldInfo?.states)
      await selectConversation(conversation.id)
      return conversation.id
    }
    const { conversation } = await api.createConversation(undefined, wsId)
    await selectConversation(conversation.id)
    return conversation.id
  }, [chat.activeId, chat.draftType, chat.groupAgents, chat.newChatWorkspaceId, selectConversation])

  // When admin disables support_infinite_mode, force-disable any active infinite loop
  useEffect(() => {
    if (!supportInfiniteMode && infiniteMode) {
      setInfiniteMode(false)
      if (chat.activeId) {
        api.setInfiniteMode(chat.activeId, false).catch(console.error)
      }
    }
  }, [supportInfiniteMode, infiniteMode, chat.activeId])

  // Open group agent management dialog
  const handleManageGroupAgents = async (convId: string) => {
    setGroupManageConvId(convId)
    // Pre-fetch current agents so the selection is initialized correctly
    try {
      const res = await api.getConversation(convId)
      if (res.agents) {
        setSelectedGroupAgents(res.agents.map((a: { id: string }) => a.id))
      } else {
        setSelectedGroupAgents(chat.groupAgents.map((a: { id: string }) => a.id))
      }
    } catch {
      setSelectedGroupAgents(chat.groupAgents.map((a: { id: string }) => a.id))
    }
    setGroupManageOpen(true)
  }

  // Archive conversation with confirmation（归档 = 服务端软删除，数据保留）
  const handleArchiveConversation = (id: string) => {
    const conv = chat.conversations.find((c) => c.id === id)
    setDeleteConvId(id)
    setDeleteConvTitle(conv?.title || '')
  }

  const handleContinueOnIm = (convId: string, agentId: string) => {
    setImBindConvId(convId)
    setImBindAgentId(agentId)
    setImBindOpen(true)
  }

  const confirmArchiveConversation = async () => {
    if (!deleteConvId) return
    await chat.archiveConversation(deleteConvId)
    setDeleteConvId(null)
    setDeleteConvTitle('')
  }

  const handleMergeConversation = (convId: string) => {
    setMergeSourceId(convId)
    setMergeSelectedIds([convId])
  }

  const toggleMergeSelect = (convId: string) => {
    setMergeSelectedIds(prev =>
      prev.includes(convId) ? prev.filter(id => id !== convId) : [...prev, convId]
    )
  }

  const confirmMergeConversation = async () => {
    if (!mergeSourceId || mergeSelectedIds.length < 2) return
    try {
      const { conversation } = await api.mergeConversations(mergeSelectedIds)
      await chat.selectConversation(conversation.id)
      setMergeSourceId(null)
      setMergeSelectedIds([])
    } catch (e) {
      console.error('Merge failed:', e)
    }
  }

  const handleLogin = (username: string) => {
    localStorage.setItem('user', username)
    setCurrentUser(username)
    // 标记新会话生效时刻：晚于此时刻才发起的请求，其 401 才代表「这个新会话已失效」
    lastLoginAtRef.current = Date.now()
    // Reload conversations for the new user
    setTimeout(() => chat.refreshConversations(), 100)
  }

  // Boot: restore the cookie session (OIDC callback / page reload / new tab).
  // localStorage only carries the display username; authority is /api/user/me.
  useEffect(() => {
    if (standAlone !== false) return
    let cancelled = false
    api.getMe()
      .then((r) => {
        if (cancelled) return
        handleLogin(r.username)
        setIsAdminUser(!!r.is_admin)
        setWebauthnEnabled(!!r.webauthn_enabled)
      })
      .catch(() => {
        if (cancelled) return
        clearSession()
        setCurrentUser(null)
        setIsAdminUser(false)
        setWebauthnEnabled(false)
      })
    return () => { cancelled = true }
    // handleLogin 每渲染重建；本 effect 只应在模式确定时跑一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [standAlone])

  const handleLogout = () => {
    // Stand-alone mode: logging out is not allowed — there is no other session
    // to go back to (no login screen exists). Also guards the auth:expired
    // listener below from ever evicting the fixed 'admin' session.
    if (standAloneRef.current) return
    // Ask the server to clear the HttpOnly cookie (JS cannot delete it)
    api.logout().catch(() => {})
    clearSession()
    setCurrentUser(null)
    setIsAdminUser(false)
    // Leave admin view (if open) and return home
    admin.close()
    if (window.location.hash.startsWith('#/settings')) {
      history.replaceState(null, '', window.location.pathname + window.location.search)
    }
    // Clear current session LOCALLY. 绝不能在这里调 chat.createConversation()：
    // 那会在服务端预创建会话，无会话时必然 401 → auth:expired → handleLogout →
    // 又发请求 → ……无限 401 死循环，还会把刚登录拿到的新 cookie 通过 /logout 误杀。
    chat.resetChat()
  }

  // Detect admin status for the logged-in user.
  // Stand-alone mode: identity is the fixed 'admin' — always an admin, no
  // /api/user/me round trip (or its failure mode) needed.
  useEffect(() => {
    if (standAlone) {
      setIsAdminUser(true)
      return
    }
    if (!currentUser) {
      setIsAdminUser(false)
      return
    }
    api.getMe()
      .then((r) => {
        setIsAdminUser(!!r.is_admin)
        setWebauthnEnabled(!!r.webauthn_enabled)
        // 服务器身份权威校验：同一浏览器在常规模式与单机模式之间切换时，
        // localStorage 可能残留上一模式的用户名（如单机残留 alice 或常规残留 admin）。
        // /api/user/me 永远返回服务端实际解析出的 userId（常规模式来自 JWT cookie，
        // 单机模式固定为 'admin'），不一致则强制修正 localStorage + state 并刷新会话列表。
        if (r.username && r.username !== currentUser) {
          handleLogin(r.username)
        }
      })
      .catch(() => setIsAdminUser(false))
    // handleLogin 每渲染重建（闭包捕获 chat），列入 deps 会让本 effect 每渲染
    // 重跑 → getMe() 请求风暴；本 effect 只应在身份/模式变化时触发。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, standAlone])

  // Stand-alone mode: log straight in as the fixed 'admin' user. Also
  // normalizes a stale localStorage username left over from a multi-user
  // deployment on the same origin.
  useEffect(() => {
    if (!standAlone) return
    if (currentUser !== 'admin') handleLogin('admin')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [standAlone, currentUser])

  // 会话续期由服务端 sessionMiddleware 透明 rotate（access 过期 + refresh cookie
  // 有效时自动续），前端不再保留 14 天主动续期调度器——多 tab 并发 refresh 会
  // 触发 rotate 二次消费，反而把整族 session 吊销。

  // Most recent successful login (password / passkey / OIDC / rename). Used to drop
  // "stale" 401s whose request started BEFORE that moment: their verdict
  // describes the dead old session, and honoring them right after login would
  // /logout and destroy the brand-new cookie — the "instantly kicked out" bug.
  const lastLoginAtRef = useRef(0)

  // Stand-alone mode flag kept in a ref so the []-deps auth:expired listener
  // closure (registered once on mount) always reads the up-to-date value.
  const standAloneRef = useRef(false)
  useEffect(() => { standAloneRef.current = standAlone === true }, [standAlone])

  // Listen for auth:expired events dispatched by the API layer
  // when a 401 response is received (token invalid/expired).
  useEffect(() => {
    const onAuthExpired = (e: Event) => {
      const startedAt = (e as CustomEvent).detail?.startedAt ?? 0
      if (startedAt <= lastLoginAtRef.current) return // stale 401 from before the current login
      handleLogout()
    }
    window.addEventListener('auth:expired', onAuthExpired as EventListener)
    return () => window.removeEventListener('auth:expired', onAuthExpired as EventListener)
    // 监听器只在挂载时注册一次（解绑/重绑反而漏事件）。handleLogout 虽每渲染
    // 重建，但它只引用稳定成员（resetChat/close 均 useCallback、状态经 ref），
    // 挂载期闭包永不过期，刻意不入 deps。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    api.getAppName().then((r) => {
      setStandAlone(r.stand_alone === true)
      setAppName(r.app_name)

      if (r.app_favicon) {
        const link = document.getElementById('favicon') as HTMLLinkElement | null
        if (link) link.href = r.app_favicon
      }
      if (r.app_background) {
        setBackgroundImage(r.app_background)
      }
      setSupportAttachments(!!r.support_attachments)
      setSupportInfiniteMode(r.support_infinite_mode !== false)
      setAllowImConversations(r.allow_im_conversations !== false)
      setShowGithub(r.show_github !== false)
      setRecommendedQuestions(r.recommended_questions || [])
      setFollowupQuestions(r.followup_questions || [])
      setContextWindow(r.context_window || 128000)
      if (r.agents?.length > 0) {
        setAgents(r.agents)
        setSelectedAgentId((prev) => prev && r.agents.some((a) => a.id === prev) ? prev : r.agents[0].id)
      }
    }).catch(() => setStandAlone(false)).finally(() => setAgentsLoading(false))
  }, [])

  // Re-fetch app config on admin close is handled by useAdminPanel's onConfigChanged
  // (the effect fires inside the hook; the callback below refetches app config)

  // Update document title when appName changes
  useEffect(() => {
    document.title = appName
  }, [appName])

  // 会话归属同步：切进已有会话（侧栏点击 / F5 hash 恢复 / 前进后退）时，把 Agent
  // 下拉选择同步为该会话归属的 Agent。selectedAgentId 是与「当前会话」无关的全局
  // 状态——后台增删 Agent 触发列表刷新后会被重置为 agents[0]，若不同步，继续
  // 聊天时请求携带的 agent_id 会与会话归属错位（Agent 漂移的客户端一半；另一半
  // 由服务端按 conversations.agent_id 锚定兜底）。
  useEffect(() => {
    const convAgent = chat.conversations.find((c) => c.id === chat.activeId)?.agent_id
    if (convAgent && agents.some((a) => a.id === convAgent)) {
      setSelectedAgentId((prev) => (prev === convAgent ? prev : convAgent))
    }
  }, [chat.activeId, chat.conversations, agents])

  // 监听视口宽度：切到移动端尺寸时自动收起侧边栏
  useEffect(() => {
    let wasMobile = isMobileLayout()
    const handleResize = () => {
      const mobile = isMobileLayout()
      setIsMobile(mobile)
      if (mobile && !wasMobile) { setSidebarOpen(false); setArtifactsOpen(false) }
      wasMobile = mobile
    }
    window.addEventListener('resize', handleResize)
    window.addEventListener('orientationchange', handleResize)
    // 移动端缩放（或视口元信息晚到）只改视觉视口，不会触发 window.resize
    window.visualViewport?.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
      window.removeEventListener('orientationchange', handleResize)
      window.visualViewport?.removeEventListener('resize', handleResize)
    }
  }, [])

  const handleLanguageChange = async (lang: string) => {
    await ensureLocale(lang)
    i18n.changeLanguage(lang)
    localStorage.setItem('language', lang)
    syncMomoTheme(lang)
  }

  function syncMomoTheme(lang: string) {
    const root = document.documentElement
    if (lang === 'ja') {
      root.classList.add('theme-momo')
    } else {
      root.classList.remove('theme-momo')
    }
  }

  // Restore language + momo theme on first load
  useEffect(() => {
    const saved = localStorage.getItem('language')
    if (saved && saved !== i18n.language) {
      ensureLocale(saved).then(() => i18n.changeLanguage(saved))
    }
    syncMomoTheme(saved || i18n.language)
  }, [i18n])

  // --- Admin / Docs / Memory panels (state & logic extracted into custom hooks) ---
  const admin = useAdminPanel({
    isAdminUser,
    standAlone: standAlone === true,
    onConfigChanged: useCallback(() => {
      api.getAppName().then((r) => {
        setAppName(r.app_name)

        if (r.app_favicon) {
          const link = document.getElementById('favicon') as HTMLLinkElement | null
          if (link) link.href = r.app_favicon
        }
        setBackgroundImage(r.app_background || '')
        setSupportAttachments(!!r.support_attachments)
        setSupportInfiniteMode(r.support_infinite_mode !== false)
        setAllowImConversations(r.allow_im_conversations !== false)
        setShowGithub(r.show_github !== false)
        setRecommendedQuestions(r.recommended_questions || [])
        setFollowupQuestions(r.followup_questions || [])
        if (r.agents?.length > 0) {
          setAgents(r.agents)
          setSelectedAgentId((prev) => prev && r.agents.some((a) => a.id === prev) ? prev : r.agents[0].id)
        } else {
          setAgents([])
          setSelectedAgentId(null)
        }
      }).catch(() => {})
    }, []),
  })
  const docs = useDocsPanel()
  const memory = useMemoryPanel({ agents })

  const [changePasswordOpen, setChangePasswordOpen] = useState(false)
  const [changeUsernameOpen, setChangeUsernameOpen] = useState(false)
  const [linkedAccountsOpen, setLinkedAccountsOpen] = useState(false)
  const [securityKeysOpen, setSecurityKeysOpen] = useState(false)
  const [imBindOpen, setImBindOpen] = useState(false)
  const [imBindConvId, setImBindConvId] = useState<string | null>(null)
  const [imBindAgentId, setImBindAgentId] = useState<string>('')

  // ⚠ Rules of Hooks：以下回调/记忆化 Hook 必须位于本组件所有「条件早退」
  // （oidcRegisterInfo / !currentUser）之前。它们曾被放在早退之后，导致登录/
  // 退出时同一挂载内两次渲染的 Hook 数量不一致，React 抛
  // "Rendered more/fewer hooks than during the previous render"，
  // 整树卸载 → 白屏，需手动刷新恢复。
  // Stable callbacks for Sidebar (prevent inline arrow re-creation on every render)
  /** 已保存的工作流配置（草稿态）：再次打开对话框时回填，并作为菜单的对勾依据 */
  const [workflowConfig, setWorkflowConfig] = useState<WorkflowConfig | null>(null)
  /** 有已保存的配置 = 工作流已就绪；会话发出首条消息后随即复位（不再是「新」的） */
  const workflowConfigured = !!workflowConfig
  useEffect(() => {
    // 离开草稿态（任意会话开始）即视为配置已消费
    if (chat.activeId) setWorkflowConfig(null)
  }, [chat.activeId])
  /** 新建会话（进入草稿态）。目标工作区由输入框下拉的当前选择决定
   *  （chat.newChatWorkspaceId，见 useChat），此处无需传参。 */
  /** 侧栏「新聊天」：传入工作区（空串 = 未分组），首项入口据此创建 */
  const handleNewChat = useCallback((workspaceId?: string) => {
    chat.createConversation(workspaceId)
    if (isMobile) setSidebarOpen(false)
  }, [chat.createConversation, isMobile])
  /** 打开会话搜索 */
  const handleOpenSearch = useCallback(() => setSearchOpen(true), [])
  /** 打开新建工作区对话框 */
  const handleOpenNewWorkspace = useCallback(() => { setNewWsName(''); setNewWsOpen(true) }, [])
  /** 新建工作区 */
  const handleCreateWorkspace = useCallback(async () => {
    const name = newWsName.trim()
    if (!name) return
    try {
      await api.createWorkspace(name)
      chat.refreshWorkspaces()
      setNewWsOpen(false)
      setNewWsName('')
    } catch (err) {
      toast({ title: errT(err), variant: 'error' })
    }
  }, [newWsName, chat.refreshWorkspaces, toast])
  /** 重命名工作区（失败时重拉服务端权威回滚行内编辑） */
  const handleRenameWorkspace = useCallback(async (id: string, name: string) => {
    try {
      await api.renameWorkspace(id, name)
      chat.refreshWorkspaces()
    } catch (err) {
      console.error('Failed to rename workspace:', err)
      chat.refreshWorkspaces()
      toast({ title: errT(err), variant: 'error' })
    }
  }, [chat.refreshWorkspaces, toast])
  /** 删除工作区（先确认）：成员会话变为未分组，文件保留在服务器 */
  const handleDeleteWorkspace = useCallback((id: string) => {
    const ws = chat.workspaces.find((w) => w.id === id)
    setDeleteWsId(id)
    setDeleteWsName(ws?.name || '')
  }, [chat.workspaces])
  const confirmDeleteWorkspace = useCallback(async () => {
    if (!deleteWsId) return
    try {
      await api.deleteWorkspace(deleteWsId)
      // 成员会话 workspace_id 悬空——刷新两个列表使前端按未分组渲染
      chat.refreshWorkspaces()
      chat.refreshConversations()
    } catch (err) {
      toast({ title: errT(err), variant: 'error' })
    } finally {
      setDeleteWsId(null)
      setDeleteWsName('')
    }
  }, [deleteWsId, chat.refreshWorkspaces, chat.refreshConversations, toast])
  /** 侧栏点击会话：选中后移动端自动收起侧栏（浮层遮住内容，需人工点遮罩才消失）。
   *  侧栏条目与搜索结果共用此入口，移动端行为一致。 */
  const handleSelectConversation = useCallback((convId: string) => {
    chat.selectConversation(convId)
    if (isMobile) setSidebarOpen(false)
  }, [chat.selectConversation, isMobile])
  /** 搜索结果跳转 */
  const handleSelectFromSearch = handleSelectConversation
  /** 世界模拟确认：对话框提交 → 进入草稿态（不落库），首条消息时服务端建会 */
  const handleConfirmWorld = useCallback(async (agentIds: string[], draft: WorldDraft) => {
    await chat.createWorldDraft(draft.laws, agentIds, draft.states)
  }, [chat.createWorldDraft])
  /** 编辑世界打开：侧栏会话菜单「编辑世界」入口（防内联箭头每渲染重建） */
  const handleOpenLawsEditor = useCallback(() => setLawsEditorOpen(true), [])
  /** 世界编辑保存：LawsEditor 提交 → PATCH /api/worlds/:id（法则 / 状态定义 / 当前值） */
  const handleSaveWorld = useCallback(async (draft: WorldEditDraft) => {
    setSavingLaws(true)
    try {
      await chat.saveWorld({ laws: draft.laws, states: draft.states, values: draft.values })
      toast({ title: t('workflow.saved'), variant: 'info' })
    } catch (err) {
      toast({ title: t('workflow.saveFailed', { error: errT(err) }), variant: 'info' })
    } finally {
      setSavingLaws(false)
    }
  }, [chat.saveWorld, t, toast])
  const handleChangePassword = useCallback(() => setChangePasswordOpen(true), [])
  const handleManageSecurityKeys = useCallback(() => setSecurityKeysOpen(true), [])
  const handleChangeUsername = useCallback(() => setChangeUsernameOpen(true), [])
  const handleLinkAccount = useCallback(() => setLinkedAccountsOpen(true), [])
  const activeAgentId = useMemo(
    () => chat.conversations.find((c) => c.id === chat.activeId)?.agent_id || null,
    [chat.conversations, chat.activeId]
  )

  /** 当前会话归属的工作区（输入框下拉在已有会话下禁用并展示此值）。
   *  悬空防御：指向已删除工作区的会话按未分组展示，与侧边栏渲染语义一致。 */
  const conversationWorkspaceId = useMemo(() => {
    const wsId = chat.conversations.find((c) => c.id === chat.activeId)?.workspace_id ?? null
    return wsId && chat.workspaces.some((w) => w.id === wsId) ? wsId : null
  }, [chat.conversations, chat.workspaces, chat.activeId])

  /** 当前会话的归属工作区名称（状态条首字段显示）。 */
  const conversationWorkspaceName = useMemo(() => {
    const wsId = chat.conversations.find((c) => c.id === chat.activeId)?.workspace_id ?? null
    if (!wsId) return null
    return chat.workspaces.find((w) => w.id === wsId)?.name ?? null
  }, [chat.conversations, chat.workspaces, chat.activeId])

  /** 当前会话的 stats */
  const activeStats = useMemo(() => {
    const key = chat.activeId ?? null
    if (!key) return null
    return chat.statsByConv[key] ?? null
  }, [chat.activeId, chat.statsByConv])

  if (oidcRegisterToken) {
    return (
      <OidcRegisterScreen
        token={oidcRegisterToken}
        onLogin={(username) => {
          setOidcRegisterToken(null)
          handleLogin(username)
        }}
      />
    )
  }

  // Show login screen if not logged in.
  // Stand-alone boot: hold a blank splash until /api/app-name tells us the
  // mode — the auto-login effect then signs in as the fixed 'admin' user and
  // the LoginScreen never appears.
  if (!currentUser) {
    if (standAlone === null || standAlone) return null
    return <LoginScreen onLogin={handleLogin} />
  }

  // 合并群聊：源会话是否为 QQ 群聊（用于过滤候选列表）
  const mergeSourceIsQq = (chat.conversations.find((c: any) => c.id === mergeSourceId) as any)?.qq_bound === 1

  // 顶栏标题：只放当前会话名。草稿态 / 空态不重复应用名（它已经在侧栏顶部）
  const activeConversation = chat.conversations.find((c) => c.id === chat.activeId)
  const headerTitle = activeConversation?.title || ''

  return (
    <div className="relative h-full overflow-hidden bg-background">
      {/* 极光底：clear glass 需要有可弯折的纵深，整页的空间感由这一层提供 */}
      <AmbientBackdrop />

      {/* 外壳：桌面留呼吸位、面板之间留缝；移动端满幅。每栏各自滚动，外壳不滚。 */}
      <div className={`relative z-10 flex h-full ${isMobile ? '' : 'p-2.5'}`}>
        {/* 左栏 · 会话 */}
        {/* 宽度由 JS（isMobile）驱动，不用 CSS 媒体查询 —— 钉钉 Android
            内置内核会整条丢弃响应式规则，导致侧边栏永远展开又收不起来。
            mobile：绝对定位浮层，translate-x 滑入/滑出；
            desktop：普通 flex 子项，宽度 288px ↔ 0 切换。 */}
        <div className={`
          shrink-0 overflow-hidden
          transition-[width,margin,transform,translate,opacity] duration-300 ease-out
          ${isMobile
            ? `absolute inset-y-0 left-0 z-50 w-72 rounded-r-panel ${sidebarOpen ? '[transform:translateX(0)] opacity-100 panel-elevation' : 'pointer-events-none opacity-0 [transform:translateX(-100%)]'}`
            : `relative rounded-panel ${sidebarOpen ? 'mr-2.5 w-72 panel-elevation' : 'w-0'}`}
        `}>
          <div className={`panel panel-clip h-full overflow-hidden ${isMobile ? 'rounded-r-panel rounded-l-none' : 'rounded-panel'}`}>
            <Sidebar
              conversations={chat.conversations}
              workspaces={chat.workspaces}
              activeId={chat.activeId}
              onSelect={handleSelectConversation}
              onNew={handleNewChat}
              onRename={chat.renameConversation}
              onArchive={handleArchiveConversation}
              onExport={chat.exportConversation}
              onNewWorkspace={handleOpenNewWorkspace}
              onRenameWorkspace={handleRenameWorkspace}
              onDeleteWorkspace={handleDeleteWorkspace}
              onMerge={handleMergeConversation}
              onManageGroupAgents={handleManageGroupAgents}
              onManageWorldMembers={handleManageGroupAgents}
              onEditWorldLaws={handleOpenLawsEditor}
              onContinueOnIm={allowImConversations ? handleContinueOnIm : undefined}
              currentUser={currentUser}
              appName={appName}
              onOpenSearch={handleOpenSearch}
              onAbout={() => setAboutOpen(true)}
              // Stand-alone mode: the fixed 'admin' identity cannot be renamed,
              // re-PIN'd, OIDC-linked, or logged out — hide those entries.
              onChangePassword={standAlone ? undefined : handleChangePassword}
              onChangeUsername={standAlone ? undefined : handleChangeUsername}
              onManageSecurityKeys={standAlone || !webauthnEnabled ? undefined : handleManageSecurityKeys}
              onLinkAccount={standAlone ? undefined : handleLinkAccount}
              onLogout={standAlone ? undefined : handleLogout}
              language={i18n.language}
              onLanguageChange={handleLanguageChange}
              theme={theme}
              onThemeChange={changeTheme}
              onAdminSettings={isAdminUser ? admin.open : undefined}
              onMemory={memory.open}
              standAlone={standAlone === true}
              unreadCounts={chat.unreadCounts}
            />
          </div>
        </div>

        {/* Mobile backdrop：与面板同一层叠上下文（面板 z-50 在其上），
            否则浮层遮罩会盖住侧栏自身的玻璃。 */}
        {isMobile && (sidebarOpen || artifactsOpen) && (
          <div
            className="absolute inset-0 z-30 bg-[rgba(8,12,22,0.42)] backdrop-blur-[2px]"
            onClick={() => { setSidebarOpen(false); setArtifactsOpen(false) }}
          />
        )}
        {/* 主区 · 聊天常驻；文档 / 记忆 / 设置均以对话框浮于其上 */}
        <div className="relative flex min-w-0 flex-1 flex-col">
          <div className={`panel relative flex min-h-0 flex-1 flex-col overflow-hidden ${isMobile ? 'rounded-none' : 'rounded-panel'}`}>
            {/* 顶栏：左端是「你在哪」与边栏开关，右端是全局能力。
                边栏开关常驻这里（不随边栏开合在两栏之间跳动）。 */}
            <header className="relative z-30 flex h-[60px] shrink-0 items-center gap-2.5 px-3">
              <GlassButton
                size="md"
                aria-label={t('sidebar.toggle')}
                className="w-10 !px-0"
                icon={sidebarOpen ? <PanelLeftClose className="h-4 w-4" /> : <PanelLeft className="h-4 w-4" />}
                onClick={() => {
                  const next = !sidebarOpen
                  setSidebarOpen(next)
                  if (next && isMobile) setArtifactsOpen(false)
                }}
              />
              {headerTitle && (
                <h1 className="min-w-0 flex-1 truncate pl-1.5 text-sm font-semibold tracking-[-0.01em]">
                  {headerTitle}
                </h1>
              )}
              {/* 右端：只有一个动作时是一枚玻璃圆钮；出现两个就自动收成一组玻璃 */}
              <div className="ml-auto flex shrink-0 items-center gap-2">
                {(chat.messages.length > 0 || chat.viewLoading) ? (
                  <GlassButtonGroup aria-label={appName} className="bg-white/75 dark:bg-white/10">
                    <GlassButtonGroupItem
                      aria-label={verbose ? t('chat.hideThinking') : t('chat.showThinking')}
                      onClick={() => {
                        const newVerbose = !verbose
                        setVerbose(newVerbose)
                        if (typeof window !== 'undefined') {
                          localStorage.setItem('momoi_verbose', String(newVerbose))
                        }
                      }}
                    >
                      {verbose ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                    </GlassButtonGroupItem>
                    <GlassButtonGroupItem
                      aria-label={artifactsOpen ? t('artifacts.hide') : t('artifacts.show')}
                      onClick={() => {
                        const next = !artifactsOpen
                        setArtifactsOpen(next)
                        if (next && isMobile) setSidebarOpen(false)
                      }}
                    >
                      {artifactsOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRight className="h-4 w-4" />}
                    </GlassButtonGroupItem>
                  </GlassButtonGroup>
                ) : (
                  <GlassButton
                    size="md"
                    className="w-10 !px-0"
                    aria-label={artifactsOpen ? t('artifacts.hide') : t('artifacts.show')}
                    icon={artifactsOpen ? <PanelRightClose className="h-4 w-4" /> : <PanelRight className="h-4 w-4" />}
                    onClick={() => {
                      const next = !artifactsOpen
                      setArtifactsOpen(next)
                      if (next && isMobile) setSidebarOpen(false)
                    }}
                  />
                )}
              </div>
            </header>

            <ChatPanel
              messages={chat.messages}
              loading={chat.loading}
              viewLoading={chat.viewLoading}
              onSend={chat.sendMessage}
              onCancel={chat.cancel}
              onNewWorkflow={() => setGroupDialogOpen(true)}
              workflowConfigured={workflowConfigured}
              onEditMessage={(index, content) =>
                chat.editMessage(
                  index,
                  content,
                  chat.isGroupMode ? chat.groupAgents.map((a: { id: string }) => a.id) : undefined,
                )}
              onForceRetry={chat.forceComplianceRetry}
              onForceRetryGroup={chat.forceComplianceRetryGroup}
              backgroundImage={backgroundImage}
              isMobile={isMobile}
              supportAttachments={supportAttachments}
              supportInfiniteMode={supportInfiniteMode}
              verbose={verbose}
              agents={agents}
              agentsLoading={agentsLoading}
              selectedAgentId={selectedAgentId}
              activeAgentId={activeAgentId}
              onAgentChange={setSelectedAgentId}
              isGroup={chat.isGroupMode}
              isQqGroup={chat.isQqGroup}
              isWorld={chat.isWorldMode}
              groupAgents={chat.groupAgents}
              onSendGroup={chat.sendGroupMessage}
              infiniteMode={infiniteMode}
              onInfiniteModeChange={handleInfiniteModeChange}
              workspaces={chat.workspaces}
              newChatWorkspaceId={chat.newChatWorkspaceId}
              onNewChatWorkspaceChange={chat.setNewChatWorkspace}
              stats={activeStats}
              contextWindow={contextWindow}
              conversationWorkspaceName={conversationWorkspaceName ?? undefined}
              pendingQuestion={chat.pendingQuestion}
              onSendAnswer={(answer, selectedOptions) => chat.sendAnswer(chat.pendingQuestion?.question_id || '', answer, selectedOptions)}
              onSkipAnswer={() => chat.sendAnswer(chat.pendingQuestion?.question_id || '', '', [])}
              recommendedQuestions={recommendedQuestions}
              followupQuestions={followupQuestions}
              conversationId={chat.activeId}
              onEnsureConversation={ensureConversation}
            />
          </div>
        </div>

        {/* 右栏 · 当前工作区产物（移动端浮层，桌面端为 flex 子项） */}
        <div className={`
          shrink-0 overflow-hidden
          transition-[width,margin,transform,translate,opacity] duration-300 ease-out
          ${isMobile
            ? `absolute inset-y-0 right-0 z-50 w-72 rounded-l-panel ${artifactsOpen ? '[transform:translateX(0)] opacity-100 panel-elevation' : 'pointer-events-none opacity-0 [transform:translateX(100%)]'}`
            : `relative rounded-panel ${artifactsOpen ? 'ml-2.5 w-72 panel-elevation' : 'w-0'}`}
        `}>
          <div className={`panel panel-clip h-full overflow-hidden ${isMobile ? 'rounded-l-panel rounded-r-none' : 'rounded-panel'}`}>
            {/* key 让每次展开/切换会话都重新挂载：面板内无刷新按钮，靠重挂载拉新 */}
            {artifactsOpen && (
              <WorkspacePanel
                key={`${artifactsOpen}-${conversationWorkspaceId ?? chat.activeId ?? ''}`}
                workspaceId={conversationWorkspaceId}
                activeConversationId={chat.activeId}
              />
            )}
          </div>
        </div>
      </div>

      {/* 文档 / 记忆 / 设置：带 tab 的对话框，不跳路由 */}
      {docs.dialog}
      {memory.dialog}
      {admin.dialog}

      {/* 关于：品牌 / commit hash / 源码（原侧栏 GitHub 图标） */}
      <AboutDialog
        open={aboutOpen}
        onOpenChange={setAboutOpen}
        appName={appName}
        showGithub={showGithub}
      />

      {/* Change Password Dialog */}
      <ChangePasswordDialog
        open={changePasswordOpen}
        onOpenChange={setChangePasswordOpen}
      />

      {/* Security Keys (Passkey / FIDO2) Dialog */}
      <SecurityKeysDialog open={securityKeysOpen} onOpenChange={setSecurityKeysOpen} />

      {/* 「编辑世界」对话框：侧栏会话菜单打开（法则 / 状态定义 / 当前值手动修正） */}
      <LawsEditor
        open={lawsEditorOpen}
        onOpenChange={setLawsEditorOpen}
        laws={chat.worldInfo?.laws ?? ''}
        states={chat.worldInfo?.states ?? EMPTY_WORLD_STATES}
        values={chat.worldInfo?.state_values ?? EMPTY_WORLD_VALUES}
        members={chat.groupAgents}
        saving={savingLaws}
        onSave={handleSaveWorld}
      />

      {/* Change Username Dialog */}
      <ChangeUsernameDialog
        open={changeUsernameOpen}
        onOpenChange={setChangeUsernameOpen}
        username={currentUser}
        onDone={(newUsername) => {
          localStorage.setItem('user', newUsername)
          setCurrentUser(newUsername)
          // session sub 是稳定 id，改名不会使会话失效；只更新展示名
          lastLoginAtRef.current = Date.now()
        }}
      />

      {/* Linked Accounts Dialog */}
      <LinkedAccountsDialog
        open={linkedAccountsOpen}
        onOpenChange={setLinkedAccountsOpen}
      />

      {/* IM Bind Dialog (WeChat / QQ channel selection) */}
      <ImBindDialog
        open={imBindOpen}
        onOpenChange={(open) => {
          setImBindOpen(open)
          if (!open) { setImBindConvId(null); setImBindAgentId('') }
        }}
        convId={imBindConvId || ''}
        agentId={imBindAgentId}
      />

      {/* 新工作流：模式选择（群组会话 / 世界模拟）+ Agent 选择 + 世界法则 */}
      <NewWorkflowDialog
        open={groupDialogOpen}
        onOpenChange={(open) => {
          setGroupDialogOpen(open)
          if (!open) setSelectedGroupAgents([])
        }}
        agents={agents}
        agentsLoading={agentsLoading}
        initial={workflowConfig}
        onConfirmGroup={async (agentIds) => {
          // 侧边栏不自动收回：选好 Agent 后停留在群聊新会话视图
          await chat.createGroupConversation(agentIds)
          setWorkflowConfig({ mode: 'group', agentIds, laws: '', states: [] })
        }}
        onConfirmWorld={async (agentIds, draft) => {
          await handleConfirmWorld(agentIds, draft)
          setWorkflowConfig({ mode: 'world', agentIds, laws: draft.laws, states: draft.states })
        }}
      />

      {/* Group Member Management Dialog (same UI as new group agent selection) */}
      <Dialog open={groupManageOpen} onOpenChange={(open) => {
        if (!open) { setGroupManageOpen(false); setGroupManageConvId(null); setSelectedGroupAgents([]) }
      }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {chat.conversations.find(c => c.id === groupManageConvId)?.type === 'world'
                ? t('sidebar.worldMembers')
                : t('sidebar.groupMembers')}
            </DialogTitle>
            <DialogDescription>
              {chat.conversations.find(c => c.id === groupManageConvId)?.type === 'world'
                ? t('sidebar.worldMembersHint')
                : t('chat.minAgentsRequired')}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[52vh] space-y-1.5 overflow-y-auto">
            {agents.map((agent) => {
              const isSelected = selectedGroupAgents.includes(agent.id)
              return (
                <button
                  key={agent.id}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => {
                    setSelectedGroupAgents((prev) =>
                      isSelected ? prev.filter((id) => id !== agent.id) : [...prev, agent.id],
                    )
                  }}
                  className={`flex w-full items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition-colors ${
                    isSelected
                      ? 'border-primary/45 bg-primary/10'
                      : 'inset-surface hover:bg-(--inset-hover)'
                  }`}
                >
                  {agent.avatar ? (
                    <img src={agent.avatar} alt="" className="h-8 w-8 rounded-full object-cover" />
                  ) : (
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-foreground/10 text-xs font-semibold">
                      {agent.name.charAt(0)}
                    </span>
                  )}
                  <span className="flex-1 truncate text-sm font-medium">{agent.name}</span>
                  {isSelected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                </button>
              )
            })}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => { setGroupManageOpen(false); setGroupManageConvId(null); setSelectedGroupAgents([]) }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              disabled={(() => {
                const conv = chat.conversations.find(c => c.id === groupManageConvId)
                const min = conv?.type === 'world' ? 1 : 2
                return selectedGroupAgents.length < min
              })()}
              onClick={async () => {
                const conv = chat.conversations.find(c => c.id === groupManageConvId)
                const min = conv?.type === 'world' ? 1 : 2
                if (selectedGroupAgents.length < min) return
                const currentIds = chat.groupAgents.map((a: { id: string }) => a.id)
                const toAdd = selectedGroupAgents.filter((id) => !currentIds.includes(id))
                const toRemove = currentIds.filter((id: string) => !selectedGroupAgents.includes(id))
                // Batch add/remove
                for (const id of toAdd) await chat.addAgentToGroup(id)
                for (const id of toRemove) await chat.removeAgentFromGroup(id)
                // Re-fetch authoritative agent list from server so the @mention
                // popup and sidebar counts immediately reflect the change
                await chat.refreshGroupAgents()
                setGroupManageOpen(false)
                setGroupManageConvId(null)
                setSelectedGroupAgents([])
              }}
            >
              {t('common.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Archive conversation confirmation dialog（归档 = 软删除，数据保留） */}
      <Dialog open={!!deleteConvId} onOpenChange={(open) => { if (!open) { setDeleteConvId(null); setDeleteConvTitle('') } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('sidebar.archive')}</DialogTitle>
            <DialogDescription>
              {t('sidebar.archiveConfirm', { name: deleteConvTitle })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setDeleteConvId(null); setDeleteConvTitle('') }}>
              {t('common.cancel')}
            </Button>
            <Button variant="destructive" onClick={confirmArchiveConversation}>
              {t('sidebar.archive')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New workspace dialog */}
      <Dialog open={newWsOpen} onOpenChange={(open) => { if (!open) { setNewWsOpen(false); setNewWsName('') } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('sidebar.addWorkspace')}</DialogTitle>
            <DialogDescription>{t('sidebar.newWorkspaceHint')}</DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            value={newWsName}
            maxLength={40}
            placeholder={t('sidebar.workspaceNamePlaceholder')}
            onChange={(e) => setNewWsName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleCreateWorkspace() }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => { setNewWsOpen(false); setNewWsName('') }}>
              {t('common.cancel')}
            </Button>
            <Button disabled={!newWsName.trim()} onClick={handleCreateWorkspace}>
              {t('common.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete workspace confirmation（成员会话变为未分组，文件保留） */}
      <Dialog open={!!deleteWsId} onOpenChange={(open) => { if (!open) { setDeleteWsId(null); setDeleteWsName('') } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('sidebar.deleteWorkspace')}</DialogTitle>
            <DialogDescription>
              {t('sidebar.deleteWorkspaceConfirm', { name: deleteWsName })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setDeleteWsId(null); setDeleteWsName('') }}>
              {t('common.cancel')}
            </Button>
            <Button variant="destructive" onClick={confirmDeleteWorkspace}>
              {t('sidebar.deleteWorkspace')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 会话搜索（标题 + 消息内容） */}
      <ConversationSearchDialog
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelect={handleSelectFromSearch}
      />

      {/* Merge group conversations dialog */}
      <Dialog open={!!mergeSourceId} onOpenChange={(open) => { if (!open) { setMergeSourceId(null); setMergeSelectedIds([]) } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('sidebar.mergeGroupChat')}</DialogTitle>
            <DialogDescription>
              {t('sidebar.mergeSelectTarget')}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {chat.conversations
              .filter((c: any) => c.type === 'group' && c.id !== mergeSourceId && (c.qq_bound === 1 ? mergeSourceIsQq : !mergeSourceIsQq))
              .map((c: any) => (
                <label
                  key={c.id}
                  className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm transition-colors hover:bg-(--inset-hover)"
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded accent-primary"
                    checked={mergeSelectedIds.includes(c.id)}
                    onChange={() => toggleMergeSelect(c.id)}
                  />
                  <span className="flex-1 truncate">{c.title}</span>
                  {c.agent_count != null && (
                    <span className="text-xs tabular-nums text-muted-foreground">({c.agent_count + 1})</span>
                  )}
                </label>
              ))
            }
            {chat.conversations.filter((c: any) => c.type === 'group' && c.id !== mergeSourceId && (c.qq_bound === 1 ? mergeSourceIsQq : !mergeSourceIsQq)).length === 0 && (
              <p className="py-3 text-center text-sm text-muted-foreground">
                {t('sidebar.mergeNoTargets')}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setMergeSourceId(null); setMergeSelectedIds([]) }}>
              {t('common.cancel')}
            </Button>
            <Button onClick={confirmMergeConversation} disabled={mergeSelectedIds.length < 2}>
              {t('sidebar.mergeGroupChat')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
