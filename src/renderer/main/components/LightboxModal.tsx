import { useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  CornerUpLeft,
  Lock,
  Pin,
  RotateCcw,
  Unlock,
  X,
  ZoomIn,
  ZoomOut
} from 'lucide-react'
import type { MediaItem } from '@shared/types'

export interface LightboxModalProps {
  media: MediaItem[]
  activeMediaId: string | null
  onSelectMedia: (id: string | null) => void
  onInsertMedia: (media: MediaItem) => void
  onCopyImage: (mediaId: string) => void
  onPinImage: (mediaId: string) => void
  onToggleLock: (mediaId: string) => void
}

const MIN_ZOOM = 0.25
const MAX_ZOOM = 8

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function LightboxModal(props: LightboxModalProps): React.JSX.Element | null {
  const { media, activeMediaId, onSelectMedia } = props
  const activeIndex = activeMediaId ? media.findIndex((m) => m.id === activeMediaId) : -1
  const current = activeIndex >= 0 ? media[activeIndex] : null

  const stageRef = useRef<HTMLDivElement | null>(null)
  const dragOriginRef = useRef<{ x: number; y: number; tx: number; ty: number } | null>(null)

  const [scale, setScale] = useState(1)
  const [translate, setTranslate] = useState({ x: 0, y: 0 })
  const [panning, setPanning] = useState(false)

  useEffect(() => {
    setScale(1)
    setTranslate({ x: 0, y: 0 })
  }, [activeMediaId])

  useEffect(() => {
    if (!current) return
    const handleKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onSelectMedia(null)
      } else if (e.key === 'ArrowLeft' && activeIndex > 0) {
        e.preventDefault()
        onSelectMedia(media[activeIndex - 1].id)
      } else if (e.key === 'ArrowRight' && activeIndex < media.length - 1) {
        e.preventDefault()
        onSelectMedia(media[activeIndex + 1].id)
      } else if (e.key === '0') {
        e.preventDefault()
        setScale(1)
        setTranslate({ x: 0, y: 0 })
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        setScale((prev) => Math.min(MAX_ZOOM, +(prev * 1.25).toFixed(3)))
      } else if (e.key === '-') {
        e.preventDefault()
        setScale((prev) => Math.max(MIN_ZOOM, +(prev / 1.25).toFixed(3)))
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [activeIndex, current, media, onSelectMedia])

  if (!current) return null

  const clampZoom = (value: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value))

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>): void => {
    e.preventDefault()
    const stage = stageRef.current
    if (!stage) return
    const rect = stage.getBoundingClientRect()
    // Cursor offset relative to stage center
    const cx = e.clientX - (rect.left + rect.width / 2)
    const cy = e.clientY - (rect.top + rect.height / 2)

    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15
    const nextScale = clampZoom(scale * factor)
    if (nextScale === scale) return
    const ratio = nextScale / scale

    // Keep the point under cursor stationary while zooming
    setTranslate((prev) => ({
      x: cx - (cx - prev.x) * ratio,
      y: cy - (cy - prev.y) * ratio
    }))
    setScale(nextScale)
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragOriginRef.current = {
      x: e.clientX,
      y: e.clientY,
      tx: translate.x,
      ty: translate.y
    }
    setPanning(true)
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const origin = dragOriginRef.current
    if (!origin) return
    setTranslate({
      x: origin.tx + (e.clientX - origin.x),
      y: origin.ty + (e.clientY - origin.y)
    })
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!dragOriginRef.current) return
    dragOriginRef.current = null
    setPanning(false)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const resetView = (): void => {
    setScale(1)
    setTranslate({ x: 0, y: 0 })
  }

  const zoomPercent = Math.round(scale * 100)
  const sizeLabel = formatBytes(current.sizeBytes)

  return (
    <div
      className="fp-lightbox"
      role="dialog"
      aria-label="图片灯箱预览"
      onClick={() => onSelectMedia(null)}
    >
      <div className="fp-lightbox-top">
        <div className="fp-lightbox-chip" onClick={(e) => e.stopPropagation()}>
          <strong>{current.label}</strong>
          {current.width > 0 && current.height > 0 && (
            <span style={{ opacity: 0.72 }}>
              {current.width}×{current.height}
            </span>
          )}
          {sizeLabel && <span style={{ opacity: 0.6 }}>{sizeLabel}</span>}
          <span style={{ opacity: 0.55 }}>
            {activeIndex + 1} / {media.length}
          </span>
        </div>

        <button
          type="button"
          className="fp-lightbox-chip"
          style={{ cursor: 'pointer' }}
          onClick={(e) => {
            e.stopPropagation()
            onSelectMedia(null)
          }}
          title="关闭灯箱 (Esc)"
        >
          <X size={15} />
          <span>关闭</span>
        </button>
      </div>

      <div
        ref={stageRef}
        className={`fp-lightbox-stage ${panning ? 'is-panning' : ''}`}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={resetView}
      >
        <img
          src={current.mediaUrl}
          alt={current.label}
          className="fp-lightbox-img"
          draggable={false}
          style={{
            transform: `translate(${translate.x}px, ${translate.y}px) scale(${scale})`
          }}
        />

        {media.length > 1 && (
          <>
            <button
              type="button"
              className="fp-lightbox-nav is-prev"
              disabled={activeIndex <= 0}
              onClick={(e) => {
                e.stopPropagation()
                if (activeIndex > 0) onSelectMedia(media[activeIndex - 1].id)
              }}
              title="上一张 (←)"
            >
              <ChevronLeft size={20} />
            </button>

            <button
              type="button"
              className="fp-lightbox-nav is-next"
              disabled={activeIndex >= media.length - 1}
              onClick={(e) => {
                e.stopPropagation()
                if (activeIndex < media.length - 1) onSelectMedia(media[activeIndex + 1].id)
              }}
              title="下一张 (→)"
            >
              <ChevronRight size={20} />
            </button>
          </>
        )}
      </div>

      <div className="fp-lightbox-bar" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          className="fp-lb-btn"
          title="缩小 (-)"
          onClick={() => setScale((s) => clampZoom(s / 1.25))}
        >
          <ZoomOut size={14} />
        </button>
        <span
          style={{
            minWidth: 46,
            textAlign: 'center',
            fontSize: 11.5,
            fontFamily: 'var(--fp-font-mono)',
            color: 'rgba(255,255,255,0.88)'
          }}
        >
          {zoomPercent}%
        </span>
        <button
          type="button"
          className="fp-lb-btn"
          title="放大 (+)"
          onClick={() => setScale((s) => clampZoom(s * 1.25))}
        >
          <ZoomIn size={14} />
        </button>
        <button
          type="button"
          className="fp-lb-btn"
          title="重置 1:1 视图 (0)"
          onClick={resetView}
        >
          <RotateCcw size={13} />
          <span>1:1</span>
        </button>

        <div className="fp-lb-sep" />

        <button
          type="button"
          className="fp-lb-btn is-primary"
          onClick={() => {
            props.onInsertMedia(current)
            onSelectMedia(null)
          }}
          title="插入到当前便签光标位置"
        >
          <CornerUpLeft size={13} />
          <span>插入当前便签</span>
        </button>
        <button
          type="button"
          className="fp-lb-btn"
          onClick={() => props.onCopyImage(current.id)}
          title="复制图片回剪贴板"
        >
          <Copy size={13} />
          <span>复制</span>
        </button>
        <button
          type="button"
          className="fp-lb-btn"
          onClick={() => props.onPinImage(current.id)}
          title="钉出为独立挂看窗"
        >
          <Pin size={13} />
          <span>钉出</span>
        </button>
        <button
          type="button"
          className="fp-lb-btn"
          onClick={() => props.onToggleLock(current.id)}
          title={current.locked ? '解除锁定' : '锁定保护'}
        >
          {current.locked ? <Lock size={13} /> : <Unlock size={13} />}
        </button>
      </div>
    </div>
  )
}
