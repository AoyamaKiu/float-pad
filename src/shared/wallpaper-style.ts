import type { CSSProperties } from 'react'
import { DEFAULT_WALLPAPER_TRANSFORM } from './presets'
import type {
  WallpaperAnchor,
  WallpaperEdgeMode,
  WallpaperFit,
  WallpaperTransform
} from './types'

export const ANCHOR_COORDS: Record<WallpaperAnchor, { x: number; y: number; label: string }> = {
  'top-left': { x: 0, y: 0, label: '左上' },
  'top-center': { x: 50, y: 0, label: '顶部居中' },
  'top-right': { x: 100, y: 0, label: '右上' },
  'center-left': { x: 0, y: 50, label: '左侧居中' },
  'center': { x: 50, y: 50, label: '居中' },
  'center-right': { x: 100, y: 50, label: '右侧居中' },
  'bottom-left': { x: 0, y: 100, label: '左下' },
  'bottom-center': { x: 50, y: 100, label: '底部居中' },
  'bottom-right': { x: 100, y: 100, label: '右下' }
}

const VALID_FITS = new Set<WallpaperFit>(['cover', 'contain', 'fit-height', 'fit-width'])
const VALID_ANCHORS = new Set<WallpaperAnchor>(Object.keys(ANCHOR_COORDS) as WallpaperAnchor[])
const VALID_EDGE_MODES = new Set<WallpaperEdgeMode>([
  'none',
  'feather',
  'reading-fade',
  'blur-fill'
])

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, value))
}

function round(value: number, digits = 3): number {
  const factor = 10 ** digits
  return Math.round(value * factor) / factor
}

function formatOffset(base: string, offsetPct: number): string {
  if (base === '0%') return `${round(offsetPct, 2)}%`
  if (offsetPct === 0) return base
  const sign = offsetPct > 0 ? '+' : '-'
  return `calc(${base} ${sign} ${round(Math.abs(offsetPct), 2)}%)`
}

export function normalizeWallpaperTransform(
  input?: Partial<WallpaperTransform> | null
): WallpaperTransform {
  const src = input && typeof input === 'object' ? input : {}

  const fit: WallpaperFit =
    typeof src.fit === 'string' && VALID_FITS.has(src.fit as WallpaperFit)
      ? (src.fit as WallpaperFit)
      : DEFAULT_WALLPAPER_TRANSFORM.fit

  const anchor: WallpaperAnchor =
    typeof src.anchor === 'string' && VALID_ANCHORS.has(src.anchor as WallpaperAnchor)
      ? (src.anchor as WallpaperAnchor)
      : DEFAULT_WALLPAPER_TRANSFORM.anchor

  const rawScale = typeof src.scale === 'number' ? src.scale : DEFAULT_WALLPAPER_TRANSFORM.scale
  const scale = Number.isFinite(rawScale) ? round(clamp(rawScale, 0.5, 2.0), 3) : DEFAULT_WALLPAPER_TRANSFORM.scale

  const rawOffsetX = typeof src.offsetX === 'number' ? src.offsetX : DEFAULT_WALLPAPER_TRANSFORM.offsetX
  const offsetX = Number.isFinite(rawOffsetX)
    ? round(clamp(rawOffsetX, -50, 50), 2)
    : DEFAULT_WALLPAPER_TRANSFORM.offsetX

  const rawOffsetY = typeof src.offsetY === 'number' ? src.offsetY : DEFAULT_WALLPAPER_TRANSFORM.offsetY
  const offsetY = Number.isFinite(rawOffsetY)
    ? round(clamp(rawOffsetY, -50, 50), 2)
    : DEFAULT_WALLPAPER_TRANSFORM.offsetY

  const edgeMode: WallpaperEdgeMode =
    typeof src.edgeMode === 'string' && VALID_EDGE_MODES.has(src.edgeMode as WallpaperEdgeMode)
      ? (src.edgeMode as WallpaperEdgeMode)
      : DEFAULT_WALLPAPER_TRANSFORM.edgeMode

  const rawStrength =
    typeof src.edgeStrength === 'number' ? src.edgeStrength : DEFAULT_WALLPAPER_TRANSFORM.edgeStrength
  const edgeStrength = Number.isFinite(rawStrength)
    ? round(clamp(rawStrength, 0, 1), 3)
    : DEFAULT_WALLPAPER_TRANSFORM.edgeStrength

  return {
    fit,
    anchor,
    scale,
    offsetX,
    offsetY,
    edgeMode,
    edgeStrength
  }
}

