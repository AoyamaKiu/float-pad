import { useEffect, useState } from 'react'
import {
  Archive,
  Camera,
  FolderOpen,
  HardDriveDownload,
  HardDriveUpload,
  History,
  Keyboard,
  RotateCcw,
  Settings,
  Trash2,
  X
} from 'lucide-react'
import type {
  AppSettings,
  NoteItem,
  NoteSnapshot,
  TrashedNoteItem,
  UnfocusedBlurMode
} from '@shared/types'
import type { SettingsModalTab } from '../store'

export interface TrashSettingsModalProps {
  tab: SettingsModalTab
  notes: NoteItem[]
  activeNoteId: string | null
  trash: TrashedNoteItem[]
  mediaCount: number
  themeCount: number
  snapshotsByNoteId: Record<string, NoteSnapshot[]>
  settings: AppSettings
  onChangeTab: (tab: SettingsModalTab) => void
  onClose: () => void
  onRestoreTrash: (id: string) => Promise<void>
  onDeleteTrash: (id: string) => Promise<void>
  onEmptyTrash: () => Promise<void>
  onLoadSnapshots: (noteId: string) => Promise<NoteSnapshot[]>
  onCreateSnapshot: (noteId: string) => Promise<NoteSnapshot | null>
  onRestoreSnapshot: (noteId: string, snapshotId: string) => Promise<void>
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>
  onOpenDataDir: () => Promise<void>
  onExportBackup: () => Promise<void>
  onImportBackup: () => Promise<void>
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

const UNFOCUSED_BLUR_OPTIONS: Array<{ value: UnfocusedBlurMode; label: string; desc: string }> = [
  { value: 'native', label: '原生稳定', desc: '保留 Win11 原生材质，失焦会退回纯色，最稳定（默认）' },
  { value: 'swca-blur', label: '轻量常驻', desc: '使用 BLURBEHIND 常驻模糊，失焦仍保持磨砂（实验性）' },
  { value: 'swca-acrylic', label: '亚克力常驻', desc: '使用 ACRYLIC 常驻磨砂，拖拽时自动降级防卡顿（实验性）' }
]

export function TrashSettingsModal(props: TrashSettingsModalProps): React.JSX.Element {
  const {
    tab,
    notes,
    activeNoteId,
    trash,
    mediaCount,
    themeCount,
    snapshotsByNoteId,
    settings
  } = props

  const [snapshotNoteId, setSnapshotNoteId] = useState<string>(activeNoteId ?? notes[0]?.id ?? '')
  const [recordingField, setRecordingField] = useState<'toggleHotkey' | 'relayHotkey' | null>(null)
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false)

  useEffect(() => {
    if (notes.length > 0 && !notes.some((n) => n.id === snapshotNoteId)) {
      setSnapshotNoteId(activeNoteId ?? notes[0].id)
    }
  }, [notes, activeNoteId, snapshotNoteId])

