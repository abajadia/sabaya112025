import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSettings } from '@/shared/state/settings'
import { bounceDockIcon, getDockButton, setDockMinimized, setDockOpen } from '@/shared/dock/dockState'
import { WINDOW_HEIGHT, WINDOW_SCALE, WINDOW_WIDTH } from './windowDefaults'

//

type MacWindowProps = {
  title: string
  width?: number
  height?: number
  initialX?: number
  initialY?: number
  zIndex?: number
  scale?: number
  dockId?: string
  minimizeToId?: string
  minimizeDurationMs?: number
  centerVertically?: boolean
  centered?: boolean
  draggable?: boolean
  showTitlebar?: boolean
  showMinimize?: boolean
  showMaximize?: boolean
  compactTitlebar?: boolean
  onClose: () => void
  onMinimize?: () => void
  onMaximizeToggle?: () => void
  onFocus?: () => void
  onLayoutChange?: (state: { maximized: boolean }) => void
  children: ReactNode
  restoreSignal?: number
  allowOverflow?: boolean
  glassVariant?: 'default' | 'frostedDark' | 'searchGlass'
}

export function MacWindow({
  title,
  width = WINDOW_WIDTH,
  height = WINDOW_HEIGHT,
  initialX,
  initialY,
  zIndex = 30,
  scale = WINDOW_SCALE,
  dockId,
  minimizeToId,
  minimizeDurationMs = 400,
  centerVertically = false,
  centered = false,
  draggable = true,
  showTitlebar = true,
  showMinimize = true,
  showMaximize = true,
  compactTitlebar = false,
  onClose,
  onMinimize,
  onMaximizeToggle,
  onFocus,
  onLayoutChange,
  children,
  restoreSignal,
  allowOverflow = false,
  glassVariant = 'default',
}: MacWindowProps) {
  const winRef = useRef<HTMLDivElement>(null)
  const { glass } = useSettings()
  const [pos, setPos] = useState(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : width
    const vh = typeof window !== 'undefined' ? window.innerHeight : height
    const effW = width * scale
    const effH = height * scale
    const x = initialX ?? Math.max(12, Math.round((vw - effW) / 2))
    const defaultY = centerVertically
      ? Math.max(12, Math.round((vh - effH) / 2))
      : Math.max(12, Math.round((vh - effH) / 3))
    const y = initialY ?? defaultY
    return { x, y }
  })
  const [dragging, setDragging] = useState(false)
  const dragOffset = useRef({ x: 0, y: 0 })
  const [maximized, setMaximized] = useState(false)
  const prevMaxRef = useRef(false)

  const bounds = useMemo(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : width
    const vh = typeof window !== 'undefined' ? window.innerHeight : height
    // When maximized, keep the visual scale constant and
    // occupy full viewport width (no side margins).
    const w = maximized ? Math.max(0, Math.floor(vw / scale)) : width
    const h = maximized ? Math.max(0, Math.floor((vh - 120) / scale)) : height // leave room for dock/search
    return { vw, vh, w, h }
  }, [width, height, maximized, scale])

  useEffect(() => {
    function onMove(e: PointerEvent) {
      if (!dragging) return
      const newX = e.clientX - dragOffset.current.x
      const newY = e.clientY - dragOffset.current.y
      const currentScale = maximized ? 1 : scale
      const effW = (maximized ? bounds.w : width) * currentScale
      const effH = (maximized ? bounds.h : height) * currentScale
      const maxX = bounds.vw - effW - 12
      const maxY = bounds.vh - effH - 12
      setPos({
        x: Math.max(12, Math.min(newX, maxX)),
        y: Math.max(12, Math.min(newY, maxY)),
      })
    }
    function onUp() {
      setDragging(false)
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
    }
    if (dragging) {
      document.addEventListener('pointermove', onMove)
      document.addEventListener('pointerup', onUp)
    }
    return () => {
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onUp)
    }
  }, [dragging, bounds.vh, bounds.vw, bounds.h, bounds.w, height, maximized, width])

  // Recentre automatiquement la fenêtre lorsqu'on sort du mode maximisé
  useEffect(() => {
    const wasMax = prevMaxRef.current
    if (wasMax && !maximized) {
      const vw = typeof window !== 'undefined' ? window.innerWidth : width
      const vh = typeof window !== 'undefined' ? window.innerHeight : height
      const effW = width * scale
      const effH = height * scale
      const x = initialX ?? Math.max(12, Math.round((vw - effW) / 2))
      const defaultY = centerVertically
        ? Math.max(12, Math.round((vh - effH) / 2))
        : Math.max(12, Math.round((vh - effH) / 3))
      const y = initialY ?? defaultY
      setPos({ x, y })
    }
    prevMaxRef.current = maximized
  }, [maximized, width, height, scale, centerVertically, initialX, initialY])

  const onTitlePointerDown = useCallback((e: React.PointerEvent) => {
    if (!draggable || maximized) return
    if (onFocus) onFocus()
    setDragging(true)
    const rect = winRef.current?.getBoundingClientRect()
    const offsetX = e.clientX - (rect?.left ?? pos.x)
    const offsetY = e.clientY - (rect?.top ?? pos.y)
    dragOffset.current = { x: offsetX, y: offsetY }
  }, [draggable, maximized, onFocus, pos.x, pos.y])

  const handleMaximize = useCallback(() => {
    setMaximized((m) => !m)
    onMaximizeToggle?.()
  }, [onMaximizeToggle])

  useEffect(() => {
    onLayoutChange?.({ maximized })
  }, [maximized, onLayoutChange])

  // runMinimize is defined after computing `style` so we can reuse its transform

  const currentScale = scale
  let style: React.CSSProperties
  if (maximized) {
    style = {
      left: 0,
      top: 0,
      width: bounds.w,
      height: bounds.h,
      zIndex,
      transform: `scale(${currentScale})`,
      transformOrigin: 'top left',
    }
  } else if (centered) {
    style = {
      left: '50%',
      top: '50%',
      width,
      height,
      zIndex,
      transform: `translate(-50%, -50%) scale(${currentScale})`,
      transformOrigin: 'center',
    }
  } else {
    style = {
      left: pos.x,
      top: pos.y,
      width,
      height,
      zIndex,
      transform: `scale(${currentScale})`,
      transformOrigin: 'top left',
    }
  }

  const runMinimize = useCallback(() => {
    const sourceEl = winRef.current
    if (!sourceEl) { onMinimize?.(); return }

    const start = sourceEl.getBoundingClientRect()
    const dockBtn = dockId ? getDockButton(dockId) : null
    const dockBar = document.querySelector('[data-dock-bar]') as HTMLElement | null
    const vW = typeof window !== 'undefined' ? window.innerWidth : start.left * 2 + start.width
    const vH = typeof window !== 'undefined' ? window.innerHeight : start.top * 2 + start.height
    const dockRect = (dockBtn ?? dockBar)?.getBoundingClientRect()
    const targetX = vW / 2
    const rawTargetY = dockRect ? dockRect.top + dockRect.height / 2 : vH - 48
    const targetY = Math.min(vH - 24, Math.max(start.top + start.height / 2 + 16, rawTargetY))

    const endScale = 0.75

    // New approach: View Transitions API (snapshot-based) when available.
    const supportsVT = (document as any).startViewTransition && CSS.supports?.('view-transition-name: none')
    if (supportsVT) {
      const vtName = 'macwin'
      ;(sourceEl as any).style.viewTransitionName = vtName

      // Create a tiny target at bottom-center; the browser will animate
      // the snapshot from the window rect to this target rect.
      const placeholder = document.createElement('div')
      ;(placeholder as any).style.viewTransitionName = vtName
      placeholder.style.position = 'fixed'
      const size = Math.max(4, Math.min(10, Math.floor(Math.min(start.width, start.height) * endScale * 0.02)))
      placeholder.style.width = `${size}px`
      placeholder.style.height = `${size}px`
      placeholder.style.left = `${targetX - size / 2}px`
      placeholder.style.top = `${targetY - size / 2}px`
      placeholder.style.borderRadius = `${size / 2}px`
      placeholder.style.opacity = '0'
      placeholder.style.pointerEvents = 'none'
      placeholder.style.zIndex = String((zIndex ?? 30) + 10000)
      document.body.appendChild(placeholder)

      const baseDur = Math.max(200, Math.min(360, minimizeDurationMs))
      const duration = Math.round(baseDur)
      document.documentElement.style.setProperty('--macwin-vt-duration', `${duration}ms`)

      const vt = (document as any).startViewTransition(() => {
        onMinimize?.()
      })

      let bounced = false
      const startBounce = () => {
        if (bounced) return
        bounced = true
        if (dockId) setDockMinimized(dockId, true)
        if (dockId) setDockOpen(dockId, false)
        if (dockId) bounceDockIcon(dockId)
      }
      const bounceTimer = window.setTimeout(startBounce, Math.max(60, Math.floor(duration * 0.7)))

      vt.finished.finally(() => {
        window.clearTimeout(bounceTimer)
        startBounce()
        placeholder.remove()
        ;(sourceEl as any).style.viewTransitionName = ''
      })
      return
    }

    const prev = {
      position: sourceEl.style.position,
      left: sourceEl.style.left,
      top: sourceEl.style.top,
      width: sourceEl.style.width,
      height: sourceEl.style.height,
      margin: sourceEl.style.margin,
      transform: sourceEl.style.transform,
      transformOrigin: sourceEl.style.transformOrigin,
      zIndex: sourceEl.style.zIndex,
      pointerEvents: sourceEl.style.pointerEvents,
    }

    // Create a fixed-position ghost wrapper that mirrors the window rect.
    // We hide the source node to avoid any duplication/artifacts.
    const wrapper = document.createElement('div')
    wrapper.classList.add('minimizing-ghost-wrapper')
    wrapper.style.position = 'fixed'
    wrapper.style.left = `${start.left}px`
    wrapper.style.top = `${start.top}px`
    wrapper.style.width = `${start.width}px`
    wrapper.style.height = `${start.height}px`
    wrapper.style.margin = '0'
    wrapper.style.transform = 'matrix(1, 0, 0, 1, 0, 0)'
    wrapper.style.transformOrigin = 'top left'
    wrapper.style.zIndex = String((zIndex ?? 30) + 10000)
    wrapper.style.pointerEvents = 'none'
    wrapper.style.overflow = allowOverflow ? 'visible' : 'hidden'

    // Clone the window subtree inside the wrapper (absolute 100%)
    const ghost = sourceEl.cloneNode(true) as HTMLElement
    ghost.style.position = 'absolute'
    ghost.style.left = '0'
    ghost.style.top = '0'
    ghost.style.width = '100%'
    ghost.style.height = '100%'
    ghost.style.margin = '0'
    ghost.style.transform = 'none'
    ghost.style.transformOrigin = 'top left'
    ghost.style.pointerEvents = 'none'
    wrapper.appendChild(ghost)
    document.body.appendChild(wrapper)

    const prevStyle = {
      visibility: sourceEl.style.visibility,
      opacity: sourceEl.style.opacity,
      pointerEvents: sourceEl.style.pointerEvents,
      display: sourceEl.style.display,
    }
    sourceEl.style.visibility = 'hidden'
    sourceEl.style.opacity = '0'
    sourceEl.style.pointerEvents = 'none'
    sourceEl.style.display = 'none'

    const baseDur = Math.max(200, Math.min(360, minimizeDurationMs))
    const duration = Math.round(baseDur)
    // Using a single matrix on the wrapper ensures all descendants scale uniformly,
    // keeping paddings/margins visually proportional.
    const s = endScale
    const e = targetX - (start.width * s) / 2 - start.left
    const f = targetY - (start.height * s) / 2 - start.top

    const frames: Keyframe[] = [
      { transform: 'matrix(1, 0, 0, 1, 0, 0)', opacity: 1 },
      { transform: `matrix(${s}, 0, 0, ${s}, ${e.toFixed(2)}, ${f.toFixed(2)})`, opacity: 0 },
    ]

    const anim = wrapper.animate(frames, { duration, easing: 'ease-in-out', fill: 'forwards' })

    let bounced = false
    const startBounce = () => {
      if (bounced) return
      bounced = true
      if (dockId) setDockMinimized(dockId, true)
      if (dockId) setDockOpen(dockId, false)
      if (dockId) bounceDockIcon(dockId)
    }
    const bounceTimer = window.setTimeout(startBounce, Math.max(60, Math.floor(duration * 0.7)))

    const finalize = () => {
      window.clearTimeout(bounceTimer)
      startBounce()
      wrapper.remove()
      // Restore original node visibility in case it's not immediately unmounted
      sourceEl.style.visibility = prevStyle.visibility
      sourceEl.style.opacity = prevStyle.opacity
      sourceEl.style.pointerEvents = prevStyle.pointerEvents
      sourceEl.style.display = prevStyle.display
      onMinimize?.()
    }

    anim.addEventListener('finish', finalize)
    anim.addEventListener('cancel', finalize)
  }, [onMinimize, minimizeDurationMs, dockId, zIndex])

  // No restoration animation: simply render the window normally
  useEffect(() => {
    // Intentionally no-op — window appears immediately when remounted
  }, [restoreSignal])

  // Exit fullscreen (maximized) on Escape key
  useEffect(() => {
    if (!maximized) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMaximized(false)
        onMaximizeToggle?.()
        const ae = document.activeElement as HTMLElement | null
        ae?.blur()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [maximized, onMaximizeToggle])

  const backgroundColor = (() => {
    const baseAlpha = glass === 'veryLow'
      ? 0.7
      : glass === 'low'
      ? 0.55
      : glass === 'medium'
      ? 0.35
      : glass === 'high'
      ? 0.2
      : 0.12
    if (glassVariant === 'frostedDark') {
      const frostedAlpha = glass === 'veryLow'
        ? 0.5
        : glass === 'low'
        ? 0.42
        : glass === 'medium'
        ? 0.3
        : glass === 'high'
        ? 0.24
        : 0.18
      return `rgba(15,23,42,${frostedAlpha})`
    }
    if (glassVariant === 'searchGlass') {
      return 'rgba(255,255,255,0.1)'
    }
    return `rgba(255,255,255,${baseAlpha})`
  })()

  const contentClassName = (() => {
    const overflowClass = allowOverflow ? 'overflow-visible' : 'overflow-hidden'
    if (glassVariant === 'frostedDark') {
      const radiusClass = maximized ? 'rounded-b-[28px]' : 'rounded-[28px]'
      return `absolute left-0 right-0 bottom-0 ${radiusClass} ${overflowClass} backdrop-blur-[32px] backdrop-saturate-150 shadow-[0_60px_160px_-90px_rgba(3,7,18,0.9)]`
    }
    if (glassVariant === 'searchGlass') {
      const radiusClass = maximized ? 'rounded-b-[28px]' : 'rounded-[28px]'
      return `absolute left-0 right-0 bottom-0 ${radiusClass} ${overflowClass} border border-white/20 bg-white/10 backdrop-blur-lg shadow-[0_20px_60px_-28px_rgba(15,23,42,0.95)]`
    }
    const radiusClass = maximized ? 'rounded-b-2xl' : 'rounded-2xl'
    return `absolute left-0 right-0 bottom-0 ${radiusClass} ${overflowClass} border-0 backdrop-blur-xl shadow-[0_20px_60px_-10px_rgba(0,0,0,0.6)]`
  })()

  const contentStyle = (() => {
    const style = {
      top: showTitlebar ? (maximized ? 25 : 33) : 0,
      backgroundColor,
      '--macwindow-glass': backgroundColor,
    } as React.CSSProperties & { '--macwindow-glass'?: string }
    if (glassVariant === 'frostedDark') {
      style.borderColor = undefined
    }
    if (glassVariant === 'searchGlass') {
      style.borderColor = 'rgba(255,255,255,0.2)'
    }
    return style
  })()

  return (
    <div
      ref={winRef}
      className="fixed select-none text-slate-900"
      style={style}
      onMouseDown={onFocus}
      role="dialog"
      aria-label={title}
    >
      {/* Floating Titlebar (detached from body) */}
      {showTitlebar && (
        <div
          className={`h-[25px] ${compactTitlebar ? 'inline-flex w-auto' : 'flex w-full'} items-center gap-2 px-3 ${maximized ? '' : 'rounded-2xl'} ${compactTitlebar ? 'bg-black/40' : 'bg-black/25'} backdrop-blur-sm shadow-sm ${dragging && draggable ? 'cursor-grabbing' : 'cursor-default'}`}
          onPointerDown={onTitlePointerDown}
        >
          {/* Traffic lights */}
          <div className="flex items-center gap-2">
            <button
              aria-label="Fermer"
              onClick={onClose}
              className="group size-3 rounded-full bg-[#FF5F56] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.2)] hover:brightness-110 active:brightness-95 grid place-items-center focus:outline-none focus-visible:outline-none focus:ring-0 outline-none"
            >
              <svg viewBox="0 0 12 12" className="w-2 h-2 text-white opacity-0 group-hover:opacity-90 transition-opacity">
                <path d="M3 3 L9 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
                <path d="M9 3 L3 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
              </svg>
            </button>
            {showMinimize && (
              <button
                aria-label="Minimiser"
                onClick={runMinimize}
                className="group size-3 rounded-full bg-[#FFBD2E] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.2)] hover:brightness-110 active:brightness-95 grid place-items-center focus:outline-none focus-visible:outline-none focus:ring-0 outline-none"
              >
                <svg viewBox="0 0 12 12" className="w-2 h-2 text-white opacity-0 group-hover:opacity-90 transition-opacity">
                  <path d="M3 6 H9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
                </svg>
              </button>
            )}
            {showMaximize && (
              <button
                aria-label="Agrandir"
                onClick={handleMaximize}
                className="group size-3 rounded-full bg-[#28C840] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.2)] hover:brightness-110 active:brightness-95 grid place-items-center focus:outline-none focus-visible:outline-none focus:ring-0 outline-none"
              >
                <svg viewBox="0 0 12 12" className="w-2 h-2 text-white opacity-0 group-hover:opacity-90 transition-opacity">
                  <rect x="3.2" y="3.2" width="5.6" height="5.6" rx="0.8" stroke="currentColor" strokeWidth="1.2" fill="none"/>
                  <path d="M4.2 7.8 L7.8 4.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
                </svg>
              </button>
            )}
          </div>
          <div className={`${compactTitlebar ? 'flex' : 'flex-1 flex'} items-center text-left pr-2`}>
            <span className="text-[13px] leading-none font-medium text-white/70">{title}</span>
          </div>
        </div>
      )}
      {/* Content area: glass window; top offset depends on titlebar presence */}
      <div
        className={contentClassName}
        style={contentStyle}
      >
        <div className="h-full bg-transparent pt-2.5">
          {children}
        </div>
      </div>
    </div>
  )
}
