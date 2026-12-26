import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Feather, Upload } from 'lucide-react'
import { BUILTIN_THEMES, DEFAULT_THEME_ID } from '@shared/presets'
import type { StateSyncPayload, ThemeProfile, ToastPayload } from '@shared/types'

const DRAG_THRESHOLD_PX = 5
const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|avif)$/i

interface DragState {
  active: boolean
  pointerId: number
  downScreenX: number
  downScreenY: number
  grabOffsetX: number
  grabOffsetY: number
  moved: boolean
}

function resolveActiveTheme(themes: ThemeProfile[], activeThemeId: string): ThemeProfile {
  return (
    themes.find((t) => t.id === activeThemeId) ??
    BUILTIN_THEMES.find((t) => t.id === activeThemeId) ??
    themes[0] ??
    BUILTIN_THEMES.find((t) => t.id === DEFAULT_THEME_ID) ??
    BUILTIN_THEMES[0]
  )
}

function isImageFile(file: File): boolean {
  return file.type.startsWith('image/') || IMAGE_EXT_RE.test(file.name)
}

function inferImageMime(file: File): string {
  if (file.type && file.type.startsWith('image/')) {
    return file.type
  }
  const lower = file.name.toLowerCase()
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg'
  if (lower.endsWith('.webp')) return 'image/webp'
  if (lower.endsWith('.gif')) return 'image/gif'
  if (lower.endsWith('.bmp')) return 'image/bmp'
  if (lower.endsWith('.avif')) return 'image/avif'
  return 'image/png'
}

function shouldPulseForReason(reason?: string): boolean {
  if (!reason) return false
  const lower = reason.toLowerCase()
  return (
    lower.includes('relay') ||
    lower.includes('drop') ||
    lower.includes('capture') ||
    lower.includes('quick')
  )
}

