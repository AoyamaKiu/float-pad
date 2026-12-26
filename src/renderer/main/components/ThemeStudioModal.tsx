import { useEffect, useRef, useState } from 'react'
import {
  CopyPlus,
  Download,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Layers,
  Palette,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import { DEFAULT_WALLPAPER_TRANSFORM } from '@shared/presets'
import {
  ANCHOR_COORDS,
  computeWallpaperRenderStyles,
  normalizeWallpaperTransform
} from '@shared/wallpaper-style'
import type {
  AppSettings,
  ColorScheme,
  GlassMaterial,
  ThemeAssetKind,
  ThemeProfile,
  UnfocusedBlurMode,
  WallpaperAnchor,
  WallpaperEdgeMode,
  WallpaperFit,
  WallpaperTransform
} from '@shared/types'

export interface ThemeStudioModalProps {
  themes: ThemeProfile[]
  activeThemeId: string
  unfocusedBlurMode: UnfocusedBlurMode
  unfocusedOpacity: number
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>
  onClose: () => void
  onSelectTheme: (themeId: string) => void
  onPreviewDraft: (draft: ThemeProfile | null) => void
  onSaveTheme: (theme: ThemeProfile, toastMessage?: string) => Promise<ThemeProfile | null>
  onDeleteTheme: (themeId: string) => Promise<void>
  onPickAsset: (kind: ThemeAssetKind) => Promise<string | null>
  onExportTheme: (themeId: string) => Promise<void>
  onImportTheme: () => Promise<ThemeProfile | null>
}

function cloneTheme(theme: ThemeProfile): ThemeProfile {
  return {
    ...theme,
    wallpaperTransform: normalizeWallpaperTransform(theme.wallpaperTransform),
    sticker: {
      ...theme.sticker,
      quotes: [...theme.sticker.quotes]
    }
  }
}

type PreviewAspectMode = 'current' | 'narrow' | 'wide'

const WALLPAPER_FIT_OPTIONS: Array<{ value: WallpaperFit; label: string; desc: string }> = [
  { value: 'cover', label: '铺满裁切', desc: '填满窗口区域，自动裁切多余边缘' },
  { value: 'contain', label: '完整显示', desc: '完整呈现整张壁纸，按比例保留全部画面' },
  { value: 'fit-height', label: '按高适配', desc: '贴合窗口高度，宽度按比例自然伸展' },
  { value: 'fit-width', label: '按宽适配', desc: '贴合窗口宽度，高度按比例自然伸展' }
]

const WALLPAPER_ANCHOR_GRID: WallpaperAnchor[] = [
  'top-left',
  'top-center',
  'top-right',
  'center-left',
  'center',
  'center-right',
  'bottom-left',
  'bottom-center',
  'bottom-right'
]

const WALLPAPER_EDGE_OPTIONS: Array<{ value: WallpaperEdgeMode; label: string; desc: string }> = [
  { value: 'none', label: '无处理', desc: '保持壁纸原始边缘，不叠加渐变遮罩或柔焦补边。' },
  { value: 'feather', label: '四周羽化', desc: '柔和淡出四条边缘，使其自然融入面板底色与毛玻璃。' },
  {
    value: 'reading-fade',
    label: '阅读区渐隐',
    desc: '沿锚点对侧向阅读区渐隐，既突出角色主体又保障文字清晰易读。'
  },
  { value: 'blur-fill', label: '柔焦补边', desc: '在底层铺设柔焦放大副本，消除留白模式下的硬边割裂感。' }
]

function formatSignedPercent(value: number): string {
  const rounded = Math.round(value)
  if (rounded === 0) return '0%'
  return rounded > 0 ? `+${rounded}%` : `${rounded}%`
}

const GLASS_OPTIONS: Array<{ value: GlassMaterial; label: string; desc: string }> = [
  { value: 'acrylic', label: '亚克力 (Acrylic)', desc: '强通透磨砂' },
  { value: 'mica', label: '云母 (Mica)', desc: '柔和桌面色调' },
  { value: 'none', label: '无材质', desc: '纯色实底' }
]

const COLOR_SCHEMES: Array<{ value: ColorScheme; label: string }> = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' }
]

const UNFOCUSED_BLUR_OPTIONS: Array<{ value: UnfocusedBlurMode; label: string; desc: string }> = [
  { value: 'native', label: '原生稳定', desc: 'Win11 原生亚克力 / 云母（默认）' },
  { value: 'swca-blur', label: '失焦常驻', desc: '聚焦、失焦与拖动全程保持实时毛玻璃' }
]

interface ColorFieldProps {
  label: string
  value: string
  onChange: (hex: string) => void
}

