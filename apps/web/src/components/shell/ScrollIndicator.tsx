import { useEffect, useRef } from 'react'

const THUMB_MIN = 28
const PAD = 3
const HIDE_DELAY = 700
const USER_WINDOW = 1200

/**
 * 叠加层滚动指示器。
 *
 * 原生滚动条已全局隐藏（且零宽）：`::-webkit-scrollbar` 的宽度会计入布局，
 * 一出现一消失就会让内容横向抖动。这里用一条 fixed 叠加层，在用户滚动时
 * 贴着容器内缘画出当前位置，停下 700ms 后淡出——不参与布局，也不占宽。
 *
 * 只响应用户输入之后的滚动：聊天流式的程序化置底不弹条，否则全程都在闪。
 */
export function ScrollIndicator() {
  const barRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const bar = barRef.current
    if (!bar) return

    let hideTimer = 0
    let raf = 0
    let pending: HTMLElement | null = null
    let lastUserInput = 0

    const markUser = () => {
      lastUserInput = performance.now()
    }
    const inputEvents: Array<keyof WindowEventMap> = ['wheel', 'touchmove', 'pointerdown', 'keydown']
    for (const name of inputEvents) window.addEventListener(name, markUser, { passive: true, capture: true })

    const hide = () => {
      bar.style.opacity = '0'
    }

    const draw = (el: HTMLElement) => {
      const rect = el.getBoundingClientRect()
      if (rect.width < 2 || rect.height < 2) return
      const canY = el.scrollHeight - el.clientHeight > 1
      const canX = el.scrollWidth - el.clientWidth > 1
      if (!canY && !canX) return

      if (canY) {
        const track = rect.height - PAD * 2
        const size = Math.max(THUMB_MIN, track * (el.clientHeight / el.scrollHeight))
        const progress = el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)
        bar.style.width = '3px'
        bar.style.height = `${size}px`
        bar.style.left = `${rect.right - PAD - 3}px`
        bar.style.top = `${rect.top + PAD + progress * (track - size)}px`
      } else {
        const track = rect.width - PAD * 2
        const size = Math.max(THUMB_MIN, track * (el.clientWidth / el.scrollWidth))
        const progress = el.scrollLeft / Math.max(1, el.scrollWidth - el.clientWidth)
        bar.style.height = '3px'
        bar.style.width = `${size}px`
        bar.style.left = `${rect.left + PAD + progress * (track - size)}px`
        bar.style.top = `${rect.bottom - PAD - 3}px`
      }
      bar.style.opacity = '1'
      window.clearTimeout(hideTimer)
      hideTimer = window.setTimeout(hide, HIDE_DELAY)
    }

    const onScroll = (e: Event) => {
      const el = e.target
      if (!(el instanceof HTMLElement)) return
      // 程序化滚动（聊天流自动置底等）不弹条
      if (performance.now() - lastUserInput > USER_WINDOW) return
      pending = el
      if (raf) return
      raf = requestAnimationFrame(() => {
        raf = 0
        if (pending) draw(pending)
      })
    }

    document.addEventListener('scroll', onScroll, true)
    return () => {
      document.removeEventListener('scroll', onScroll, true)
      for (const name of inputEvents) window.removeEventListener(name, markUser, true)
      window.clearTimeout(hideTimer)
      if (raf) cancelAnimationFrame(raf)
    }
  }, [])

  return (
    <div
      ref={barRef}
      aria-hidden="true"
      className="pointer-events-none fixed z-[90] rounded-full bg-foreground/25 opacity-0 transition-opacity duration-200 ease-out"
    />
  )
}