export function FloatingBallApp(): React.JSX.Element {
  const [themes, setThemes] = useState<ThemeProfile[]>(BUILTIN_THEMES)
  const [activeThemeId, setActiveThemeId] = useState<string>(DEFAULT_THEME_ID)
  const [mediaCount, setMediaCount] = useState<number>(0)
  const [isDragOver, setIsDragOver] = useState<boolean>(false)
  const [isHovered, setIsHovered] = useState<boolean>(false)
  const [isPressed, setIsPressed] = useState<boolean>(false)
  const [pulseSeq, setPulseSeq] = useState<number>(0)
  const [arriveRingSeq, setArriveRingSeq] = useState<number>(0)
  const [showArriveRings, setShowArriveRings] = useState<boolean>(false)
  const [arriveOrbPhase, setArriveOrbPhase] = useState<'a' | 'b' | null>(null)
  const [isLaunching, setIsLaunching] = useState<boolean>(false)
  const [avatarFailedUrl, setAvatarFailedUrl] = useState<string>('')

  const dragRef = useRef<DragState>({
    active: false,
    pointerId: -1,
    downScreenX: 0,
    downScreenY: 0,
    grabOffsetX: 0,
    grabOffsetY: 0,
    moved: false
  })
  const dragDepthRef = useRef<number>(0)
  const pulseTimerRef = useRef<number | null>(null)
  const arriveOrbTimerRef = useRef<number | null>(null)
  const arriveRingTimerRef = useRef<number | null>(null)
  const arriveToggleRef = useRef<'a' | 'b'>('b')
  const launchTimerRef = useRef<number | null>(null)

  const triggerPulse = useCallback((): void => {
    setPulseSeq((prev) => prev + 1)
    if (pulseTimerRef.current !== null) {
      window.clearTimeout(pulseTimerRef.current)
    }
    pulseTimerRef.current = window.setTimeout(() => {
      pulseTimerRef.current = null
    }, 900)
  }, [])

  const triggerArrive = useCallback((): void => {
    if (launchTimerRef.current !== null) {
      window.clearTimeout(launchTimerRef.current)
      launchTimerRef.current = null
    }
    setIsLaunching(false)

    const nextPhase: 'a' | 'b' = arriveToggleRef.current === 'a' ? 'b' : 'a'
    arriveToggleRef.current = nextPhase
    setArriveOrbPhase(nextPhase)
    setArriveRingSeq((prev) => prev + 1)
    setShowArriveRings(true)

    if (arriveOrbTimerRef.current !== null) {
      window.clearTimeout(arriveOrbTimerRef.current)
    }
    arriveOrbTimerRef.current = window.setTimeout(() => {
      arriveOrbTimerRef.current = null
      setArriveOrbPhase(null)
    }, 380)

    if (arriveRingTimerRef.current !== null) {
      window.clearTimeout(arriveRingTimerRef.current)
    }
    arriveRingTimerRef.current = window.setTimeout(() => {
      arriveRingTimerRef.current = null
      setShowArriveRings(false)
    }, 700)
  }, [])

  const triggerLaunch = useCallback((): void => {
    if (arriveOrbTimerRef.current !== null) {
      window.clearTimeout(arriveOrbTimerRef.current)
      arriveOrbTimerRef.current = null
    }
    if (arriveRingTimerRef.current !== null) {
      window.clearTimeout(arriveRingTimerRef.current)
      arriveRingTimerRef.current = null
    }
    setArriveOrbPhase(null)
    setShowArriveRings(false)
    setIsLaunching(true)

    if (launchTimerRef.current !== null) {
      window.clearTimeout(launchTimerRef.current)
    }
    launchTimerRef.current = window.setTimeout(() => {
      launchTimerRef.current = null
      setIsLaunching(false)
    }, 180)
  }, [])

  useEffect(() => {
    let mounted = true

    void window.floatpad
      .bootstrap()
      .then((data) => {
        if (!mounted) return
        if (data.themes.length > 0) {
          setThemes(data.themes)
        }
        setActiveThemeId(data.settings.activeThemeId || DEFAULT_THEME_ID)
        setMediaCount(data.media.length)
      })
      .catch(() => {
        // Keep built-in defaults if bootstrap fails transiently.
      })

    const offSync = window.floatpad.onStateSync((payload: StateSyncPayload) => {
      if (!mounted) return
      if (payload.themes && payload.themes.length > 0) {
        setThemes(payload.themes)
      }
      if (payload.settings?.activeThemeId) {
        setActiveThemeId(payload.settings.activeThemeId)
      }
      if (payload.media) {
        setMediaCount(payload.media.length)
      }
      if (payload.reason === 'ball-arrive') {
        triggerArrive()
      } else if (payload.reason === 'ball-launch') {
        triggerLaunch()
      } else if (shouldPulseForReason(payload.reason)) {
        triggerPulse()
      }
    })

    const offToast = window.floatpad.onToast((payload: ToastPayload) => {
      if (!mounted) return
      if (payload.level === 'success') {
        triggerPulse()
      }
    })

    return () => {
      mounted = false
      offSync()
      offToast()
      if (pulseTimerRef.current !== null) {
        window.clearTimeout(pulseTimerRef.current)
      }
      if (arriveOrbTimerRef.current !== null) {
        window.clearTimeout(arriveOrbTimerRef.current)
      }
      if (arriveRingTimerRef.current !== null) {
        window.clearTimeout(arriveRingTimerRef.current)
      }
      if (launchTimerRef.current !== null) {
        window.clearTimeout(launchTimerRef.current)
      }
    }
  }, [triggerArrive, triggerLaunch, triggerPulse])

  const activeTheme = useMemo(
    () => resolveActiveTheme(themes, activeThemeId),
    [themes, activeThemeId]
  )

  const avatarUrl =
    activeTheme.sticker.enabled &&
    activeTheme.sticker.ballAvatarUrl &&
    activeTheme.sticker.ballAvatarUrl !== avatarFailedUrl
      ? activeTheme.sticker.ballAvatarUrl
      : ''

  const orbStyle = useMemo(
    () =>
      ({
        '--ball-accent': activeTheme.accentColor,
        '--ball-surface': activeTheme.surfaceColor,
        '--ball-tint': activeTheme.tintColor,
        '--ball-text': activeTheme.textColor
      }) as React.CSSProperties,
    [activeTheme]
  )

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    dragRef.current = {
      active: true,
      pointerId: e.pointerId,
      downScreenX: e.screenX,
      downScreenY: e.screenY,
      grabOffsetX: e.clientX,
      grabOffsetY: e.clientY,
      moved: false
    }
    setIsPressed(true)
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Ignore pointer capture errors on synthetic events.
    }
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const state = dragRef.current
    if (!state.active || state.pointerId !== e.pointerId) return

    const dx = e.screenX - state.downScreenX
    const dy = e.screenY - state.downScreenY
    if (!state.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD_PX) {
      state.moved = true
    }

    if (state.moved) {
      const nextX = Math.round(e.screenX - state.grabOffsetX)
      const nextY = Math.round(e.screenY - state.grabOffsetY)
      void window.floatpad.moveBall(nextX, nextY)
    }
  }

  const endPointer = (e: React.PointerEvent<HTMLDivElement>, allowClick: boolean): void => {
    const state = dragRef.current
    if (!state.active || state.pointerId !== e.pointerId) return

    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    } catch {
      // Ignore release failures.
    }

    const wasMoved = state.moved
    dragRef.current.active = false
    dragRef.current.pointerId = -1
    dragRef.current.moved = false
    setIsPressed(false)

    if (wasMoved) {
      const finalX = Math.round(e.screenX - state.grabOffsetX)
      const finalY = Math.round(e.screenY - state.grabOffsetY)
      void window.floatpad.finishBallDrag(finalX, finalY)
      return
    }

    if (allowClick && e.button === 0) {
      triggerLaunch()
      void window.floatpad.expandFromBall()
    }
  }

  const handleMouseEnter = (): void => {
    setIsHovered(true)
    void window.floatpad.setBallHover(true)
  }

  const handleMouseLeave = (): void => {
    setIsHovered(false)
    void window.floatpad.setBallHover(false)
  }

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>): void => {
    e.preventDefault()
    void window.floatpad.showBallContextMenu()
  }

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>): void => {
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current += 1
    if (arriveOrbTimerRef.current !== null) {
      window.clearTimeout(arriveOrbTimerRef.current)
      arriveOrbTimerRef.current = null
    }
    setArriveOrbPhase(null)
    setIsDragOver(true)
  }

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>): void => {
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
    if (!isDragOver) {
      setIsDragOver(true)
    }
  }

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>): void => {
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) {
      setIsDragOver(false)
    }
  }

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>): Promise<void> => {
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current = 0
    setIsDragOver(false)

    const files = Array.from(e.dataTransfer.files)
    const imageFiles = files.filter(isImageFile)

    if (imageFiles.length > 0) {
      let droppedAny = false
      for (const file of imageFiles) {
        try {
          const buffer = await file.arrayBuffer()
          await window.floatpad.quickDropToFloatPad({
            imageBytes: new Uint8Array(buffer),
            mimeType: inferImageMime(file),
            fileName: file.name,
            source: 'drop'
          })
          droppedAny = true
        } catch {
          // Ignore failed individual file drops.
        }
      }
      if (droppedAny) {
        triggerPulse()
      }
      return
    }

    const plainText = e.dataTransfer.getData('text/plain')
    const htmlText = e.dataTransfer.getData('text/html')
    if (plainText.trim().length > 0) {
      try {
        await window.floatpad.quickDropToFloatPad({
          text: plainText,
          html: htmlText || undefined,
          source: 'drop'
        })
        triggerPulse()
      } catch {
        // Ignore transient drop IPC errors.
      }
    }
  }

  const badgeText = mediaCount > 99 ? '99+' : String(mediaCount)
  const orbClasses = [
    'ball-orb',
    activeTheme.colorScheme === 'dark' ? 'is-dark' : 'is-light',
    isHovered ? 'is-hovered' : '',
    isPressed ? 'is-pressed' : '',
    isDragOver ? 'is-drag-over' : '',
    arriveOrbPhase === 'a' ? 'is-arriving-a' : arriveOrbPhase === 'b' ? 'is-arriving-b' : '',
    isLaunching ? 'is-launching' : ''
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div
      className="ball-canvas"
      style={orbStyle}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={(e) => void handleDrop(e)}
    >
      {showArriveRings && arriveRingSeq > 0 && (
        <>
          <div key={`arrive-1-${arriveRingSeq}`} className="ball-arrive-ring" aria-hidden="true" />
          <div
            key={`arrive-2-${arriveRingSeq}`}
            className="ball-arrive-ring ball-arrive-ring-2"
            aria-hidden="true"
          />
        </>
      )}

      {pulseSeq > 0 && <div key={pulseSeq} className="ball-ripple" aria-hidden="true" />}

      <div
        className={orbClasses}
        role="button"
        tabIndex={0}
        aria-label="展开 FloatPad"
        title="点击展开 · 拖动吸附 · 右键菜单 · 拖入图片或文本入库"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => endPointer(e, true)}
        onPointerCancel={(e) => endPointer(e, false)}
        onContextMenu={handleContextMenu}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            triggerLaunch()
            void window.floatpad.expandFromBall()
          }
        }}
      >
        <div className="ball-glass-layer" aria-hidden="true" />
        <div className="ball-specular" aria-hidden="true" />

        {isDragOver ? (
          <div className="ball-drop-indicator">
            <Upload size={18} strokeWidth={2.2} />
          </div>
        ) : avatarUrl ? (
          <img
            className="ball-avatar"
            src={avatarUrl}
            alt={activeTheme.name}
            draggable={false}
            onError={() => setAvatarFailedUrl(avatarUrl)}
          />
        ) : (
          <Feather className="ball-icon" size={22} strokeWidth={1.8} aria-hidden="true" />
        )}
      </div>

      {isDragOver && (
        <div className="ball-drop-pill" aria-live="polite">
          投喂入库
        </div>
      )}

      {!isDragOver && mediaCount > 0 && (
        <span className="ball-count-pill" aria-label={`剪贴板图片 ${mediaCount} 张`}>
          {badgeText}
        </span>
      )}
    </div>
  )
}