function ColorField({ label, value, onChange }: ColorFieldProps): React.JSX.Element {
  return (
    <div className="fp-field">
      <div className="fp-field-label">
        <span>{label}</span>
      </div>
      <div className="fp-color-row">
        <input
          type="color"
          className="fp-color-swatch"
          value={/^#[0-9a-fA-F]{6}$/.test(value) ? value : '#3b82f6'}
          onChange={(e) => onChange(e.target.value)}
        />
        <input
          type="text"
          className="fp-color-hex"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      </div>
    </div>
  )
}

export function ThemeStudioModal(props: ThemeStudioModalProps): React.JSX.Element {
  const { themes, activeThemeId, onPreviewDraft } = props

  const initialTheme = themes.find((t) => t.id === activeThemeId) ?? themes[0]
  const [draft, setDraft] = useState<ThemeProfile>(() => cloneTheme(initialTheme))
  const [quotesText, setQuotesText] = useState<string>(() => initialTheme.sticker.quotes.join('\n'))
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [peekMain, setPeekMain] = useState(false)
  const [previewAspect, setPreviewAspect] = useState<PreviewAspectMode>('current')
  const [winSize, setWinSize] = useState<{ w: number; h: number }>(() => ({
    w: Math.max(320, window.innerWidth),
    h: Math.max(320, window.innerHeight)
  }))
  const [wellWidth, setWellWidth] = useState<number>(560)
  const [draggingPreview, setDraggingPreview] = useState(false)
  const previewWellRef = useRef<HTMLDivElement | null>(null)
  const dragStateRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    startOffsetX: number
    startOffsetY: number
    frameWidth: number
    frameHeight: number
  } | null>(null)
  const sourceThemeNameRef = useRef<string>(initialTheme.name)

  // Ensure draft preview clears cleanly only on unmount (not on every prop identity change)
  const previewRef = useRef(onPreviewDraft)
  previewRef.current = onPreviewDraft
  useEffect(() => {
    onPreviewDraft(draft)
  }, [draft, onPreviewDraft])

  useEffect(() => {
    return () => {
      previewRef.current(null)
    }
  }, [])

  useEffect(() => {
    const handleResize = (): void => {
      setWinSize({
        w: Math.max(320, window.innerWidth),
        h: Math.max(320, window.innerHeight)
      })
    }
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [])

  useEffect(() => {
    const el = previewWellRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const updateWidth = (): void => {
      const next = Math.round(el.clientWidth)
      if (next > 0) setWellWidth(next)
    }
    updateWidth()
    const observer = new ResizeObserver(updateWidth)
    observer.observe(el)
    return () => observer.disconnect()
  }, [draft.wallpaperUrl, peekMain])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (peekMain) {
          setPeekMain(false)
        } else {
          props.onClose()
        }
        return
      }
      if (peekMain && e.code === 'Space') {
        const target = e.target as HTMLElement | null
        const tag = target?.tagName
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          tag === 'BUTTON' ||
          target?.isContentEditable
        ) {
          return
        }
        e.preventDefault()
        setPeekMain(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [props, peekMain])

  const patchDraft = (patch: Partial<ThemeProfile>): void => {
    setDraft((prev) => ({ ...prev, ...patch }))
    setDirty(true)
  }

  const patchWallpaperTransform = (patch: Partial<WallpaperTransform>): void => {
    setDraft((prev) => ({
      ...prev,
      wallpaperTransform: normalizeWallpaperTransform({
        ...prev.wallpaperTransform,
        ...patch
      })
    }))
    setDirty(true)
  }

  const patchSticker = (patch: Partial<ThemeProfile['sticker']>): void => {
    setDraft((prev) => ({
      ...prev,
      sticker: { ...prev.sticker, ...patch }
    }))
    setDirty(true)
  }

  const handleSelectGalleryTheme = (theme: ThemeProfile): void => {
    sourceThemeNameRef.current = theme.name
    setDraft(cloneTheme(theme))
    setQuotesText(theme.sticker.quotes.join('\n'))
    setDirty(false)
    setConfirmDelete(false)
    props.onSelectTheme(theme.id)
  }

  const buildSanitizedDraft = (overrides?: Partial<ThemeProfile>): ThemeProfile => {
    const quotes = quotesText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)
    return {
      ...draft,
      ...overrides,
      wallpaperTransform: normalizeWallpaperTransform(
        overrides?.wallpaperTransform ?? draft.wallpaperTransform
      ),
      sticker: {
        ...draft.sticker,
        quotes
      }
    }
  }

  const handleSaveUpdate = async (): Promise<void> => {
    setSaving(true)
    if (draft.builtin) {
      const trimmedName = draft.name.trim()
      const sourceName = sourceThemeNameRef.current
      const nameEdited = trimmedName.length > 0 && trimmedName !== sourceName
      const nextName = nameEdited ? trimmedName : `${sourceName} · 自定义`
      const payload = buildSanitizedDraft({
        id: `custom-${Date.now()}`,
        name: nextName,
        builtin: false
      })
      const saved = await props.onSaveTheme(
        payload,
        `已基于内置预设保存为自定义主题「${nextName}」并切换`
      )
      setSaving(false)
      if (saved) {
        sourceThemeNameRef.current = saved.name
        setDraft(cloneTheme(saved))
        setDirty(false)
        props.onSelectTheme(saved.id)
      }
      return
    }
    const saved = await props.onSaveTheme(buildSanitizedDraft())
    setSaving(false)
    if (saved) {
      sourceThemeNameRef.current = saved.name
      setDraft(cloneTheme(saved))
      setDirty(false)
      props.onSelectTheme(saved.id)
    }
  }

  const handleSaveAsNew = async (): Promise<void> => {
    setSaving(true)
    const newId = `custom-${Date.now()}`
    const baseName = draft.builtin ? `${draft.name} · 自定义` : `${draft.name} 副本`
    const payload = buildSanitizedDraft({
      id: newId,
      name: baseName,
      builtin: false
    })
    const saved = await props.onSaveTheme(payload)
    setSaving(false)
    if (saved) {
      sourceThemeNameRef.current = saved.name
      setDraft(cloneTheme(saved))
      setDirty(false)
      props.onSelectTheme(saved.id)
    }
  }

  const handleDeleteCurrent = async (): Promise<void> => {
    if (draft.builtin) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    const targetId = draft.id
    setConfirmDelete(false)
    await props.onDeleteTheme(targetId)
    const fallback = themes.find((t) => t.id !== targetId) ?? themes[0]
    if (fallback) {
      setDraft(cloneTheme(fallback))
      setQuotesText(fallback.sticker.quotes.join('\n'))
      setDirty(false)
    }
  }

  const handlePickAsset = async (kind: ThemeAssetKind): Promise<void> => {
    const url = await props.onPickAsset(kind)
    if (!url) return
    if (kind === 'wallpaper') {
      patchDraft({ wallpaperUrl: url })
    } else if (kind === 'header-sticker') {
      patchSticker({ enabled: true, headerStickerUrl: url })
    } else if (kind === 'ball-avatar') {
      patchSticker({ enabled: true, ballAvatarUrl: url })
    } else if (kind === 'empty-state') {
      patchSticker({ enabled: true, emptyStateUrl: url })
    }
  }

  const handleImportJson = async (): Promise<void> => {
    const imported = await props.onImportTheme()
    if (imported) {
      sourceThemeNameRef.current = imported.name
      setDraft(cloneTheme(imported))
      setQuotesText(imported.sticker.quotes.join('\n'))
      setDirty(false)
    }
  }

  const tintPercent = Math.round(draft.tintOpacity * 100)
  const windowOpacityPercent = Math.round((draft.windowOpacity ?? 1) * 100)
  const wallpaperPercent = Math.round(draft.wallpaperOpacity * 100)
  const wpTransform = normalizeWallpaperTransform(draft.wallpaperTransform)
  const wpScalePercent = Math.round(wpTransform.scale * 100)
  const wpOffsetX = Math.round(wpTransform.offsetX)
  const wpOffsetY = Math.round(wpTransform.offsetY)
  const wpEdgePercent = Math.round(wpTransform.edgeStrength * 100)
  const activeEdgeOption =
    WALLPAPER_EDGE_OPTIONS.find((opt) => opt.value === wpTransform.edgeMode) ??
    WALLPAPER_EDGE_OPTIONS[0]
  const draftWallpaperStyles = draft.wallpaperUrl
    ? computeWallpaperRenderStyles({
        url: draft.wallpaperUrl,
        opacity: draft.wallpaperOpacity,
        blurPx: draft.wallpaperBlurPx,
        transform: wpTransform
      })
    : null

  const aspectTarget =
    previewAspect === 'narrow'
      ? { w: 420, h: 632 }
      : previewAspect === 'wide'
        ? { w: 860, h: 640 }
        : winSize
  const wellAvailW = Math.max(160, wellWidth - 20)
  const wellAvailH = wellWidth < 420 ? 184 : 216
  const frameScale = Math.min(wellAvailW / aspectTarget.w, wellAvailH / aspectTarget.h)
  const previewFrameW = Math.max(96, Math.round(aspectTarget.w * frameScale))
  const previewFrameH = Math.max(96, Math.round(aspectTarget.h * frameScale))

  const handlePreviewPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (!draft.wallpaperUrl || e.button !== 0) return
    e.preventDefault()
    const rect = e.currentTarget.getBoundingClientRect()
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startOffsetX: wpTransform.offsetX,
      startOffsetY: wpTransform.offsetY,
      frameWidth: Math.max(1, rect.width),
      frameHeight: Math.max(1, rect.height)
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    setDraggingPreview(true)
  }

  const handlePreviewPointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragStateRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    const dxPct = ((e.clientX - drag.startX) / drag.frameWidth) * 100
    const dyPct = ((e.clientY - drag.startY) / drag.frameHeight) * 100
    patchWallpaperTransform({
      offsetX: Math.round(drag.startOffsetX + dxPct),
      offsetY: Math.round(drag.startOffsetY + dyPct)
    })
  }

  const handlePreviewPointerEnd = (e: React.PointerEvent<HTMLDivElement>): void => {
    const drag = dragStateRef.current
    if (!drag || drag.pointerId !== e.pointerId) return
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
    dragStateRef.current = null
    setDraggingPreview(false)
  }

  const unfocusedBlurMode: UnfocusedBlurMode = props.unfocusedBlurMode ?? 'native'
  const unfocusedOpacityPercent = Math.round(
    Math.min(1, Math.max(0.45, props.unfocusedOpacity ?? 1)) * 100
  )

  return (
    <div
      className={`fp-modal-backdrop ${peekMain ? 'is-peeking' : ''}`}
      onClick={peekMain ? () => setPeekMain(false) : props.onClose}
    >
      <div
        className={`fp-modal-shell ${peekMain ? 'is-peeking' : ''}`}
        role="dialog"
        aria-label={peekMain ? '正在透视主窗效果' : '主题工坊'}
        onClick={(e) => e.stopPropagation()}
      >
        {peekMain ? (
          <div className="fp-peek-bar">
            <div className="fp-peek-status">
              <Eye size={14} className="fp-peek-icon" />
              <span className="fp-peek-text">正在透视主窗效果（可随时返回继续调节）</span>
            </div>
            <div className="fp-peek-actions">
              <button
                type="button"
                className="fp-btn is-sm is-primary"
                onClick={() => setPeekMain(false)}
                title="返回继续编辑 (Space / Esc)"
              >
                <EyeOff size={12} />
                <span>返回主题工坊</span>
              </button>
              <button
                type="button"
                className="fp-icon-btn"
                onClick={props.onClose}
                title="关闭主题工坊"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="fp-modal-header">
              <div className="fp-modal-title-group">
                <Palette size={16} style={{ color: 'var(--fp-accent)' }} />
                <span>主题工坊</span>
                <span className="fp-count-pill">实时预览</span>
              </div>
              <div className="fp-modal-header-actions">
                <button
                  type="button"
                  className="fp-btn is-sm fp-peek-toggle"
                  onClick={() => setPeekMain(true)}
                  title="暂时收起面板，直接观察主窗口实时效果"
                >
                  <Eye size={13} />
                  <span>透视主窗</span>
                </button>
                <button
                  type="button"
                  className="fp-icon-btn"
                  onClick={props.onClose}
                  title="关闭 (Esc)"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

        <div className="fp-modal-body fp-scroll">
          {/* 1. Preset Gallery */}
          <div className="fp-section">
            <div className="fp-section-head">
              <div className="fp-section-title">
                <Layers size={14} />
                <span>预设与自定义主题</span>
              </div>
              <span className="fp-section-desc">共 {themes.length} 套</span>
            </div>

            <div className="fp-theme-grid">
              {themes.map((theme) => {
                const selected = theme.id === draft.id
                const cardWallpaper = theme.wallpaperUrl
                  ? computeWallpaperRenderStyles({
                      url: theme.wallpaperUrl,
                      opacity: theme.wallpaperOpacity,
                      blurPx: theme.wallpaperBlurPx,
                      transform: theme.wallpaperTransform
                    })
                  : null
                return (
                  <button
                    key={theme.id}
                    type="button"
                    className={`fp-theme-card ${selected ? 'is-selected' : ''}`}
                    onClick={() => handleSelectGalleryTheme(theme)}
                  >
                    <div
                      className="fp-theme-preview"
                      style={{ background: theme.surfaceColor }}
                    >
                      {cardWallpaper && (
                        <>
                          {cardWallpaper.backdropStyle && (
                            <img
                              src={cardWallpaper.url}
                              alt=""
                              draggable={false}
                              style={cardWallpaper.backdropStyle}
                            />
                          )}
                          <div style={cardWallpaper.stageStyle}>
                            <img
                              src={cardWallpaper.url}
                              alt=""
                              draggable={false}
                              style={cardWallpaper.imageStyle}
                            />
                          </div>
                        </>
                      )}
                      <div
                        className="fp-theme-preview-tint"
                        style={{
                          backgroundColor: theme.tintColor,
                          opacity: theme.tintOpacity
                        }}
                      />
                      <div className="fp-theme-preview-ui">
                        <div className="fp-theme-preview-bar">
                          <span
                            className="fp-theme-preview-dot"
                            style={{ backgroundColor: theme.accentColor }}
                          />
                          <span
                            className="fp-theme-preview-line"
                            style={{ width: '48%', backgroundColor: theme.textColor }}
                          />
                        </div>
                        <div
                          className="fp-theme-preview-line"
                          style={{ width: '76%', backgroundColor: theme.textColor }}
                        />
                        <div
                          className="fp-theme-preview-line"
                          style={{ width: '56%', backgroundColor: theme.accentColor, opacity: 0.7 }}
                        />
                      </div>
                      {theme.sticker.enabled && theme.sticker.headerStickerUrl && (
                        <img
                          src={theme.sticker.headerStickerUrl}
                          alt=""
                          className="fp-theme-preview-sticker"
                          draggable={false}
                        />
                      )}
                    </div>
                    <div className="fp-theme-card-name">{theme.name}</div>
                    <div className="fp-theme-card-meta">
                      <span>{theme.colorScheme === 'dark' ? '深色' : '浅色'}</span>
                      <span>{theme.builtin ? '内置' : '自定义'}</span>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 2. Glass & Color Mixer */}
          <div className="fp-section">
            <div className="fp-section-head">
              <div className="fp-section-title">
                <Palette size={14} />
                <span>光学毛玻璃与色彩混合</span>
              </div>
              {draft.builtin && (
                <span className="fp-section-desc">修改后点「保存修改」会自动另存为自定义主题并切换，原内置预设保持不变</span>
              )}
            </div>

            <div className="fp-field">
              <div className="fp-field-label">
                <span>主题名称</span>
              </div>
              <input
                type="text"
                className="fp-input"
                value={draft.name}
                onChange={(e) => patchDraft({ name: e.target.value })}
                placeholder="输入主题名称"
              />
            </div>

            <div className="fp-field-grid">
              <div className="fp-field">
                <div className="fp-field-label">
                  <span>窗口毛玻璃材质</span>
                </div>
                <div className="fp-segmented" style={{ width: '100%', height: 30 }}>
                  {GLASS_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`fp-seg-btn ${draft.glassMaterial === opt.value ? 'is-active' : ''}`}
                      style={{ flex: 1, height: 24 }}
                      title={opt.desc}
                      onClick={() => patchDraft({ glassMaterial: opt.value })}
                    >
                      {opt.label.split(' ')[0]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="fp-field">
                <div className="fp-field-label">
                  <span>明暗外观模式</span>
                </div>
                <div className="fp-segmented" style={{ width: '100%', height: 30 }}>
                  {COLOR_SCHEMES.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      className={`fp-seg-btn ${draft.colorScheme === opt.value ? 'is-active' : ''}`}
                      style={{ flex: 1, height: 24 }}
                      onClick={() => patchDraft({ colorScheme: opt.value })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="fp-field-grid-4">
              <ColorField
                label="强调色"
                value={draft.accentColor}
                onChange={(hex) => patchDraft({ accentColor: hex })}
              />
              <ColorField
                label="面板色"
                value={draft.surfaceColor}
                onChange={(hex) => patchDraft({ surfaceColor: hex })}
              />
              <ColorField
                label="文字色"
                value={draft.textColor}
                onChange={(hex) => patchDraft({ textColor: hex })}
              />
              <ColorField
                label="护眼遮罩色"
                value={draft.tintColor}
                onChange={(hex) => patchDraft({ tintColor: hex })}
              />
            </div>

            <div className="fp-field-grid">
              <div className="fp-field">
                <div className="fp-field-label">
                  <span>毛玻璃遮罩浓度</span>
                  <span className="fp-field-value">{tintPercent}%</span>
                </div>
                <input
                  type="range"
                  className="fp-range"
                  min={15}
                  max={95}
                  step={1}
                  value={tintPercent}
                  onChange={(e) => patchDraft({ tintOpacity: Number(e.target.value) / 100 })}
                />
              </div>

              <div className="fp-field">
                <div className="fp-field-label">
                  <span>窗口整体透明度</span>
                  <span className="fp-field-value">{windowOpacityPercent}%</span>
                </div>
                <input
                  type="range"
                  className="fp-range"
                  min={45}
                  max={100}
                  step={1}
                  value={windowOpacityPercent}
                  onChange={(e) => patchDraft({ windowOpacity: Number(e.target.value) / 100 })}
                />
              </div>
            </div>

            <div className="fp-subsection">
              <div className="fp-subsection-head">
                <span className="fp-subsection-title">失焦挂看表现</span>
                <span className="fp-count-pill">全局设置 · 即时生效</span>
              </div>

              <div className="fp-field-grid fp-unfocused-grid">
                <div className="fp-field">
                  <div className="fp-field-label">
                    <span>失焦保持毛玻璃</span>
                  </div>
                  <div className="fp-segmented fp-seg-block" role="radiogroup" aria-label="失焦保持毛玻璃模式">
                    {UNFOCUSED_BLUR_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={unfocusedBlurMode === opt.value}
                        className={`fp-seg-btn ${unfocusedBlurMode === opt.value ? 'is-active' : ''}`}
                        title={opt.desc}
                        onClick={() => void props.onUpdateSettings({ unfocusedBlurMode: opt.value })}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="fp-field-hint">
                    Win11 原生材质失焦会退回纯色；选「失焦常驻」可在聚焦、失焦与拖动全程保持实时毛玻璃（切换时短暂重建窗口）。
                  </div>
                </div>

                <div className="fp-field">
                  <div className="fp-field-label">
                    <span>失焦自动半透</span>
                    <span className="fp-field-value">
                      {unfocusedOpacityPercent >= 100
                        ? '关闭 / 与聚焦一致'
                        : `${unfocusedOpacityPercent}%`}
                    </span>
                  </div>
                  <div className="fp-range-wrap">
                    <input
                      type="range"
                      className="fp-range"
                      min={45}
                      max={100}
                      step={1}
                      value={unfocusedOpacityPercent}
                      title="主窗口失焦挂看时自动降低整体不透明度，聚焦立即恢复，零掉帧风险，可单独使用或与常驻模糊叠加"
                      onChange={(e) =>
                        void props.onUpdateSettings({
                          unfocusedOpacity: Number(e.target.value) / 100
                        })
                      }
                    />
                  </div>
                  <div className="fp-field-hint">
                    主窗口失焦挂看时自动降低整体不透明度，聚焦立即恢复，零掉帧风险，可单独使用或与常驻模糊叠加。
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Wallpaper Workshop */}
          <div className="fp-section">
            <div className="fp-section-head">
              <div className="fp-section-title">
                <ImageIcon size={14} />
                <span>自定义背景壁纸</span>
              </div>
              <div className="fp-modal-footer-group">
                <button
                  type="button"
                  className="fp-btn is-sm"
                  onClick={() => void handlePickAsset('wallpaper')}
                >
                  <Upload size={12} />
                  <span>上传壁纸</span>
                </button>
                {draft.wallpaperUrl && (
                  <button
                    type="button"
                    className="fp-btn is-sm is-danger"
                    onClick={() => patchDraft({ wallpaperUrl: '' })}
                  >
                    <span>清除</span>
                  </button>
                )}
              </div>
            </div>

            {draftWallpaperStyles ? (
              <div className="fp-wp-stage-wrap">
                <div className="fp-wp-stage-toolbar">
                  <div className="fp-segmented fp-wp-aspect-seg" role="radiogroup" aria-label="预览比例">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={previewAspect === 'current'}
                      className={`fp-seg-btn ${previewAspect === 'current' ? 'is-active' : ''}`}
                      title={`当前真实窗口比例 (${winSize.w}×${winSize.h})`}
                      onClick={() => setPreviewAspect('current')}
                    >
                      当前窗口
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={previewAspect === 'narrow'}
                      className={`fp-seg-btn ${previewAspect === 'narrow' ? 'is-active' : ''}`}
                      title="窄侧边栏 (420×632)"
                      onClick={() => setPreviewAspect('narrow')}
                    >
                      窄侧边栏 (420×632)
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={previewAspect === 'wide'}
                      className={`fp-seg-btn ${previewAspect === 'wide' ? 'is-active' : ''}`}
                      title="标准宽屏 (860×640)"
                      onClick={() => setPreviewAspect('wide')}
                    >
                      标准宽屏 (860×640)
                    </button>
                  </div>
                  <button
                    type="button"
                    className="fp-btn is-sm"
                    onClick={() => patchWallpaperTransform(DEFAULT_WALLPAPER_TRANSFORM)}
                    title="重置适配、锚点、缩放、偏移与边缘处理"
                  >
                    <RotateCcw size={12} />
                    <span>重置排版</span>
                  </button>
                </div>

                <div ref={previewWellRef} className="fp-wp-preview-well">
                  <div
                    className={`fp-wp-preview-frame ${draggingPreview ? 'is-dragging' : ''}`}
                    style={{
                      width: previewFrameW,
                      height: previewFrameH,
                      background: draft.surfaceColor
                    }}
                    onPointerDown={handlePreviewPointerDown}
                    onPointerMove={handlePreviewPointerMove}
                    onPointerUp={handlePreviewPointerEnd}
                    onPointerCancel={handlePreviewPointerEnd}
                    title="按住拖动可直接微调壁纸偏移 X / Y"
                  >
                    {draftWallpaperStyles.backdropStyle && (
                      <img
                        src={draftWallpaperStyles.url}
                        alt=""
                        draggable={false}
                        style={draftWallpaperStyles.backdropStyle}
                      />
                    )}
                    <div style={draftWallpaperStyles.stageStyle}>
                      <img
                        src={draftWallpaperStyles.url}
                        alt=""
                        draggable={false}
                        style={draftWallpaperStyles.imageStyle}
                      />
                    </div>
                    <div
                      className="fp-wp-preview-veil"
                      style={{
                        backgroundColor: draft.tintColor,
                        opacity: draft.tintOpacity
                      }}
                    />

                    {/* Realistic miniature translucent chrome + left-aligned mock Markdown lines */}
                    <div className="fp-wp-mock-ui" aria-hidden="true">
                      <div
                        className="fp-wp-mock-topbar"
                        style={{
                          background:
                            draft.colorScheme === 'dark'
                              ? 'rgba(15, 23, 42, 0.34)'
                              : 'rgba(255, 255, 255, 0.42)',
                          borderBottomColor:
                            draft.colorScheme === 'dark'
                              ? 'rgba(255, 255, 255, 0.12)'
                              : 'rgba(15, 23, 42, 0.1)'
                        }}
                      >
                        <span
                          className="fp-wp-mock-pill"
                          style={{ background: draft.accentColor }}
                        />
                        <span
                          className="fp-wp-mock-tab"
                          style={{ background: draft.textColor }}
                        />
                        <span
                          className="fp-wp-mock-tab is-dim"
                          style={{ background: draft.textColor }}
                        />
                      </div>
                      <div className="fp-wp-mock-content">
                        <div
                          className="fp-wp-mock-heading"
                          style={{ background: draft.textColor }}
                        />
                        <div
                          className="fp-wp-mock-line"
                          style={{ width: '74%', background: draft.textColor }}
                        />
                        <div
                          className="fp-wp-mock-line"
                          style={{ width: '62%', background: draft.textColor }}
                        />
                        <div
                          className="fp-wp-mock-quote"
                          style={{ borderLeftColor: draft.accentColor }}
                        >
                          <div
                            className="fp-wp-mock-line"
                            style={{ width: '82%', background: draft.textColor }}
                          />
                        </div>
                        <div
                          className="fp-wp-mock-line is-soft"
                          style={{ width: '50%', background: draft.textColor }}
                        />
                      </div>
                    </div>

                    <div
                      className={`fp-wp-coord-badge ${draggingPreview || wpOffsetX !== 0 || wpOffsetY !== 0 ? 'is-visible' : ''}`}
                    >
                      X: {formatSignedPercent(wpOffsetX)}&nbsp;&nbsp;Y: {formatSignedPercent(wpOffsetY)}
                    </div>
                  </div>
                </div>
                <div className="fp-wp-preview-caption">
                  <span>按住画面拖动可直接微调水平/垂直偏移 · 当前锚点：{ANCHOR_COORDS[wpTransform.anchor].label}</span>
                  <span className="fp-field-value">
                    {aspectTarget.w}×{aspectTarget.h}
                  </span>
                </div>
              </div>
            ) : (
              <div className="fp-wp-empty-placeholder">
                <ImageIcon size={20} style={{ opacity: 0.55 }} />
                <div className="fp-wp-empty-title">当前主题尚未设置背景壁纸</div>
                <div className="fp-wp-empty-desc">
                  上传本地图片（PNG / JPG / WebP）后，可在此实时预览比例、拖拽构图并调节边缘渐隐。
                </div>
                <button
                  type="button"
                  className="fp-btn is-sm is-primary"
                  onClick={() => void handlePickAsset('wallpaper')}
                >
                  <Upload size={12} />
                  <span>上传壁纸</span>
                </button>
              </div>
            )}

            <div className="fp-field">
              <div className="fp-field-label">
                <span>适配模式</span>
                <span className="fp-field-value">
                  {WALLPAPER_FIT_OPTIONS.find((opt) => opt.value === wpTransform.fit)?.label}
                </span>
              </div>
              <div className="fp-segmented fp-wp-seg-4" role="radiogroup" aria-label="壁纸适配模式">
                {WALLPAPER_FIT_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="radio"
                    aria-checked={wpTransform.fit === opt.value}
                    className={`fp-seg-btn ${wpTransform.fit === opt.value ? 'is-active' : ''}`}
                    title={opt.desc}
                    onClick={() => patchWallpaperTransform({ fit: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="fp-wp-controls-grid">
              <div className="fp-field fp-wp-anchor-field">
                <div className="fp-field-label">
                  <span>锚点对齐</span>
                  <span className="fp-field-value">{ANCHOR_COORDS[wpTransform.anchor].label}</span>
                </div>
                <div className="fp-anchor-matrix" role="radiogroup" aria-label="壁纸锚点对齐九宫格">
                  {WALLPAPER_ANCHOR_GRID.map((anchor) => {
                    const active = wpTransform.anchor === anchor
                    const label = ANCHOR_COORDS[anchor].label
                    return (
                      <button
                        key={anchor}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        aria-label={label}
                        title={label}
                        className={`fp-anchor-cell ${active ? 'is-active' : ''}`}
                        onClick={() => patchWallpaperTransform({ anchor })}
                      >
                        <span className="fp-anchor-dot" />
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="fp-wp-sliders-col">
                <div className="fp-field">
                  <div className="fp-field-label">
                    <span>壁纸缩放</span>
                    <span className="fp-field-value">{wpScalePercent}%</span>
                  </div>
                  <input
                    type="range"
                    className="fp-range"
                    min={50}
                    max={200}
                    step={1}
                    value={wpScalePercent}
                    onChange={(e) =>
                      patchWallpaperTransform({ scale: Number(e.target.value) / 100 })
                    }
                  />
                </div>

                <div className="fp-field-grid">
                  <div className="fp-field">
                    <div className="fp-field-label">
                      <span>水平偏移 X</span>
                      <span className="fp-field-value">{formatSignedPercent(wpOffsetX)}</span>
                    </div>
                    <input
                      type="range"
                      className="fp-range"
                      min={-50}
                      max={50}
                      step={1}
                      value={wpOffsetX}
                      onChange={(e) =>
                        patchWallpaperTransform({ offsetX: Number(e.target.value) })
                      }
                    />
                  </div>

                  <div className="fp-field">
                    <div className="fp-field-label">
                      <span>垂直偏移 Y</span>
                      <span className="fp-field-value">{formatSignedPercent(wpOffsetY)}</span>
                    </div>
                    <input
                      type="range"
                      className="fp-range"
                      min={-50}
                      max={50}
                      step={1}
                      value={wpOffsetY}
                      onChange={(e) =>
                        patchWallpaperTransform({ offsetY: Number(e.target.value) })
                      }
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="fp-field-grid">
              <div className="fp-field">
                <div className="fp-field-label">
                  <span>壁纸透明度</span>
                  <span className="fp-field-value">{wallpaperPercent}%</span>
                </div>
                <input
                  type="range"
                  className="fp-range"
                  min={0}
                  max={100}
                  step={1}
                  value={wallpaperPercent}
                  onChange={(e) => patchDraft({ wallpaperOpacity: Number(e.target.value) / 100 })}
                />
              </div>

              <div className="fp-field">
                <div className="fp-field-label">
                  <span>光学模糊半径</span>
                  <span className="fp-field-value">{draft.wallpaperBlurPx}px</span>
                </div>
                <input
                  type="range"
                  className="fp-range"
                  min={0}
                  max={32}
                  step={1}
                  value={draft.wallpaperBlurPx}
                  onChange={(e) => patchDraft({ wallpaperBlurPx: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className="fp-subsection">
              <div className="fp-field">
                <div className="fp-field-label">
                  <span>边缘处理</span>
                  <span className="fp-field-value">{activeEdgeOption.label}</span>
                </div>
                <div className="fp-segmented fp-wp-seg-4" role="radiogroup" aria-label="壁纸边缘处理">
                  {WALLPAPER_EDGE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={wpTransform.edgeMode === opt.value}
                      className={`fp-seg-btn ${wpTransform.edgeMode === opt.value ? 'is-active' : ''}`}
                      title={opt.desc}
                      onClick={() => patchWallpaperTransform({ edgeMode: opt.value })}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="fp-field-hint">{activeEdgeOption.desc}</div>
              </div>

              <div className={`fp-field ${wpTransform.edgeMode === 'none' ? 'is-disabled' : ''}`}>
                <div className="fp-field-label">
                  <span>边缘强度</span>
                  <span className="fp-field-value">
                    {wpTransform.edgeMode === 'none' ? '已关闭' : `${wpEdgePercent}%`}
                  </span>
                </div>
                <input
                  type="range"
                  className="fp-range"
                  min={0}
                  max={100}
                  step={1}
                  disabled={wpTransform.edgeMode === 'none'}
                  value={wpEdgePercent}
                  onChange={(e) =>
                    patchWallpaperTransform({ edgeStrength: Number(e.target.value) / 100 })
                  }
                />
              </div>
            </div>
          </div>

          {/* 4. Sticker Workshop */}
          <div className="fp-section">
            <div className="fp-section-head">
              <div className="fp-section-title">
                <Sparkles size={14} />
                <span>贴图与角色工坊</span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="fp-section-desc">{draft.sticker.enabled ? '已启用' : '已关闭'}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={draft.sticker.enabled}
                  className={`fp-switch ${draft.sticker.enabled ? 'is-on' : ''}`}
                  onClick={() => patchSticker({ enabled: !draft.sticker.enabled })}
                >
                  <span className="fp-switch-thumb" />
                </button>
              </div>
            </div>

            <div className="fp-asset-grid">
              <div className="fp-asset-card">
                <div className="fp-asset-label">顶栏露头贴图</div>
                <div className="fp-asset-preview">
                  {draft.sticker.headerStickerUrl ? (
                    <img src={draft.sticker.headerStickerUrl} alt="" />
                  ) : (
                    <span>未设置</span>
                  )}
                </div>
                <div className="fp-asset-actions">
                  <button
                    type="button"
                    className="fp-btn is-sm"
                    style={{ flex: 1 }}
                    onClick={() => void handlePickAsset('header-sticker')}
                  >
                    上传
                  </button>
                  {draft.sticker.headerStickerUrl && (
                    <button
                      type="button"
                      className="fp-btn is-sm is-danger"
                      onClick={() => patchSticker({ headerStickerUrl: '' })}
                    >
                      清除
                    </button>
                  )}
                </div>
              </div>

              <div className="fp-asset-card">
                <div className="fp-asset-label">悬浮球头像</div>
                <div className="fp-asset-preview">
                  {draft.sticker.ballAvatarUrl ? (
                    <img src={draft.sticker.ballAvatarUrl} alt="" />
                  ) : (
                    <span>未设置</span>
                  )}
                </div>
                <div className="fp-asset-actions">
                  <button
                    type="button"
                    className="fp-btn is-sm"
                    style={{ flex: 1 }}
                    onClick={() => void handlePickAsset('ball-avatar')}
                  >
                    上传
                  </button>
                  {draft.sticker.ballAvatarUrl && (
                    <button
                      type="button"
                      className="fp-btn is-sm is-danger"
                      onClick={() => patchSticker({ ballAvatarUrl: '' })}
                    >
                      清除
                    </button>
                  )}
                </div>
              </div>

              <div className="fp-asset-card">
                <div className="fp-asset-label">空抽屉插画</div>
                <div className="fp-asset-preview">
                  {draft.sticker.emptyStateUrl ? (
                    <img src={draft.sticker.emptyStateUrl} alt="" />
                  ) : (
                    <span>未设置</span>
                  )}
                </div>
                <div className="fp-asset-actions">
                  <button
                    type="button"
                    className="fp-btn is-sm"
                    style={{ flex: 1 }}
                    onClick={() => void handlePickAsset('empty-state')}
                  >
                    上传
                  </button>
                  {draft.sticker.emptyStateUrl && (
                    <button
                      type="button"
                      className="fp-btn is-sm is-danger"
                      onClick={() => patchSticker({ emptyStateUrl: '' })}
                    >
                      清除
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="fp-field-grid">
              <div className="fp-field">
                <div className="fp-field-label">
                  <span>贴图缩放</span>
                  <span className="fp-field-value">{draft.sticker.headerScale.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  className="fp-range"
                  min={0.5}
                  max={2}
                  step={0.05}
                  value={draft.sticker.headerScale}
                  onChange={(e) => patchSticker({ headerScale: Number(e.target.value) })}
                />
              </div>

              <div className="fp-field">
                <div className="fp-field-label">
                  <span>水平偏移 X</span>
                  <span className="fp-field-value">{draft.sticker.headerOffsetX}px</span>
                </div>
                <input
                  type="range"
                  className="fp-range"
                  min={-360}
                  max={360}
                  step={2}
                  value={draft.sticker.headerOffsetX}
                  onChange={(e) => patchSticker({ headerOffsetX: Number(e.target.value) })}
                />
              </div>
            </div>

            <div className="fp-field-grid">
              <div className="fp-field">
                <div className="fp-field-label">
                  <span>垂直露头 Y</span>
                  <span className="fp-field-value">{draft.sticker.headerOffsetY}px</span>
                </div>
                <input
                  type="range"
                  className="fp-range"
                  min={-80}
                  max={80}
                  step={2}
                  value={draft.sticker.headerOffsetY}
                  onChange={(e) => patchSticker({ headerOffsetY: Number(e.target.value) })}
                />
              </div>

              <div className="fp-field" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="fp-btn is-sm"
                  onClick={() => patchSticker({ headerScale: 1, headerOffsetX: 0, headerOffsetY: 0 })}
                >
                  <RotateCcw size={12} />
                  <span>重置贴图位置与缩放</span>
                </button>
              </div>
            </div>

            <div className="fp-field">
              <div className="fp-field-label">
                <span>角色气泡台词（每行一条）</span>
              </div>
              <textarea
                className="fp-textarea fp-scroll"
                value={quotesText}
                onChange={(e) => {
                  setQuotesText(e.target.value)
                  setDirty(true)
                }}
                placeholder="输入点击角标时轮播显示的小贴士或角色台词…"
              />
            </div>
          </div>
        </div>

        <div className="fp-modal-footer">
          <div className="fp-modal-footer-group">
            <button
              type="button"
              className="fp-btn is-sm"
              onClick={() => void handleImportJson()}
            >
              <Upload size={12} />
              <span>导入 JSON</span>
            </button>
            <button
              type="button"
              className="fp-btn is-sm"
              onClick={() => void props.onExportTheme(draft.id)}
            >
              <Download size={12} />
              <span>导出 JSON</span>
            </button>
            {!draft.builtin && (
              <button
                type="button"
                className="fp-btn is-sm is-danger"
                onClick={() => void handleDeleteCurrent()}
              >
                <Trash2 size={12} />
                <span>{confirmDelete ? '再次点击确认删除' : '删除主题'}</span>
              </button>
            )}
          </div>

          <div className="fp-modal-footer-group">
            <button
              type="button"
              className="fp-btn is-sm"
              disabled={saving}
              onClick={() => void handleSaveAsNew()}
            >
              <CopyPlus size={12} />
              <span>另存为新主题</span>
            </button>
            <button
              type="button"
              className="fp-btn is-sm is-primary"
              disabled={saving || !dirty}
              title={
                draft.builtin
                  ? '自动克隆为新自定义主题并切换（原内置预设保持不变）'
                  : '保存对当前自定义主题的修改'
              }
              onClick={() => void handleSaveUpdate()}
            >
              <Save size={12} />
              <span>保存修改</span>
            </button>
          </div>
        </div>
          </>
        )}
      </div>
    </div>
  )
}

export default ThemeStudioModal
