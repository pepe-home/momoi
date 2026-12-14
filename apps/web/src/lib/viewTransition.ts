import { flushSync } from 'react-dom'

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void> }
}

/**
 * 用 View Transitions 给一次 DOM 切换加「整页交叉淡入」。
 *
 * 主题切换这类「整棵树的配色同时变」的操作，用逐元素 CSS transition 既慢又容易
 * 漏掉某些面；View Transitions 直接对新旧两帧做交叉淡化，最接近 iOS 的观感。
 * 不支持该 API、或用户要求减少动效时同步执行——行为与改动前完全一致。
 */
export function withViewTransition(update: () => void, kind?: 'theme') {
  const doc = document as ViewTransitionDocument
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduce || typeof doc.startViewTransition !== 'function') {
    update()
    return
  }
  const root = document.documentElement
  if (kind) root.dataset.vt = kind
  const transition = doc.startViewTransition(() => {
    flushSync(update)
  })
  void transition.finished.finally(() => {
    if (kind && root.dataset.vt === kind) delete root.dataset.vt
  })
}
