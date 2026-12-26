import { lazy, Suspense, useEffect, useState } from 'react'
import {
  Archive,
  Blocks,
  Camera,
  Eye,
  EyeOff,
  FolderOpen,
  HardDriveDownload,
  HardDriveUpload,
  History,
  Keyboard,
  Loader2,
  Palette,
  RotateCcw,
  Settings,
  Trash2,
  Type,
  X
} from 'lucide-react'
import type {
  AppSettings,
  EditorExtensionCategory,
  NoteItem,
  NoteSnapshot,
  ThemeAssetKind,
  ThemeProfile,
  TrashedNoteItem
} from '@shared/types'
import { BUILTIN_EDITOR_EXTENSIONS } from '../editor/extensions/registry'
import type { SettingsModalTab } from '../store'

const ThemeStudioPanel = lazy(() =>
  import('./ThemeStudioModal').then((m) => ({ default: m.ThemeStudioPanel }))
)

export interface TrashSettingsModalProps {
  tab: SettingsModalTab
  notes: NoteItem[]
  activeNoteId: string | null
  trash: TrashedNoteItem[]
  mediaCount: number
  themes: ThemeProfile[]
  snapshotsByNoteId: Record<string, NoteSnapshot[]>
  settings: AppSettings
  systemFonts: string[]
  systemFontsLoaded: boolean
  onLoadSystemFonts: () => Promise<string[]>
  onChangeTab: (tab: SettingsModalTab) => void
  onClose: () => void
  onRestoreTrash: (id: string) => Promise<void>
  onDeleteTrash: (id: string) => Promise<void>
  onEmptyTrash: () => Promise<void>
  onLoadSnapshots: (noteId: string) => Promise<NoteSnapshot[]>
  onCreateSnapshot: (noteId: string) => Promise<NoteSnapshot | null>
  onRestoreSnapshot: (noteId: string, snapshotId: string) => Promise<void>
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>
  onSelectTheme: (themeId: string) => void
  onPreviewThemeDraft: (draft: ThemeProfile | null) => void
  onSaveTheme: (theme: ThemeProfile, toastMessage?: string) => Promise<ThemeProfile | null>
  onDeleteTheme: (themeId: string) => Promise<void>
  onPickThemeAsset: (kind: ThemeAssetKind) => Promise<string | null>
  onExportTheme: (themeId: string) => Promise<void>
  onImportTheme: () => Promise<ThemeProfile | null>
  onOpenDataDir: () => Promise<void>
  onExportBackup: () => Promise<void>
  onImportBackup: () => Promise<void>
}

interface FontPresetOption {
  label: string
  value: string
}

const SANS_FONT_PRESETS: FontPresetOption[] = [
  { label: '系统默认', value: '' },
  { label: '微软雅黑 UI', value: 'Microsoft YaHei UI' },
  { label: '思源黑体', value: 'Noto Sans SC' },
  { label: '霞鹜文楷', value: 'LXGW WenKai' },
  { label: 'Segoe UI', value: 'Segoe UI' },
  { label: 'Georgia', value: 'Georgia' }
]

const MONO_FONT_PRESETS: FontPresetOption[] = [
  { label: '系统默认', value: '' },
  { label: 'Cascadia Mono', value: 'Cascadia Mono' },
  { label: 'JetBrains Mono', value: 'JetBrains Mono' },
  { label: 'Fira Code', value: 'Fira Code' },
  { label: 'Consolas', value: 'Consolas' },
  { label: 'Sarasa Mono SC', value: 'Sarasa Mono SC' }
]

const EXTENSION_CATEGORY_LABELS: Record<EditorExtensionCategory, string> = {
  math: '数学与科学',
  format: '文本格式',
  ide: 'IDE 增强'
}

const DEFAULT_SANS_PREVIEW_FALLBACK =
  "'Segoe UI Variable Text', 'Segoe UI', 'PingFang SC', 'Microsoft YaHei UI', sans-serif"
const DEFAULT_MONO_PREVIEW_FALLBACK =
  "'Cascadia Mono', 'Cascadia Code', 'JetBrains Mono', 'Consolas', 'Microsoft YaHei UI', monospace"

