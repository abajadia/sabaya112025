import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

type ScrollMetrics = {
  thumbTop: number
  thumbHeight: number
  canScroll: boolean
}

type Options = {
  /** Values that should trigger a scrollbar recalculation when they change */
  dependencies?: unknown[]
  /** Delay before hiding the scrollbar after scroll interaction stops */
  autoHideDelay?: number
  /** Listen to window resize events to keep the scrollbar in sync */
  observeResize?: boolean
}

type HookReturn = {
  scrollRef: React.MutableRefObject<HTMLDivElement | null>
  trackRef: React.MutableRefObject<HTMLDivElement | null>
  scrollMetrics: ScrollMetrics
  scrollbarActive: boolean
  draggingScrollbar: boolean
  hoveringScrollbar: boolean
  handleScroll: () => void
  handleTrackPointerEnter: () => void
  handleTrackPointerLeave: () => void
  handleThumbPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void
  updateScrollbar: () => boolean
}

export function useMacScrollbar({
  dependencies = [],
  autoHideDelay = 500,
  observeResize = true,
}: Options = {}): HookReturn {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const hideScrollbarTimeout = useRef<number>()
  const dragOffsetRef = useRef(0)
  const draggingRef = useRef(false)
  const activePointerListeners = useRef<{
    move?: (event: PointerEvent) => void
    up?: (event: PointerEvent) => void
  } | null>(null)

  const [scrollMetrics, setScrollMetrics] = useState<ScrollMetrics>({ thumbTop: 0, thumbHeight: 0, canScroll: false })
  const [scrollbarActive, setScrollbarActive] = useState(false)
  const [draggingScrollbar, setDraggingScrollbar] = useState(false)
  const [hoveringScrollbar, setHoveringScrollbar] = useState(false)

  const clearHideTimeout = useCallback(() => {
    if (hideScrollbarTimeout.current !== undefined) {
      window.clearTimeout(hideScrollbarTimeout.current)
      hideScrollbarTimeout.current = undefined
    }
  }, [])

  const updateScrollbar = useCallback(() => {
    const node = scrollRef.current
    if (!node) return false

    const { scrollHeight, clientHeight, scrollTop } = node
    const canScroll = scrollHeight > clientHeight + 1
    if (!canScroll) {
      setScrollMetrics((prev) => (prev.canScroll ? { thumbTop: 0, thumbHeight: 0, canScroll: false } : prev))
      return false
    }

    const trackHeight = clientHeight
    const ratio = clientHeight / scrollHeight
    const rawHeight = trackHeight * ratio
    const thumbHeight = Math.max(28, Math.min(trackHeight, rawHeight))
    const maxThumbTop = trackHeight - thumbHeight
    const scrollRange = scrollHeight - clientHeight
    const thumbTop = scrollRange > 0 ? (scrollTop / scrollRange) * maxThumbTop : 0

    setScrollMetrics((prev) => {
      if (
        prev.canScroll &&
        Math.abs(prev.thumbTop - thumbTop) < 0.5 &&
        Math.abs(prev.thumbHeight - thumbHeight) < 0.5
      ) {
        return prev
      }
      return { thumbTop, thumbHeight, canScroll: true }
    })

    return true
  }, [])

  const activateScrollbar = useCallback(() => {
    setScrollbarActive(true)
    clearHideTimeout()
  }, [clearHideTimeout])

  const scheduleScrollbarHide = useCallback(() => {
    clearHideTimeout()
    hideScrollbarTimeout.current = window.setTimeout(() => {
      if (!draggingRef.current) {
        setScrollbarActive(false)
      }
    }, autoHideDelay)
  }, [autoHideDelay, clearHideTimeout])

  const handleScroll = useCallback(() => {
    const canScroll = updateScrollbar()
    if (!canScroll) {
      setScrollbarActive(false)
      return
    }
    activateScrollbar()
    scheduleScrollbarHide()
  }, [activateScrollbar, scheduleScrollbarHide, updateScrollbar])

  const handleTrackPointerEnter = useCallback(() => {
    if (!scrollMetrics.canScroll) return
    setHoveringScrollbar(true)
    activateScrollbar()
    scheduleScrollbarHide()
  }, [activateScrollbar, scheduleScrollbarHide, scrollMetrics.canScroll])

  const handleTrackPointerLeave = useCallback(() => {
    setHoveringScrollbar(false)
    scheduleScrollbarHide()
  }, [scheduleScrollbarHide])

  const handleThumbPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (!scrollMetrics.canScroll) return
    event.preventDefault()

    const track = trackRef.current
    const node = scrollRef.current
    if (!track || !node) return

    const rect = track.getBoundingClientRect()
    dragOffsetRef.current = event.clientY - (rect.top + scrollMetrics.thumbTop)

    draggingRef.current = true
    setDraggingScrollbar(true)
    activateScrollbar()

    const onPointerMove = (pointerEvent: PointerEvent) => {
      const currentTrack = trackRef.current
      const currentNode = scrollRef.current
      if (!currentTrack || !currentNode) return

      const trackRect = currentTrack.getBoundingClientRect()
      const trackHeight = trackRect.height
      const ratio = currentNode.clientHeight / currentNode.scrollHeight
      const computedThumbHeight = Math.max(28, Math.min(trackHeight, trackHeight * ratio))
      const maxThumbTop = trackHeight - computedThumbHeight
      const rawTop = pointerEvent.clientY - trackRect.top - dragOffsetRef.current
      const nextThumbTop = Math.max(0, Math.min(rawTop, maxThumbTop > 0 ? maxThumbTop : 0))
      const scrollRange = currentNode.scrollHeight - currentNode.clientHeight
      currentNode.scrollTop = scrollRange > 0 ? (nextThumbTop / (maxThumbTop || 1)) * scrollRange : 0
    }

    const onPointerUp = () => {
      draggingRef.current = false
      setDraggingScrollbar(false)
      scheduleScrollbarHide()
      document.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerup', onPointerUp)
      activePointerListeners.current = null
    }

    activePointerListeners.current = { move: onPointerMove, up: onPointerUp }

    document.addEventListener('pointermove', onPointerMove)
    document.addEventListener('pointerup', onPointerUp, { once: true })
  }, [activateScrollbar, scheduleScrollbarHide, scrollMetrics.canScroll, scrollMetrics.thumbTop])

  useEffect(() => {
    updateScrollbar()
  }, [updateScrollbar])

  useEffect(() => {
    if (!dependencies.length) return
    updateScrollbar()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, dependencies)

  useEffect(() => {
    if (!observeResize) return

    const onResize = () => updateScrollbar()
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [observeResize, updateScrollbar])

  useEffect(() => {
    if (!scrollMetrics.canScroll) {
      setScrollbarActive(false)
    }
  }, [scrollMetrics.canScroll])

  useEffect(() => {
    return () => {
      clearHideTimeout()
      const listeners = activePointerListeners.current
      if (listeners?.move) document.removeEventListener('pointermove', listeners.move)
      if (listeners?.up) document.removeEventListener('pointerup', listeners.up)
      activePointerListeners.current = null
    }
  }, [clearHideTimeout])

  return useMemo(() => ({
    scrollRef,
    trackRef,
    scrollMetrics,
    scrollbarActive,
    draggingScrollbar,
    hoveringScrollbar,
    handleScroll,
    handleTrackPointerEnter,
    handleTrackPointerLeave,
    handleThumbPointerDown,
    updateScrollbar,
  }), [
    draggingScrollbar,
    handleScroll,
    handleThumbPointerDown,
    handleTrackPointerEnter,
    handleTrackPointerLeave,
    hoveringScrollbar,
    scrollMetrics,
    scrollbarActive,
    updateScrollbar,
  ])
}
