import { useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  CornerUpLeft,
  Image as ImageIcon,
  ImagePlus,
  Lock,
  Pin,
  ShieldCheck,
  Trash2,
  Unlock,
  ZoomIn
} from 'lucide-react'
import type { MediaItem, ThemeProfile } from '@shared/types'

export interface ImageDrawerProps {
  open: boolean
  media: MediaItem[]
  autoCapture: boolean
  theme: ThemeProfile
  onToggleOpen: () => void
  onToggleAutoCapture: () => void
  onCaptureClipboard: () => void
  onImportFiles: (files: FileList | File[]) => void
  onClearUnlocked: () => void
  onInsertMedia: (media: MediaItem) => void
  onOpenLightbox: (mediaId: string) => void
  onCopyImage: (mediaId: string) => void
  onPinImage: (mediaId: string) => void
  onToggleLock: (mediaId: string) => void
  onDeleteMedia: (mediaId: string, force?: boolean) => Promise<{ deleted: boolean; referencedInNotes: string[] }>
}

export function ImageDrawer(props: ImageDrawerProps): React.JSX.Element {
  const { open, media, autoCapture, theme } = props
  const stripRef = useRef<HTMLDivElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<MediaItem | null>(null)

  const handleStripWheel = (e: React.WheelEvent<HTMLDivElement>): void => {
    const el = stripRef.current
    if (!el || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
    el.scrollLeft += e.deltaY
  }

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, img: MediaItem): void => {
    e.dataTransfer.effectAllowed = 'copy'
    e.dataTransfer.setData(
      'application/x-floatpad-media',
      JSON.stringify({
        id: img.id,
        label: img.label,
        mediaUrl: img.mediaUrl
      })
    )
  }

  const handleRequestDelete = async (img: MediaItem): Promise<void> => {
    if (img.referencedInNotes.length > 0) {
      setConfirmDeleteItem(img)
      return
    }
    const res = await props.onDeleteMedia(img.id, false)
    if (!res.deleted && res.referencedInNotes.length > 0) {
      setConfirmDeleteItem({ ...img, referencedInNotes: res.referencedInNotes })
    }
  }

  const handleConfirmForceDelete = async (): Promise<void> => {
    if (!confirmDeleteItem) return
    const targetId = confirmDeleteItem.id
    setConfirmDeleteItem(null)
    await props.onDeleteMedia(targetId, true)
  }

  const unlockedCount = media.filter((m) => !m.locked && m.referencedInNotes.length === 0).length
  const showEmptySticker = theme.sticker.enabled && Boolean(theme.sticker.emptyStateUrl)

  return (
    <section className="fp-drawer" aria-label="剪贴板图片抽屉">
      <div className="fp-drawer-header">
        <div className="fp-drawer-left">
          <button
            type="button"
            className="fp-drawer-toggle"
            onClick={props.onToggleOpen}
            title={open ? '收起剪贴板图片抽屉' : '展开剪贴板图片抽屉'}
          >
            <ImageIcon size={13} />
            <span className="fp-drawer-label-full">剪贴板图片</span>
            <span className="fp-drawer-label-short">图片</span>
            <span className="fp-count-pill">{media.length}</span>
            {open ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
          </button>

          <button
            type="button"
            className={`fp-auto-capture-btn ${autoCapture ? 'is-on' : ''}`}
            onClick={props.onToggleAutoCapture}
            title={
              autoCapture
                ? '自动捕获已开启：系统截图或复制图片会自动进入抽屉'
                : '自动捕获已暂停：点击重新启用后台监听'
            }
          >
            <span className="fp-pulse-dot" />
            <span>自动捕获</span>
          </button>
        </div>

        <div className="fp-drawer-actions">
          <button
            type="button"
            className="fp-drawer-action-btn"
            onClick={props.onCaptureClipboard}
            title="粘贴剪贴板图片"
          >
            <ClipboardPaste size={13} />
            <span className="fp-drawer-action-label">粘贴剪贴板</span>
          </button>

          <button
            type="button"
            className="fp-drawer-action-btn"
            onClick={() => fileInputRef.current?.click()}
            title="导入本地图片"
          >
            <ImagePlus size={13} />
            <span className="fp-drawer-action-label">导入图片</span>
          </button>

          <button
            type="button"
            className="fp-drawer-action-btn is-danger"
            disabled={unlockedCount === 0}
            onClick={props.onClearUnlocked}
            title="清空未锁定且未被正文引用的图片"
          >
            <Trash2 size={13} />
            <span className="fp-drawer-action-label">清空未锁定</span>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                props.onImportFiles(e.target.files)
              }
              e.target.value = ''
            }}
          />
        </div>
      </div>

      <div className={`fp-drawer-body ${open ? '' : 'is-closed'}`}>
        {media.length === 0 ? (
          <div className="fp-drawer-empty">
            {showEmptySticker && (
              <img
                src={theme.sticker.emptyStateUrl}
                alt=""
                className="fp-drawer-empty-sticker"
                draggable={false}
              />
            )}
            <div className="fp-drawer-empty-text">
              <div className="fp-drawer-empty-title">暂无剪贴板图片</div>
              <div className="fp-drawer-empty-sub">
                按 Ctrl+V 粘贴截图，或直接将图片文件拖入窗口即可中转与插入正文
              </div>
            </div>
          </div>
        ) : (
          <div
            ref={stripRef}
            className="fp-drawer-strip fp-scroll"
            onWheel={handleStripWheel}
          >
            {media.map((img) => {
              const refCount = img.referencedInNotes.length
              return (
                <div
                  key={img.id}
                  className={`fp-media-card ${img.locked ? 'is-locked' : ''}`}
                  draggable={true}
                  onDragStart={(e) => handleDragStart(e, img)}
                  onClick={() => props.onOpenLightbox(img.id)}
                  title={`${img.label} (${img.width}×${img.height}) · 拖拽可直达正文光标位置`}
                >
                  <img
                    src={img.thumbUrl}
                    alt={img.label}
                    className="fp-media-thumb"
                    draggable={false}
                  />

                  <div className="fp-media-badges">
                    {img.locked && (
                      <span className="fp-media-badge is-locked">
                        <Lock size={9} />
                        <span>已锁</span>
                      </span>
                    )}
                    {refCount > 0 && (
                      <span
                        className="fp-media-badge is-referenced"
                        title={`正被 ${refCount} 篇便签引用，清空时自动保护`}
                      >
                        <ShieldCheck size={9} />
                        <span>正文引用</span>
                      </span>
                    )}
                  </div>

                  <div className="fp-media-meta">
                    <span>
                      {img.width > 0 && img.height > 0 ? `${img.width}×${img.height}` : img.ext.toUpperCase()}
                    </span>
                  </div>

                  <div className="fp-media-overlay">
                    <button
                      type="button"
                      className="fp-media-insert-btn"
                      onClick={(e) => {
                        e.stopPropagation()
                        props.onInsertMedia(img)
                      }}
                      title="在编辑器光标处插入图片引用"
                    >
                      <CornerUpLeft size={12} />
                      <span>插入正文</span>
                    </button>

                    <div className="fp-media-tool-row">
                      <button
                        type="button"
                        className="fp-media-tool-btn"
                        title="放大预览"
                        onClick={(e) => {
                          e.stopPropagation()
                          props.onOpenLightbox(img.id)
                        }}
                      >
                        <ZoomIn size={11} />
                      </button>
                      <button
                        type="button"
                        className="fp-media-tool-btn"
                        title="复制图片回系统剪贴板"
                        onClick={(e) => {
                          e.stopPropagation()
                          props.onCopyImage(img.id)
                        }}
                      >
                        <Copy size={11} />
                      </button>
                      <button
                        type="button"
                        className="fp-media-tool-btn"
                        title="钉出为独立挂看窗"
                        onClick={(e) => {
                          e.stopPropagation()
                          props.onPinImage(img.id)
                        }}
                      >
                        <Pin size={11} />
                      </button>
                      <button
                        type="button"
                        className={`fp-media-tool-btn ${img.locked ? 'is-locked' : ''}`}
                        title={img.locked ? '解除锁定' : '锁定保护（不被清空）'}
                        onClick={(e) => {
                          e.stopPropagation()
                          props.onToggleLock(img.id)
                        }}
                      >
                        {img.locked ? <Lock size={11} /> : <Unlock size={11} />}
                      </button>
                      <button
                        type="button"
                        className="fp-media-tool-btn is-danger"
                        title={refCount > 0 ? '正被便签引用，点击确认删除' : '删除图片'}
                        onClick={(e) => {
                          e.stopPropagation()
                          void handleRequestDelete(img)
                        }}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Confirm modal when deleting a media item referenced in active notes */}
      {confirmDeleteItem && (
        <div
          className="fp-modal-backdrop"
          style={{ position: 'fixed' }}
          onClick={() => setConfirmDeleteItem(null)}
        >
          <div
            className="fp-modal-shell is-compact"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="fp-modal-header">
              <div className="fp-modal-title-group">
                <ShieldCheck size={16} style={{ color: 'var(--fp-warning)' }} />
                <span>确认删除被引用的图片</span>
              </div>
            </div>
            <div className="fp-modal-body" style={{ fontSize: 12.5, lineHeight: 1.6 }}>
              <div>
                图片 <strong>{confirmDeleteItem.label}</strong> 当前正被{' '}
                <strong>{confirmDeleteItem.referencedInNotes.length}</strong> 篇便签引用。
              </div>
              <div style={{ color: 'var(--fp-text-subtle)' }}>
                强制删除后，对应便签中的图片预览将无法加载。确认继续吗？
              </div>
            </div>
            <div className="fp-modal-footer">
              <span />
              <div className="fp-modal-footer-group">
                <button
                  type="button"
                  className="fp-btn is-sm"
                  onClick={() => setConfirmDeleteItem(null)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="fp-btn is-sm is-danger"
                  onClick={() => void handleConfirmForceDelete()}
                >
                  仍要删除
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