function quoteIfNeeded(fontFamily: string): string {
  const trimmed = fontFamily.trim()
  if (!trimmed) return ''
  if (trimmed.includes(',') || trimmed.includes("'") || trimmed.includes('"')) return trimmed
  if (/[\s0-9]|[^\x20-\x7e]/.test(trimmed)) {
    return `'${trimmed.replace(/'/g, "\\'")}'`
  }
  return trimmed
}

function previewFontStack(customValue: string, fallback: string): string {
  const quoted = quoteIfNeeded(customValue)
  return quoted ? `${quoted}, ${fallback}` : fallback
}

function formatTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function buildChordFromEvent(e: KeyboardEvent): string | null {
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) {
    return null
  }
  const parts: string[] = []
  if (e.ctrlKey) parts.push('Ctrl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  if (e.metaKey) parts.push('Super')

  let key = e.key
  if (key === ' ') key = 'Space'
  else if (key.length === 1) key = key.toUpperCase()
  else if (key.startsWith('Arrow')) key = key.slice(5)

  parts.push(key)
  return parts.join('+')
}

function snippetOf(content: string): string {
  const clean = content.replace(/\s+/g, ' ').trim()
  if (!clean) return '（空内容）'
  return clean.length > 72 ? `${clean.slice(0, 72)}…` : clean
}

