import { useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { Loading } from '@/components/ui/spinner'
import { Button } from '@/components/ui/button'
import { TabbedDialog } from '@/components/shell/TabbedDialog'
import { List } from 'lucide-react'
import { api } from '@/lib/api'
import type { DocEntry } from '@/components/docs/DocsSidebar'
import type { TocItem } from '@/components/docs/DocsViewer'

// Lazy-load docs panel components — most users never visit docs.
const DocsSidebar = lazy(() => import('@/components/docs/DocsSidebar').then(m => ({ default: m.DocsSidebar })))
const DocsViewer = lazy(() => import('@/components/docs/DocsViewer').then(m => ({ default: m.DocsViewer })))

export function useDocsPanel() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [docsEntries, setDocsEntries] = useState<DocEntry[]>([])
  const [activeDoc, setActiveDoc] = useState<string | null>(null)
  const [docToc, setDocToc] = useState<TocItem[]>([])
  const [tocOpen, setTocOpen] = useState(false)
  const tocWrapRef = useRef<HTMLDivElement>(null)

  // Click-outside / Esc to close TOC popover
  useEffect(() => {
    if (!tocOpen) return
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      if (!tocWrapRef.current?.contains(e.target as Node)) setTocOpen(false)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setTocOpen(false) }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('touchstart', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('touchstart', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [tocOpen])

  // Route guard: #/docs/{path} — 仅在 hash 指向文档路由时介入，
  // 其他面板的 hash（设置 / 记忆）不应改变本对话框的状态。
  useEffect(() => {
    const syncDocsRoute = () => {
      const match = window.location.hash.match(/^#\/docs(?:\/(.+))?$/)
      if (!match) return
      const docPath = match[1] ? decodeURIComponent(match[1]) : null
      setOpen(true)
      setDocsEntries((prev) => {
        if (prev.length === 0) {
          api.get<DocEntry[]>('/api/docs').then((r) => {
            setDocsEntries(r)
            setActiveDoc((cur) => docPath || cur || (r[0]?.path ?? null))
          }).catch(() => {})
        }
        return prev
      })
      if (docPath) setActiveDoc(docPath)
    }
    syncDocsRoute()
    window.addEventListener('hashchange', syncDocsRoute)
    return () => window.removeEventListener('hashchange', syncDocsRoute)
  }, [])

  const openDialog = useCallback(() => {
    if (docsEntries.length === 0) {
      api.get<DocEntry[]>('/api/docs').then((r) => {
        setDocsEntries(r)
        setActiveDoc((cur) => cur ?? r[0]?.path ?? null)
      }).catch(() => {})
    }
    window.history.pushState(null, '', activeDoc ? `#/docs/${encodeURIComponent(activeDoc)}` : '#/docs')
    setOpen(true)
  }, [docsEntries.length, activeDoc])

  const close = useCallback(() => {
    setOpen(false)
    if (window.location.hash.startsWith('#/docs')) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
    }
  }, [])

  const handleSelectDoc = useCallback((path: string) => {
    setActiveDoc(path)
    window.history.replaceState(null, '', `#/docs/${encodeURIComponent(path)}`)
  }, [])

  const dialog = (
    <Suspense fallback={
      <TabbedDialog open title={t('docs.title')} description={t('docs.title')} onClose={close}>
        <Loading className="h-full" size="lg" />
      </TabbedDialog>
    }>
      <TabbedDialog
        open={open}
        title={t('docs.title')}
        description={t('docs.title')}
        onClose={close}
        actions={
          <div className="relative" ref={tocWrapRef}>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-muted-foreground hover:text-foreground"
              onClick={() => setTocOpen(v => !v)}
              title={t('docs.toc')}
            >
              <List className="h-4 w-4" />
            </Button>
            {tocOpen && (
              <div className="absolute right-0 top-full mt-1 w-64 rounded-md border bg-popover p-1 shadow-md z-50">
                <div className="max-h-[60vh] overflow-y-auto">
                  {docToc.length === 0 ? (
                    <p className="px-2 py-3 text-sm text-muted-foreground text-center">{t('common.noChapters')}</p>
                  ) : docToc.map((h) => (
                    <button
                      key={h.id}
                      className={`w-full text-left rounded-sm py-1.5 pr-2 text-sm truncate hover:bg-accent/60 transition-colors ${
                        h.level === 1 ? 'font-medium' : 'text-muted-foreground'
                      }`}
                      style={{ paddingLeft: `${(h.level - 1) * 14 + 8}px` }}
                      onClick={() => {
                        setTocOpen(false)
                        document.getElementById(h.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      }}
                    >
                      {h.text}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        }
      >
        <div className="flex h-full min-h-0">
          <DocsSidebar
            docs={docsEntries}
            activeDoc={activeDoc}
            onSelect={handleSelectDoc}
          />
          <div className="flex flex-1 flex-col min-w-0 min-h-0">
            <DocsViewer docPath={activeDoc} onTocChange={setDocToc} />
          </div>
        </div>
      </TabbedDialog>
    </Suspense>
  )

  return { dialog, open: openDialog, panelOpen: open, close }
}
