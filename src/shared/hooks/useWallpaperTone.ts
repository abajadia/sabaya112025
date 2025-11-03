import { useEffect, useMemo, useState } from 'react'
import { useSettings } from '@/shared/state/settings'

type WallpaperTone = 'light' | 'dark'

type WallpaperToneOptions = {
  sampleRect?: DOMRect | null
}

type RGB = { r: number; g: number; b: number }
type RectSnapshot = { left: number; top: number; width: number; height: number }

const toneCache = new Map<string, WallpaperTone>()
const DEFAULT_TONE: WallpaperTone = 'light'
const SAMPLE_WIDTH = 64
const MIN_CONTRAST = 4
const SLATE_RGB: RGB = { r: 100, g: 116, b: 139 }
const WHITE_RGB: RGB = { r: 255, g: 255, b: 255 }

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max)
}

function srgbToLinear(component: number) {
  const channel = component / 255
  if (channel <= 0.03928) {
    return channel / 12.92
  }
  return ((channel + 0.055) / 1.055) ** 2.4
}

function relativeLuminance({ r, g, b }: RGB) {
  const rl = srgbToLinear(r)
  const gl = srgbToLinear(g)
  const bl = srgbToLinear(b)
  return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl
}

function contrastRatio(foreground: RGB, background: RGB) {
  const l1 = relativeLuminance(foreground)
  const l2 = relativeLuminance(background)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

function blendWithBackground(foreground: RGB, background: RGB, alpha: number): RGB {
  const a = clamp(alpha, 0, 1)
  return {
    r: foreground.r * a + background.r * (1 - a),
    g: foreground.g * a + background.g * (1 - a),
    b: foreground.b * a + background.b * (1 - a),
  }
}

function createCacheKey(
  wallpaper: string,
  rect: RectSnapshot | null,
  viewportWidth: number,
  viewportHeight: number,
): string {
  if (!rect || viewportWidth === 0 || viewportHeight === 0) {
    return wallpaper
  }
  const left = Math.round((rect.left / viewportWidth) * 1000)
  const top = Math.round((rect.top / viewportHeight) * 1000)
  const width = Math.round((rect.width / viewportWidth) * 1000)
  const height = Math.round((rect.height / viewportHeight) * 1000)
  return `${wallpaper}|${left}|${top}|${width}|${height}`
}

function computeRegionBounds(
  rect: RectSnapshot | null,
  viewportWidth: number,
  viewportHeight: number,
  canvasWidth: number,
  canvasHeight: number,
) {
  if (!rect || viewportWidth === 0 || viewportHeight === 0) {
    return { startX: 0, endX: canvasWidth, startY: 0, endY: canvasHeight }
  }

  const leftRatio = clamp(rect.left / viewportWidth, 0, 1)
  const rightRatio = clamp((rect.left + rect.width) / viewportWidth, 0, 1)
  const topRatio = clamp(rect.top / viewportHeight, 0, 1)
  const bottomRatio = clamp((rect.top + rect.height) / viewportHeight, 0, 1)

  const startX = Math.min(canvasWidth - 1, Math.max(0, Math.floor(leftRatio * canvasWidth)))
  const endX = Math.min(canvasWidth, Math.max(startX + 1, Math.ceil(rightRatio * canvasWidth)))
  const startY = Math.min(canvasHeight - 1, Math.max(0, Math.floor(topRatio * canvasHeight)))
  const endY = Math.min(canvasHeight, Math.max(startY + 1, Math.ceil(bottomRatio * canvasHeight)))

  if (startX >= endX || startY >= endY) {
    return { startX: 0, endX: canvasWidth, startY: 0, endY: canvasHeight }
  }

  return { startX, endX, startY, endY }
}

type RegionAnalysis = {
  average: RGB
  minWhiteContrast: number
  minSlateContrast: number
}

function analyzeRegion(
  data: Uint8ClampedArray,
  canvasWidth: number,
  bounds: { startX: number; endX: number; startY: number; endY: number },
): RegionAnalysis {
  let sumR = 0
  let sumG = 0
  let sumB = 0
  let count = 0
  let minWhiteContrast = Number.POSITIVE_INFINITY
  let minSlateContrast = Number.POSITIVE_INFINITY

  const computeWhiteContrast = (background: RGB) => {
    const whiteOpaque = contrastRatio(WHITE_RGB, background)
    const whiteWithOpacity = contrastRatio(blendWithBackground(WHITE_RGB, background, 0.85), background)
    return Math.max(whiteOpaque, whiteWithOpacity)
  }

  for (let y = bounds.startY; y < bounds.endY; y += 1) {
    for (let x = bounds.startX; x < bounds.endX; x += 1) {
      const index = (y * canvasWidth + x) * 4
      const pixel: RGB = {
        r: data[index],
        g: data[index + 1],
        b: data[index + 2],
      }

      sumR += pixel.r
      sumG += pixel.g
      sumB += pixel.b
      count += 1

      const whiteContrast = computeWhiteContrast(pixel)
      if (whiteContrast < minWhiteContrast) {
        minWhiteContrast = whiteContrast
      }

      const slateContrast = contrastRatio(SLATE_RGB, pixel)
      if (slateContrast < minSlateContrast) {
        minSlateContrast = slateContrast
      }
    }
  }

  if (!count) {
    return {
      average: { r: 255, g: 255, b: 255 },
      minWhiteContrast: computeWhiteContrast({ r: 255, g: 255, b: 255 }),
      minSlateContrast: contrastRatio(SLATE_RGB, { r: 255, g: 255, b: 255 }),
    }
  }

  return {
    average: {
      r: sumR / count,
      g: sumG / count,
      b: sumB / count,
    },
    minWhiteContrast,
    minSlateContrast,
  }
}

export function useWallpaperTone(options: WallpaperToneOptions = {}): WallpaperTone {
  const { wallpaper } = useSettings()
  const { sampleRect = null } = options

  const [tone, setTone] = useState<WallpaperTone>(() => DEFAULT_TONE)

  const rectMemo: RectSnapshot | null = useMemo(() => {
    if (!sampleRect) return null
    return {
      left: sampleRect.left,
      top: sampleRect.top,
      width: sampleRect.width,
      height: sampleRect.height,
    }
  }, [sampleRect?.left, sampleRect?.top, sampleRect?.width, sampleRect?.height])

  useEffect(() => {
    if (!wallpaper) {
      setTone(DEFAULT_TONE)
      return
    }

    if (typeof window === 'undefined' || typeof document === 'undefined') {
      setTone(DEFAULT_TONE)
      return
    }

    const viewportWidth = window.innerWidth || 0
    const viewportHeight = window.innerHeight || 0
    const cacheKey = createCacheKey(wallpaper, rectMemo, viewportWidth, viewportHeight)
    const cached = toneCache.get(cacheKey)
    if (cached) {
      setTone(cached)
      return
    }

    let cancelled = false
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.referrerPolicy = 'no-referrer'

    img.onload = () => {
      if (cancelled) return
      try {
        const canvas = document.createElement('canvas')
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) {
          toneCache.set(cacheKey, DEFAULT_TONE)
          setTone(DEFAULT_TONE)
          return
        }

        const aspectRatio = img.width > 0 ? img.height / img.width : 1
        const width = SAMPLE_WIDTH
        const height = Math.max(1, Math.round(width * aspectRatio))
        canvas.width = width
        canvas.height = height
        context.drawImage(img, 0, 0, width, height)

        const { data } = context.getImageData(0, 0, width, height)
        const bounds = computeRegionBounds(rectMemo, viewportWidth, viewportHeight, width, height)
        const analysis = analyzeRegion(data, width, bounds)

        const whiteMinContrast = analysis.minWhiteContrast
        const slateMinContrast = analysis.minSlateContrast
        const whiteMeets = whiteMinContrast >= MIN_CONTRAST
        const slateMeets = slateMinContrast >= MIN_CONTRAST

        let nextTone: WallpaperTone
        if (whiteMeets && !slateMeets) {
          nextTone = 'dark'
        } else if (slateMeets && !whiteMeets) {
          nextTone = 'light'
        } else if (whiteMeets && slateMeets) {
          nextTone = whiteMinContrast >= slateMinContrast ? 'dark' : 'light'
        } else {
          nextTone = whiteMinContrast >= slateMinContrast ? 'dark' : 'light'
        }

        toneCache.set(cacheKey, nextTone)
        setTone(nextTone)
      } catch (error) {
        console.error('[useWallpaperTone] Failed to compute wallpaper tone', error)
        toneCache.set(cacheKey, DEFAULT_TONE)
        setTone(DEFAULT_TONE)
      }
    }

    img.onerror = () => {
      if (cancelled) return
      toneCache.set(cacheKey, DEFAULT_TONE)
      setTone(DEFAULT_TONE)
    }

    img.src = wallpaper

    return () => {
      cancelled = true
    }
  }, [wallpaper, rectMemo])

  return tone
}