export function TrashSettingsModal(props: TrashSettingsModalProps): React.JSX.Element {
  const {
    tab,
    notes,
    activeNoteId,
    trash,
    mediaCount,
    themes,
    snapshotsByNoteId,
    settings,
    systemFonts,
    systemFontsLoaded
  } = props

  const [snapshotNoteId, setSnapshotNoteId] = useState<string>(activeNoteId ?? notes[0]?.id ?? '')
  const [recordingField, setRecordingField] = useState<'toggleHotkey' | 'relayHotkey' | null>(null)
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false)
  const [peekMain, setPeekMain] = useState(false)

  const isPeeking = peekMain && tab === 'appearance'
  const enabledExtensions = settings.enabledExtensions ?? ['mhchem']

  useEffect(() => {
    if (tab !== 'appearance' && peekMain) {
      setPeekMain(false)
    }
  }, [tab, peekMain])

  useEffect(() => {
    if (notes.length > 0 && !notes.some((n) => n.id === snapshotNoteId)) {
      setSnapshotNoteId(activeNoteId ?? notes[0].id)
    }
  }, [notes, activeNoteId, snapshotNoteId])

  useEffect(() => {
    if (snapshotNoteId && tab === 'trash') {
      void props.onLoadSnapshots(snapshotNoteId)
    }
  }, [snapshotNoteId, tab])

  useEffect(() => {
    if (tab === 'settings' && !systemFontsLoaded) {
      void props.onLoadSystemFonts()
    }
  }, [tab, systemFontsLoaded])

  const { onUpdateSettings, onClose } = props
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (recordingField) {
        e.preventDefault()
        e.stopPropagation()
        if (e.key === 'Escape') {
          setRecordingField(null)
          return
        }
        if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
          void onUpdateSettings({ [recordingField]: '' })
          setRecordingField(null)
          return
        }
        const chord = buildChordFromEvent(e)
        if (chord) {
          void onUpdateSettings({ [recordingField]: chord })
          setRecordingField(null)
        }
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        if (isPeeking) {
          setPeekMain(false)
        } else {
          onClose()
        }
        return
      }
      if (isPeeking && e.code === 'Space') {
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
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [recordingField, isPeeking, onUpdateSettings, onClose])

  const snapshots = snapshotNoteId ? (snapshotsByNoteId[snapshotNoteId] ?? []) : []

  const handleEmptyTrash = async (): Promise<void> => {
    if (!confirmEmptyTrash) {
      setConfirmEmptyTrash(true)
      return
    }
    setConfirmEmptyTrash(false)
    await props.onEmptyTrash()
  }

  const handleToggleExtension = (extId: string): void => {
    const set = new Set(enabledExtensions)
    if (set.has(extId)) {
      set.delete(extId)
    } else {
      set.add(extId)
    }
    void props.onUpdateSettings({ enabledExtensions: Array.from(set) })
  }

  const handleSelectSystemFont = (field: 'editorFontFamily' | 'monoFontFamily', val: string): void => {
    if (val === '__default__') {
      void props.onUpdateSettings({ [field]: '' })
      return
    }
    if (val) {
      void props.onUpdateSettings({ [field]: val })
    }
  }

  return (
    <div
      className={`fp-modal-backdrop ${isPeeking ? 'is-peeking' : ''}`}
      onClick={isPeeking ? () => setPeekMain(false) : props.onClose}
    >
      <div
        className={`fp-modal-shell ${isPeeking ? 'is-peeking' : ''}`}
        role="dialog"
        aria-label={isPeeking ? '正在透视主窗效果' : '设置与外观'}
        onClick={(e) => e.stopPropagation()}
      >
        {isPeeking ? (
          <div className="fp-peek-bar">
            <div className="fp-peek-status">
              <Eye size={14} className="fp-peek-icon" />
              <span className="fp-peek-text">正在透视主窗效果</span>
            </div>
            <div className="fp-peek-actions">
              <button
                type="button"
                className="fp-btn is-sm is-primary"
                onClick={() => setPeekMain(false)}
                title="返回继续编辑 (Space / Esc)"
              >
                <EyeOff size={12} />
                <span>返回编辑</span>
              </button>
              <button
                type="button"
                className="fp-icon-btn"
                onClick={props.onClose}
                title="关闭设置与外观"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="fp-modal-header">
              <div className="fp-modal-title-group">
                {tab === 'appearance' ? (
                  <Palette size={16} style={{ color: 'var(--fp-accent)', flexShrink: 0 }} />
                ) : (
                  <Settings size={16} style={{ color: 'var(--fp-accent)', flexShrink: 0 }} />
                )}
                <span>设置与外观</span>
              </div>
              <div className="fp-modal-header-actions">
                {tab === 'appearance' && (
                  <button
                    type="button"
                    className="fp-btn is-sm fp-peek-toggle"
                    onClick={() => setPeekMain(true)}
                    title="暂时收起面板，直接观察主窗口实时效果"
                  >
                    <Eye size={13} />
                    <span className="fp-peek-toggle-label-full">透视主窗</span>
                    <span className="fp-peek-toggle-label-short">透视</span>
                  </button>
                )}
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

            <div className="fp-modal-tabs" role="tablist" aria-label="设置分类">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'trash'}
                className={`fp-modal-tab ${tab === 'trash' ? 'is-active' : ''}`}
                onClick={() => props.onChangeTab('trash')}
              >
                <History size={13} />
                <span>回收站</span>
                {trash.length > 0 && <span className="fp-count-pill">{trash.length}</span>}
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={tab === 'settings'}
                className={`fp-modal-tab ${tab === 'settings' ? 'is-active' : ''}`}
                onClick={() => props.onChangeTab('settings')}
              >
                <Keyboard size={13} />
                <span>设置</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={tab === 'appearance'}
                className={`fp-modal-tab ${tab === 'appearance' ? 'is-active' : ''}`}
                onClick={() => props.onChangeTab('appearance')}
              >
                <Palette size={13} />
                <span>外观</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={tab === 'backup'}
                className={`fp-modal-tab ${tab === 'backup' ? 'is-active' : ''}`}
                onClick={() => props.onChangeTab('backup')}
              >
                <Archive size={13} />
                <span>备份</span>
              </button>
            </div>
          </>
        )}

        {/* Tab 1: Trash & Snapshots */}
        {tab === 'trash' && !isPeeking && (
          <div className="fp-modal-body fp-scroll">
            <div className="fp-section">
              <div className="fp-section-head">
                <div className="fp-section-title">
                  <Trash2 size={14} />
                  <span>回收站</span>
                  <span className="fp-count-pill">{trash.length}</span>
                </div>
                {trash.length > 0 && (
                  <button
                    type="button"
                    className="fp-btn is-sm is-danger"
                    onClick={() => void handleEmptyTrash()}
                  >
                    <Trash2 size={12} />
                    <span>{confirmEmptyTrash ? '再次点击确认清空' : '清空回收站'}</span>
                  </button>
                )}
              </div>

              {trash.length === 0 ? (
                <div className="fp-section-desc" style={{ padding: '6px 0' }}>
                  回收站为空，关闭标签后的便签会暂存在这里。
                </div>
              ) : (
                <div className="fp-list-stack">
                  {trash.map((item) => (
                    <div key={item.id} className="fp-list-row">
                      <div className="fp-list-row-main">
                        <div className="fp-list-row-title">{item.title || '未命名便签'}</div>
                        <div className="fp-list-row-sub">
                          删除于 {formatTime(item.deletedAt)} · {snippetOf(item.content)}
                        </div>
                      </div>
                      <div className="fp-list-row-actions">
                        <button
                          type="button"
                          className="fp-btn is-sm"
                          onClick={() => void props.onRestoreTrash(item.id)}
                        >
                          <RotateCcw size={12} />
                          <span>恢复</span>
                        </button>
                        <button
                          type="button"
                          className="fp-btn is-sm is-danger"
                          onClick={() => void props.onDeleteTrash(item.id)}
                          title="彻底删除"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="fp-section">
              <div className="fp-section-head">
                <div className="fp-section-title">
                  <History size={14} />
                  <span>便签历史快照</span>
                </div>
                <div className="fp-snapshot-controls">
                  <select
                    className="fp-input fp-snapshot-select"
                    value={snapshotNoteId}
                    onChange={(e) => setSnapshotNoteId(e.target.value)}
                  >
                    {notes.map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.title || '未命名便签'}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="fp-btn is-sm is-primary"
                    disabled={!snapshotNoteId}
                    onClick={() => void props.onCreateSnapshot(snapshotNoteId)}
                  >
                    <Camera size={12} />
                    <span>立即快照</span>
                  </button>
                </div>
              </div>

              {snapshots.length === 0 ? (
                <div className="fp-section-desc" style={{ padding: '6px 0' }}>
                  当前便签暂无历史快照。执行「清空正文」或手动点击「立即快照」会保存版本记录。
                </div>
              ) : (
                <div className="fp-list-stack">
                  {snapshots.map((snap) => (
                    <div key={snap.id} className="fp-list-row">
                      <div className="fp-list-row-main">
                        <div className="fp-list-row-title">
                          {snap.title || '未命名便签'} · {formatTime(snap.createdAt)}
                        </div>
                        <div className="fp-list-row-sub">{snippetOf(snap.content)}</div>
                      </div>
                      <div className="fp-list-row-actions">
                        <button
                          type="button"
                          className="fp-btn is-sm"
                          onClick={() => void props.onRestoreSnapshot(snapshotNoteId, snap.id)}
                        >
                          <RotateCcw size={12} />
                          <span>恢复版本</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Hotkeys, Behavior, Fonts & Extensions */}
        {tab === 'settings' && !isPeeking && (
          <div className="fp-modal-body fp-scroll">
            <div className="fp-section">
              <div className="fp-section-title">
                <Keyboard size={14} />
                <span>全局快捷键</span>
              </div>

              <div className="fp-setting-row">
                <div className="fp-setting-info">
                  <div className="fp-setting-label">呼出 / 收起主面板热键</div>
                  <div className="fp-setting-hint">
                    点击按钮后按下组合键（Esc 取消，Backspace 清空）
                  </div>
                </div>
                <button
                  type="button"
                  className={`fp-hotkey-btn ${recordingField === 'toggleHotkey' ? 'is-recording' : ''}`}
                  onClick={() =>
                    setRecordingField((cur) => (cur === 'toggleHotkey' ? null : 'toggleHotkey'))
                  }
                >
                  {recordingField === 'toggleHotkey'
                    ? '请按下组合键…'
                    : settings.toggleHotkey || '未设置'}
                </button>
              </div>

              <div className="fp-setting-row">
                <div className="fp-setting-info">
                  <div className="fp-setting-label">后台静默投递热键</div>
                  <div className="fp-setting-hint">
                    不打断当前窗口焦点，将剪贴板内容静默投递至浮窗
                  </div>
                </div>
                <button
                  type="button"
                  className={`fp-hotkey-btn ${recordingField === 'relayHotkey' ? 'is-recording' : ''}`}
                  onClick={() =>
                    setRecordingField((cur) => (cur === 'relayHotkey' ? null : 'relayHotkey'))
                  }
                >
                  {recordingField === 'relayHotkey'
                    ? '请按下组合键…'
                    : settings.relayHotkey || '未设置'}
                </button>
              </div>
            </div>

            <div className="fp-section">
              <div className="fp-section-title">
                <Settings size={14} />
                <span>编辑器与系统行为</span>
              </div>

              <div className="fp-setting-row">
                <div className="fp-setting-info">
                  <div className="fp-setting-label">编辑器字号</div>
                  <div className="fp-setting-hint">范围 12px – 22px</div>
                </div>
                <div className="fp-setting-range-group">
                  <input
                    type="range"
                    className="fp-range"
                    min={12}
                    max={22}
                    step={1}
                    value={settings.fontSize}
                    onChange={(e) =>
                      void props.onUpdateSettings({ fontSize: Number(e.target.value) })
                    }
                  />
                  <span className="fp-field-value fp-setting-opacity-val">
                    {settings.fontSize}px
                  </span>
                </div>
              </div>

              <div className="fp-setting-row">
                <div className="fp-setting-info">
                  <div className="fp-setting-label">自动换行</div>
                  <div className="fp-setting-hint">长行文本随窗口宽度自动折行显示</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.wordWrap}
                  className={`fp-switch ${settings.wordWrap ? 'is-on' : ''}`}
                  onClick={() => void props.onUpdateSettings({ wordWrap: !settings.wordWrap })}
                >
                  <span className="fp-switch-thumb" />
                </button>
              </div>

              <div className="fp-setting-row">
                <div className="fp-setting-info">
                  <div className="fp-setting-label">最大未锁定剪贴板图片数</div>
                  <div className="fp-setting-hint">
                    超出后自动淘汰最早且未锁定、未被正文引用的图片（10 – 200）
                  </div>
                </div>
                <div className="fp-setting-range-group">
                  <input
                    type="range"
                    className="fp-range"
                    min={10}
                    max={200}
                    step={5}
                    value={settings.maxUnlockedImages}
                    onChange={(e) =>
                      void props.onUpdateSettings({ maxUnlockedImages: Number(e.target.value) })
                    }
                  />
                  <span className="fp-field-value fp-setting-opacity-val">
                    {settings.maxUnlockedImages}
                  </span>
                </div>
              </div>

              <div className="fp-setting-row">
                <div className="fp-setting-info">
                  <div className="fp-setting-label">自动捕获剪贴板图片</div>
                  <div className="fp-setting-hint">后台监听系统剪贴板新增截图并存入底部图片抽屉</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoCaptureClipboardImages}
                  className={`fp-switch ${settings.autoCaptureClipboardImages ? 'is-on' : ''}`}
                  onClick={() =>
                    void props.onUpdateSettings({
                      autoCaptureClipboardImages: !settings.autoCaptureClipboardImages
                    })
                  }
                >
                  <span className="fp-switch-thumb" />
                </button>
              </div>

              <div className="fp-setting-row">
                <div className="fp-setting-info">
                  <div className="fp-setting-label">开机自启</div>
                  <div className="fp-setting-hint">登录 Windows 后自动在后台启动悬浮球</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.launchAtStartup}
                  className={`fp-switch ${settings.launchAtStartup ? 'is-on' : ''}`}
                  onClick={() =>
                    void props.onUpdateSettings({ launchAtStartup: !settings.launchAtStartup })
                  }
                >
                  <span className="fp-switch-thumb" />
                </button>
              </div>
            </div>

            <div className="fp-section">
              <div className="fp-section-head">
                <div className="fp-section-title">
                  <Type size={14} />
                  <span>字体与排版</span>
                </div>
                <span className="fp-section-desc">
                  自定义字体前置，自动保留中英文与符号回退栈
                </span>
              </div>

              {/* Body / Sans Font */}
              <div className="fp-font-group">
                <div className="fp-font-group-head">
                  <div className="fp-setting-info">
                    <div className="fp-setting-label">正文字体（纯文本与预览）</div>
                    <div className="fp-setting-hint">
                      用于纯文本编辑模式、Markdown 渲染正文与界面文字
                    </div>
                  </div>
                  <button
                    type="button"
                    className="fp-btn is-sm"
                    disabled={!settings.editorFontFamily}
                    onClick={() => void props.onUpdateSettings({ editorFontFamily: '' })}
                  >
                    <RotateCcw size={11} />
                    <span>恢复默认</span>
                  </button>
                </div>

                <div className="fp-font-chips">
                  {SANS_FONT_PRESETS.map((preset) => {
                    const active = (settings.editorFontFamily ?? '') === preset.value
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        className={`fp-font-chip ${active ? 'is-active' : ''}`}
                        onClick={() =>
                          void props.onUpdateSettings({ editorFontFamily: preset.value })
                        }
                      >
                        {preset.label}
                      </button>
                    )
                  })}
                </div>

                <div className="fp-font-controls">
                  <select
                    className="fp-input"
                    aria-label="选择本机正文字体"
                    value={
                      systemFonts.includes(settings.editorFontFamily ?? '')
                        ? settings.editorFontFamily
                        : settings.editorFontFamily
                          ? ''
                          : '__default__'
                    }
                    onChange={(e) => handleSelectSystemFont('editorFontFamily', e.target.value)}
                  >
                    <option value="">
                      {!systemFontsLoaded
                        ? '正在读取本机字体…'
                        : systemFonts.length > 0
                          ? `从本机字体选择（共 ${systemFonts.length} 款）`
                          : '当前环境暂无可枚举系统字体'}
                    </option>
                    <option value="__default__">系统默认无衬线字体栈</option>
                    {systemFonts.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    className="fp-input"
                    value={settings.editorFontFamily ?? ''}
                    onChange={(e) =>
                      void props.onUpdateSettings({ editorFontFamily: e.target.value })
                    }
                    placeholder="输入字体名或字体栈，如 LXGW WenKai"
                  />
                </div>

                <div
                  className="fp-font-preview"
                  style={{
                    fontFamily: previewFontStack(
                      settings.editorFontFamily ?? '',
                      DEFAULT_SANS_PREVIEW_FALLBACK
                    )
                  }}
                >
                  FloatPad 正文预览 · Hello, World! 你好，世界！0123456789
                </div>
              </div>

              {/* Code / Mono Font */}
              <div className="fp-font-group">
                <div className="fp-font-group-head">
                  <div className="fp-setting-info">
                    <div className="fp-setting-label">代码字体（MD 源码与代码块）</div>
                    <div className="fp-setting-hint">
                      用于 Markdown 源码编辑模式、代码块与行内代码
                    </div>
                  </div>
                  <button
                    type="button"
                    className="fp-btn is-sm"
                    disabled={!settings.monoFontFamily}
                    onClick={() => void props.onUpdateSettings({ monoFontFamily: '' })}
                  >
                    <RotateCcw size={11} />
                    <span>恢复默认</span>
                  </button>
                </div>

                <div className="fp-font-chips">
                  {MONO_FONT_PRESETS.map((preset) => {
                    const active = (settings.monoFontFamily ?? '') === preset.value
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        className={`fp-font-chip ${active ? 'is-active' : ''}`}
                        onClick={() =>
                          void props.onUpdateSettings({ monoFontFamily: preset.value })
                        }
                      >
                        {preset.label}
                      </button>
                    )
                  })}
                </div>

                <div className="fp-font-controls">
                  <select
                    className="fp-input"
                    aria-label="选择本机代码字体"
                    value={
                      systemFonts.includes(settings.monoFontFamily ?? '')
                        ? settings.monoFontFamily
                        : settings.monoFontFamily
                          ? ''
                          : '__default__'
                    }
                    onChange={(e) => handleSelectSystemFont('monoFontFamily', e.target.value)}
                  >
                    <option value="">
                      {!systemFontsLoaded
                        ? '正在读取本机字体…'
                        : systemFonts.length > 0
                          ? `从本机字体选择（共 ${systemFonts.length} 款）`
                          : '当前环境暂无可枚举系统字体'}
                    </option>
                    <option value="__default__">系统默认等宽字体栈</option>
                    {systemFonts.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>

                  <input
                    type="text"
                    className="fp-input"
                    value={settings.monoFontFamily ?? ''}
                    onChange={(e) =>
                      void props.onUpdateSettings({ monoFontFamily: e.target.value })
                    }
                    placeholder="输入等宽字体名，如 JetBrains Mono"
                  />
                </div>

                <div
                  className="fp-font-preview"
                  style={{
                    fontFamily: previewFontStack(
                      settings.monoFontFamily ?? '',
                      DEFAULT_MONO_PREVIEW_FALLBACK
                    )
                  }}
                >
                  {'const fn = (x) => x + 1 // 代码中文 0O1lI -> ==='}
                </div>
              </div>
            </div>

            <div className="fp-section">
              <div className="fp-section-head">
                <div className="fp-section-title">
                  <Blocks size={14} />
                  <span>格式与 IDE 扩展</span>
                </div>
                <span className="fp-count-pill">内置 {BUILTIN_EDITOR_EXTENSIONS.length}</span>
              </div>

              <div className="fp-ext-list">
                {BUILTIN_EDITOR_EXTENSIONS.map((ext) => {
                  const enabled = enabledExtensions.includes(ext.id)
                  return (
                    <div key={ext.id} className="fp-ext-card">
                      <div className="fp-ext-meta">
                        <div className="fp-ext-head">
                          <span className="fp-ext-name">{ext.name}</span>
                          <span className="fp-ext-badge">
                            {EXTENSION_CATEGORY_LABELS[ext.category] ?? ext.category}
                          </span>
                        </div>
                        <div className="fp-ext-desc">{ext.description}</div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        aria-label={`切换 ${ext.name}`}
                        className={`fp-switch ${enabled ? 'is-on' : ''}`}
                        onClick={() => handleToggleExtension(ext.id)}
                      >
                        <span className="fp-switch-thumb" />
                      </button>
                    </div>
                  )
                })}
              </div>

              <div className="fp-ext-note">
                二期扩展规划：多格式文本语法（YAML / TOML / CSV 等）、自定义代码片段模板与本地脚本扩展入口已在此预留。
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Appearance (Lazy-loaded ThemeStudioPanel; stays mounted during Live Peek!) */}
        {tab === 'appearance' && (
          <Suspense
            fallback={
              !isPeeking ? (
                <div className="fp-modal-body" style={{ alignItems: 'center', justifyContent: 'center' }}>
                  <div className="fp-toast">
                    <Loader2 size={14} />
                    <span>正在加载外观与主题工坊…</span>
                  </div>
                </div>
              ) : null
            }
          >
            <ThemeStudioPanel
              themes={themes}
              activeThemeId={settings.activeThemeId}
              unfocusedBlurMode={settings.unfocusedBlurMode}
              unfocusedOpacity={settings.unfocusedOpacity}
              isPeeking={isPeeking}
              onUpdateSettings={props.onUpdateSettings}
              onSelectTheme={props.onSelectTheme}
              onPreviewDraft={props.onPreviewThemeDraft}
              onSaveTheme={props.onSaveTheme}
              onDeleteTheme={props.onDeleteTheme}
              onPickAsset={props.onPickThemeAsset}
              onExportTheme={props.onExportTheme}
              onImportTheme={props.onImportTheme}
            />
          </Suspense>
        )}

        {/* Tab 4: Portable Data & Backup */}
        {tab === 'backup' && !isPeeking && (
          <div className="fp-modal-body fp-scroll">
            <div className="fp-stats-grid">
              <div className="fp-stat-card">
                <div className="fp-stat-num">{notes.length}</div>
                <div className="fp-stat-label">活动便签</div>
              </div>
              <div className="fp-stat-card">
                <div className="fp-stat-num">{trash.length}</div>
                <div className="fp-stat-label">回收站</div>
              </div>
              <div className="fp-stat-card">
                <div className="fp-stat-num">{mediaCount}</div>
                <div className="fp-stat-label">图片素材</div>
              </div>
              <div className="fp-stat-card">
                <div className="fp-stat-num">{themes.length}</div>
                <div className="fp-stat-label">主题配置</div>
              </div>
            </div>

            <div className="fp-section">
              <div className="fp-section-title">
                <Archive size={14} />
                <span>便携数据与备份包</span>
              </div>
              <div className="fp-section-desc">
                所有便签、图片、主题与设置均保存在本地独立 data 目录中，可随时打包迁移或备份。
              </div>

              <div className="fp-modal-footer-group" style={{ marginTop: 4 }}>
                <button
                  type="button"
                  className="fp-btn"
                  onClick={() => void props.onOpenDataDir()}
                >
                  <FolderOpen size={14} />
                  <span>打开本地 data 目录</span>
                </button>
                <button
                  type="button"
                  className="fp-btn is-primary"
                  onClick={() => void props.onExportBackup()}
                >
                  <HardDriveDownload size={14} />
                  <span>导出便携备份包 (.zip)</span>
                </button>
                <button
                  type="button"
                  className="fp-btn"
                  onClick={() => void props.onImportBackup()}
                >
                  <HardDriveUpload size={14} />
                  <span>导入便携备份包 (.zip)</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