export interface ComputeWallpaperRenderParams {
  url: string
  opacity: number
  blurPx: number
  transform?: Partial<WallpaperTransform> | null
}

export interface WallpaperRenderStyles {
  url: string
  transform: WallpaperTransform
  /** Full-bleed blurred backing copy rendered only when `edgeMode === 'blur-fill'`. */
  backdropStyle: CSSProperties | null
  /** Container-level opacity and edge fade masks. */
  stageStyle: CSSProperties
  /** Foreground `<img>` positioning, sizing, anchor origin, transform, and blur filter. */
  imageStyle: CSSProperties
}

function buildFourEdgeFeatherMask(insetPct: number): {
  maskImage: string
  WebkitMaskImage: string
  maskComposite: CSSProperties['maskComposite']
  WebkitMaskComposite: string
  maskRepeat: CSSProperties['maskRepeat']
  WebkitMaskRepeat: string
  maskSize: CSSProperties['maskSize']
  WebkitMaskSize: string
} {
  const start = round(insetPct, 2)
  const end = round(100 - insetPct, 2)
  const maskH = `linear-gradient(to right, transparent 0%, black ${start}%, black ${end}%, transparent 100%)`
  const maskV = `linear-gradient(to bottom, transparent 0%, black ${start}%, black ${end}%, transparent 100%)`
  const combined = `${maskH}, ${maskV}`
  return {
    maskImage: combined,
    WebkitMaskImage: combined,
    maskComposite: 'intersect',
    WebkitMaskComposite: 'source-in',
    maskRepeat: 'no-repeat',
    WebkitMaskRepeat: 'no-repeat',
    maskSize: '100% 100%',
    WebkitMaskSize: '100% 100%'
  }
}

function buildReadingFadeMask(anchor: WallpaperAnchor, strength: number): string {
  const fadeEnd = round(18 + strength * 52, 2)
  const soft1 = round(fadeEnd * 0.32, 2)
  const soft2 = round(fadeEnd * 0.68, 2)
  const linearStops = `transparent 0%, rgba(0, 0, 0, 0.14) ${soft1}%, rgba(0, 0, 0, 0.56) ${soft2}%, black ${fadeEnd}%, black 100%`

  if (anchor.endsWith('-right')) {
    return `linear-gradient(to right, ${linearStops})`
  }
  if (anchor.endsWith('-left')) {
    return `linear-gradient(to left, ${linearStops})`
  }
  if (anchor === 'top-center') {
    return `linear-gradient(to top, ${linearStops})`
  }
  if (anchor === 'bottom-center') {
    return `linear-gradient(to bottom, ${linearStops})`
  }

  // `center`: soft radial spotlight keeping the middle vivid and fading edges into the veil
  const inner = round(Math.max(12, 56 - strength * 36), 2)
  const mid = round(Math.max(inner + 14, 82 - strength * 22), 2)
  return `radial-gradient(ellipse at 50% 50%, black ${inner}%, rgba(0, 0, 0, 0.42) ${mid}%, transparent 100%)`
}

