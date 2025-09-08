import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'

type MacWindowProps = {
  title: string
  width?: number
  height?: number
  initialX?: number
  initialY?: number
  zIndex?: number
  scale?: number
  centerVertically?: boolean
  centered?: boolean
  draggable?: boolean
  showTitlebar?: boolean
  onClose: () => void
  onMinimize?: () => void
  onMaximizeToggle?: () => void
  onFocus?: () => void
  children: ReactNode
}

export function MacWindow({
  title,
  width = 720,
  height = 460,
  initialX,
  initialY,
  zIndex = 30,
  scale = 1,
  centerVertically = false,
  centered = false,
  draggable = true,
  showTitlebar = true,
  onClose,
  onMinimize,
  onMaximizeToggle,
  onFocus,
  children,
}: MacWindowProps) {
  const winRef = useRef<HTMLDivElement>(null)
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

  const bounds = useMemo(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : width
    const vh = typeof window !== 'undefined' ? window.innerHeight : height
    const w = maximized ? vw - 24 : width
    const h = maximized ? vh - 120 : height // leave room for dock/search
    return { vw, vh, w, h }
  }, [width, height, maximized])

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

  const onTitlePointerDown = useCallback((e: React.PointerEvent) => {
    if (!draggable) return
    if (onFocus) onFocus()
    setDragging(true)
    const rect = winRef.current?.getBoundingClientRect()
    const offsetX = e.clientX - (rect?.left ?? pos.x)
    const offsetY = e.clientY - (rect?.top ?? pos.y)
    dragOffset.current = { x: offsetX, y: offsetY }
  }, [draggable, onFocus, pos.x, pos.y])

  const handleMaximize = useCallback(() => {
    setMaximized((m) => !m)
    onMaximizeToggle?.()
  }, [onMaximizeToggle])

  const currentScale = maximized ? 1 : scale
  let style: React.CSSProperties
  if (maximized) {
    style = {
      left: 12,
      top: 12,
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
          className={`h-[25px] flex items-center gap-2 px-3 rounded-2xl bg-black/25 backdrop-blur-sm shadow-sm ${dragging && draggable ? 'cursor-grabbing' : 'cursor-default'}`}
          onPointerDown={onTitlePointerDown}
        >
          {/* Traffic lights */}
          <div className="flex items-center gap-2">
            <button
              aria-label="Fermer"
              onClick={onClose}
              className="group size-3 rounded-full bg-[#FF5F56] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.2)] hover:brightness-110 active:brightness-95 grid place-items-center"
            >
              <svg viewBox="0 0 12 12" className="w-2 h-2 text-white opacity-0 group-hover:opacity-90 transition-opacity">
                <path d="M3 3 L9 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
                <path d="M9 3 L3 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/>
              </svg>
            </button>
            <button
              aria-label="Minimiser"
              onClick={onMinimize}
              className="group size-3 rounded-full bg-[#FFBD2E] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.2)] hover:brightness-110 active:brightness-95 grid place-items-center"
            >
              <svg viewBox="0 0 12 12" className="w-2 h-2 text-white opacity-0 group-hover:opacity-90 transition-opacity">
                <path d="M3 6 H9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/>
              </svg>
            </button>
            <button
              aria-label="Agrandir"
              onClick={handleMaximize}
              className="group size-3 rounded-full bg-[#28C840] shadow-[inset_0_0_0_0.5px_rgba(0,0,0,0.2)] hover:brightness-110 active:brightness-95 grid place-items-center"
            >
              <svg viewBox="0 0 12 12" className="w-2 h-2 text-white opacity-0 group-hover:opacity-90 transition-opacity">
                <rect x="3.2" y="3.2" width="5.6" height="5.6" rx="0.8" stroke="currentColor" strokeWidth="1.2" fill="none"/>
                <path d="M4.2 7.8 L7.8 4.2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
              </svg>
            </button>
          </div>
          <div className="flex-1 flex items-center text-left pr-2">
            <span className="text-[13px] leading-none font-medium text-white/70">{title}</span>
          </div>
        </div>
      )}
      {/* Content area: glass window; top offset depends on titlebar presence */}
      <div
        className="absolute left-0 right-0 bottom-0 rounded-2xl border-0 bg-white/35 backdrop-blur-xl shadow-[0_20px_60px_-10px_rgba(0,0,0,0.6)] overflow-hidden"
        style={{ top: showTitlebar ? 33 : 0 }}
      >
        <div className="h-full bg-transparent pt-2.5">
          {children}
        </div>
      </div>
    </div>
  )
}