  useEffect(() => {
    if (snapshotNoteId) {
      void props.onLoadSnapshots(snapshotNoteId)
    }
  }, [snapshotNoteId])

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
          void props.onUpdateSettings({ [recordingField]: '' })
          setRecordingField(null)
          return
        }
        const chord = buildChordFromEvent(e)
        if (chord) {
          void props.onUpdateSettings({ [recordingField]: chord })
          setRecordingField(null)
        }
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        props.onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [recordingField, props])

  const snapshots = snapshotNoteId ? (snapshotsByNoteId[snapshotNoteId] ?? []) : []
  const unfocusedBlurMode: UnfocusedBlurMode = settings.unfocusedBlurMode ?? 'native'
  const unfocusedOpacityPercent = Math.round(
    Math.min(1, Math.max(0.45, settings.unfocusedOpacity ?? 1)) * 100
  )

  const handleEmptyTrash = async (): Promise<void> => {
    if (!confirmEmptyTrash) {
      setConfirmEmptyTrash(true)
      return
    }
    setConfirmEmptyTrash(false)
    await props.onEmptyTrash()
  }

  return (
    <div className="fp-modal-backdrop" onClick={props.onClose}>
      <div
        className="fp-modal-shell"
        role="dialog"
        aria-label="回收站与系统设置"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="fp-modal-header">
          <div className="fp-modal-title-group">
            <Settings size={16} style={{ color: 'var(--fp-accent)' }} />
            <span>回收站与设置</span>
          </div>
          <button
            type="button"
            className="fp-icon-btn"
            onClick={props.onClose}
            title="关闭 (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        <div className="fp-modal-tabs">
          <button
            type="button"
            className={`fp-modal-tab ${tab === 'trash' ? 'is-active' : ''}`}
            onClick={() => props.onChangeTab('trash')}
          >
            <History size={13} />
            <span>回收站与历史快照</span>
            {trash.length > 0 && <span className="fp-count-pill">{trash.length}</span>}
          </button>

          <button
            type="button"
            className={`fp-modal-tab ${tab === 'settings' ? 'is-active' : ''}`}
            onClick={() => props.onChangeTab('settings')}
          >
            <Keyboard size={13} />
            <span>快捷键与编辑器设置</span>
          </button>

          <button
            type="button"
            className={`fp-modal-tab ${tab === 'backup' ? 'is-active' : ''}`}
            onClick={() => props.onChangeTab('backup')}
          >
            <Archive size={13} />
            <span>便携数据与备份</span>
          </button>
        </div>

        <div className="fp-modal-body fp-scroll">
          {/* Tab 1: Trash & Snapshots */}
          {tab === 'trash' && (
            <>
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
                  <div className="fp-modal-footer-group">
                    <select
                      className="fp-input"
                      style={{ width: 170, height: 26, padding: '0 8px' }}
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
            </>
          )}

          {/* Tab 2: Hotkeys & Editor Settings */}
          {tab === 'settings' && (
            <>
              <div className="fp-section">
                <div className="fp-section-title">
                  <Keyboard size={14} />
                  <span>全局快捷键（点击输入框后直接按下组合键）</span>
                </div>

                <div className="fp-setting-row">
                  <div className="fp-setting-info">
                    <div className="fp-setting-label">呼出 / 收起主面板热键</div>
                    <div className="fp-setting-hint">任意应用中按下即可展开或收拢 FloatPad（Esc 取消录制，Backspace 清空）</div>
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
                    <div className="fp-setting-hint">不打断当前窗口焦点，将剪贴板文本或截图静默投递至浮窗</div>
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, width: 190 }}>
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
                    <span className="fp-field-value" style={{ minWidth: 34, textAlign: 'right' }}>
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
                    <div className="fp-setting-hint">超出后自动淘汰最早且未锁定、未被正文引用的图片（10 – 200）</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, width: 190 }}>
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
                    <span className="fp-field-value" style={{ minWidth: 34, textAlign: 'right' }}>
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

                <div className="fp-setting-row is-wrap-narrow">
                  <div className="fp-setting-info">
                    <div className="fp-setting-label">失焦保持毛玻璃（实验性）</div>
                    <div className="fp-setting-hint">
                      Win11 原生材质失焦会退回纯色，开启常驻模糊可在挂看时维持磨砂（切换时可能短暂重建窗口）
                    </div>
                  </div>
                  <div
                    className="fp-segmented fp-seg-setting"
                    role="radiogroup"
                    aria-label="失焦保持毛玻璃模式"
                  >
                    {UNFOCUSED_BLUR_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        role="radio"
                        aria-checked={unfocusedBlurMode === opt.value}
                        className={`fp-seg-btn ${unfocusedBlurMode === opt.value ? 'is-active' : ''}`}
                        title={opt.desc}
                        onClick={() =>
                          void props.onUpdateSettings({ unfocusedBlurMode: opt.value })
                        }
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="fp-setting-row is-wrap-narrow">
                  <div className="fp-setting-info">
                    <div className="fp-setting-label">失焦自动半透</div>
                    <div className="fp-setting-hint">
                      主窗口失焦挂看时自动降低整体不透明度，聚焦立即恢复，零掉帧风险，可单独使用或与常驻模糊叠加
                    </div>
                  </div>
                  <div className="fp-setting-range-group">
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
                    <span className="fp-field-value fp-setting-opacity-val">
                      {unfocusedOpacityPercent >= 100 ? '关闭' : `${unfocusedOpacityPercent}%`}
                    </span>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Tab 3: Portable Data & Backup */}
          {tab === 'backup' && (
            <>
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
                  <div className="fp-stat-num">{themeCount}</div>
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
            </>
          )}
        </div>
      </div>
    </div>
  )
}