export function computeWallpaperRenderStyles(
  params: ComputeWallpaperRenderParams
): WallpaperRenderStyles {
  const t = normalizeWallpaperTransform(params.transform)
  const coords = ANCHOR_COORDS[t.anchor]
  const safeOpacity = Number.isFinite(params.opacity) ? round(clamp(params.opacity, 0, 1), 3) : 1
  const safeBlur = Number.isFinite(params.blurPx) ? round(clamp(params.blurPx, 0, 64), 2) : 0

  // Small automatic bleed prevents white/transparent edge halos when blurring full-bleed cover art
  const bleedFactor = safeBlur > 0 && t.fit === 'cover' ? 1 + Math.min(0.18, safeBlur * 0.005) : 1
  const effectiveScale = round(t.scale * bleedFactor, 4)

  const stageStyle: CSSProperties = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    opacity: safeOpacity,
    overflow: 'hidden',
    pointerEvents: 'none'
  }

  let backdropStyle: CSSProperties | null = null

  if (t.edgeMode === 'feather' && t.edgeStrength > 0) {
    Object.assign(stageStyle, buildFourEdgeFeatherMask(t.edgeStrength * 36))
  } else if (t.edgeMode === 'reading-fade' && t.edgeStrength > 0) {
    const mask = buildReadingFadeMask(t.anchor, t.edgeStrength)
    stageStyle.maskImage = mask
    stageStyle.WebkitMaskImage = mask
    stageStyle.maskRepeat = 'no-repeat'
    stageStyle.WebkitMaskRepeat = 'no-repeat'
    stageStyle.maskSize = '100% 100%'
    stageStyle.WebkitMaskSize = '100% 100%'
  } else if (t.edgeMode === 'blur-fill') {
    backdropStyle = {
      position: 'absolute',
      inset: '-6%',
      width: '112%',
      height: '112%',
      objectFit: 'cover',
      objectPosition: '50% 50%',
      opacity: round(clamp(safeOpacity * 0.72, 0, 1), 3),
      filter: 'blur(20px) saturate(1.15)',
      pointerEvents: 'none'
    }
    if (t.edgeStrength > 0) {
      Object.assign(stageStyle, buildFourEdgeFeatherMask(t.edgeStrength * 22))
    }
  }

  const origin = `${coords.x}% ${coords.y}%`
  const imageStyle: CSSProperties = {
    position: 'absolute',
    maxWidth: 'none',
    maxHeight: 'none',
    transformOrigin: origin,
    filter: safeBlur > 0 ? `blur(${safeBlur}px)` : 'none',
    pointerEvents: 'none',
    userSelect: 'none'
  }

  if (t.fit === 'cover' || t.fit === 'contain') {
    imageStyle.inset = 0
    imageStyle.width = '100%'
    imageStyle.height = '100%'
    imageStyle.objectFit = t.fit
    imageStyle.objectPosition = origin
    imageStyle.transform = `translate(${round(t.offsetX, 2)}%, ${round(t.offsetY, 2)}%) scale(${effectiveScale})`
  } else {
    if (t.fit === 'fit-height') {
      imageStyle.height = '100%'
      imageStyle.width = 'auto'
    } else {
      imageStyle.width = '100%'
      imageStyle.height = 'auto'
    }

    let baseTx = '0%'
    if (coords.x === 0) {
      imageStyle.left = 0
    } else if (coords.x === 50) {
      imageStyle.left = '50%'
      baseTx = '-50%'
    } else {
      imageStyle.right = 0
    }

    let baseTy = '0%'
    if (coords.y === 0) {
      imageStyle.top = 0
    } else if (coords.y === 50) {
      imageStyle.top = '50%'
      baseTy = '-50%'
    } else {
      imageStyle.bottom = 0
    }

    const tx = formatOffset(baseTx, t.offsetX)
    const ty = formatOffset(baseTy, t.offsetY)
    imageStyle.transform = `translate(${tx}, ${ty}) scale(${effectiveScale})`
  }

  return {
    url: params.url,
    transform: t,
    backdropStyle,
    stageStyle,
    imageStyle
  }
}
