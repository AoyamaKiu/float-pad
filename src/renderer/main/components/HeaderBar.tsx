import { useEffect, useRef, useState } from 'react'
import {
  Camera,
  ChevronDown,
  ClipboardCopy,
  Copy,
  Eraser,
  Minimize2,
  Palette,
  Pin,
  PinOff,
  Plus,
  Rows3,
  Settings,
  Sparkles,
  Star,
  Trash2,
  WrapText,
  X
} from 'lucide-react'
import type { EditorViewMode, NoteItem, TextCleanAction } from '@shared/types'
import type { SaveStatus } from '../store'

export interface HeaderBarProps {
  notes: NoteItem[]
  activeNoteId: string | null
  viewMode: EditorViewMode
  ideMode: boolean
  windowPinned: boolean
  trashCount: number
  saveStatus: SaveStatus
  onSelectNote: (id: string) => void
  onCreateNote: () => void
  onRenameNote: (id: string, title: string) => void
  onToggleNotePin: (id: string) => void
  onDeleteNote: (id: string) => void
  onReorderNotes: (orderedIds: string[]) => void
  onChangeViewMode: (mode: EditorViewMode) => void
  onToggleIdeMode: () => void
  onApplyCleanAction: (action: TextCleanAction) => void
  onCopyPlainText: () => void
  onCopyMarkdown: () => void
  onPinActiveNote: () => void
  onCreateSnapshot: () => void
  onClearNoteWithSnapshot: () => void
  onOpenThemeStudio: () => void
  onOpenSettings: () => void
  onToggleWindowPin: () => void
  onCollapseToBall: () => void
}

const VIEW_MODES: Array<{ value: EditorViewMode; label: string }> = [
  { value: 'source', label: '源码' },
  { value: 'split', label: '分屏' },
  { value: 'preview', label: '渲染' }
]

export function HeaderBar(props: HeaderBarProps): React.JSX.Element {
  const {
    notes,
    activeNoteId,
    viewMode,
    ideMode,
    windowPinned,
    trashCount,
    saveStatus
  } = props

  const tabsRef = useRef<HTMLDivElement | null>(null)
  const tabItemRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const tabListBtnRef = useRef<HTMLButtonElement | null>(null)
  const tabListPopoverRef = useRef<HTMLDivElement | null>(null)
  const tabSearchInputRef = useRef<HTMLInputElement | null>(null)
  const menuAnchorRef = useRef<HTMLDivElement | null>(null)
  const renameInputRef = useRef<HTMLInputElement | null>(null)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [tabListOpen, setTabListOpen] = useState(false)
  const [tabListPos, setTabListPos] = useState<{ top: number; left: number }>({ top: 44, left: 8 })
  const [tabSearch, setTabSearch] = useState('')
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropHint, setDropHint] = useState<{ id: string; side: 'before' | 'after' } | null>(null)

  useEffect(() => {
    if (editingId && renameInputRef.current) {
      renameInputRef.current.focus()
      renameInputRef.current.select()
    }
  }, [editingId])

  useEffect(() => {
    if (!activeNoteId) return
    const el = tabItemRefs.current.get(activeNoteId)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' })
    }
  }, [activeNoteId, notes.length])

  useEffect(() => {
    if (!menuOpen) return
    const handlePointerDown = (e: MouseEvent): void => {
      if (menuAnchorRef.current && !menuAnchorRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    const handleEsc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleEsc)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleEsc)
    }
  }, [menuOpen])

  useEffect(() => {
    if (!tabListOpen) return
    if (notes.length > 6 && tabSearchInputRef.current) {
      tabSearchInputRef.current.focus()
    }
    const handlePointerDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (
        tabListPopoverRef.current &&
        !tabListPopoverRef.current.contains(target) &&
        tabListBtnRef.current &&
        !tabListBtnRef.current.contains(target)
      ) {
        setTabListOpen(false)
      }
    }
    const handleEsc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        setTabListOpen(false)
      }
    }
    const handleResize = (): void => {
      setTabListOpen(false)
    }
    window.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('keydown', handleEsc)
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('keydown', handleEsc)
      window.removeEventListener('resize', handleResize)
    }
  }, [tabListOpen, notes.length])

  const toggleTabList = (): void => {
    if (tabListOpen) {
      setTabListOpen(false)
      return
    }
    const rect = tabListBtnRef.current?.getBoundingClientRect()
    if (rect) {
      const popoverWidth = Math.min(256, window.innerWidth - 16)
      const left = Math.max(8, Math.min(rect.right - popoverWidth, window.innerWidth - popoverWidth - 8))
      setTabListPos({ top: rect.bottom + 6, left })
    }
    setTabSearch('')
    setTabListOpen(true)
  }

  const normalizedSearch = tabSearch.trim().toLowerCase()
  const filteredNotes = normalizedSearch
    ? notes.filter((n) => (n.title || '未命名').toLowerCase().includes(normalizedSearch))
    : notes

  const startRename = (note: NoteItem): void => {
    setEditingId(note.id)
    setEditingTitle(note.title)
  }

  const commitRename = (): void => {
    if (!editingId) return
    const next = editingTitle.trim()
    if (next) {
      props.onRenameNote(editingId, next)
    }
    setEditingId(null)
  }

  const handleTabsWheel = (e: React.WheelEvent<HTMLDivElement>): void => {
    const el = tabsRef.current
    if (!el || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
    el.scrollLeft += e.deltaY
  }

  const handleTabDragStart = (e: React.DragEvent<HTMLDivElement>, id: string): void => {
    if (editingId === id) {
      e.preventDefault()
      return
    }
    setDragId(id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('application/x-floatpad-tab', id)
  }

  const handleTabDragOver = (e: React.DragEvent<HTMLDivElement>, targetId: string): void => {
    if (!dragId || dragId === targetId) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    const rect = e.currentTarget.getBoundingClientRect()
    const side: 'before' | 'after' = e.clientX < rect.left + rect.width / 2 ? 'before' : 'after'
    setDropHint({ id: targetId, side })
  }

  const handleTabDrop = (e: React.DragEvent<HTMLDivElement>, targetId: string): void => {
    e.preventDefault()
    if (!dragId || dragId === targetId) {
      setDragId(null)
      setDropHint(null)
      return
    }
    const ordered = notes.map((n) => n.id).filter((id) => id !== dragId)
    const targetIdx = ordered.indexOf(targetId)
    if (targetIdx >= 0) {
      const insertAt = dropHint?.side === 'after' ? targetIdx + 1 : targetIdx
      ordered.splice(insertAt, 0, dragId)
      props.onReorderNotes(ordered)
    }
    setDragId(null)
    setDropHint(null)
  }

  const handleTabDragEnd = (): void => {
    setDragId(null)
    setDropHint(null)
  }

  const runMenuAction = (fn: () => void): void => {
    setMenuOpen(false)
    fn()
  }

  const hasActiveNote = Boolean(activeNoteId && notes.some((n) => n.id === activeNoteId))

  return (
    <header className="fp-header">
      {/* Left: Elastic browser-style multi-tab bar + fixed add & all-tabs controls */}
      <div className="fp-header-left-group">
        <div
          ref={tabsRef}
          className="fp-header-tabs-wrap fp-scroll-hidden"
          onWheel={handleTabsWheel}
        >
          {notes.map((note) => {
            const isActive = note.id === activeNoteId
            const isDragging = dragId === note.id
            const dropClass =
              dropHint?.id === note.id
                ? dropHint.side === 'before'
                  ? 'is-drop-before'
                  : 'is-drop-after'
                : ''
            return (
              <div
                key={note.id}
                ref={(el) => {
                  if (el) {
                    tabItemRefs.current.set(note.id, el)
                  } else {
                    tabItemRefs.current.delete(note.id)
                  }
                }}
                className={`fp-tab ${isActive ? 'is-active' : ''} ${editingId === note.id ? 'is-editing' : ''} ${isDragging ? 'is-dragging' : ''} ${dropClass}`}
                draggable={editingId !== note.id}
                onClick={() => props.onSelectNote(note.id)}
                onMouseDown={(e) => {
                  if (e.button === 1) {
                    e.preventDefault()
                  }
                }}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault()
                    e.stopPropagation()
                    if (!note.pinned) {
                      props.onDeleteNote(note.id)
                    }
                  }
                }}
                onDoubleClick={() => startRename(note)}
                onDragStart={(e) => handleTabDragStart(e, note.id)}
                onDragOver={(e) => handleTabDragOver(e, note.id)}
                onDrop={(e) => handleTabDrop(e, note.id)}
                onDragEnd={handleTabDragEnd}
                title={
                  note.pinned
                    ? `${note.title}（已固定，双击重命名）`
                    : `${note.title}（双击重命名，中键关闭，拖拽排序）`
                }
              >
                <button
                  type="button"
                  className={`fp-tab-pin-btn ${note.pinned ? 'is-pinned' : ''}`}
                  title={note.pinned ? '取消固定标签' : '固定标签（防止误关）'}
                  onClick={(e) => {
                    e.stopPropagation()
                    props.onToggleNotePin(note.id)
                  }}
                >
                  <Star size={11} fill={note.pinned ? 'currentColor' : 'none'} />
                </button>

                {editingId === note.id ? (
                  <input
                    ref={renameInputRef}
                    className="fp-tab-rename-input"
                    value={editingTitle}
                    onChange={(e) => setEditingTitle(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                    onBlur={commitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        commitRename()
                      } else if (e.key === 'Escape') {
                        e.preventDefault()
                        setEditingId(null)
                      }
                    }}
                  />
                ) : (
                  <span className="fp-tab-title">{note.title || '未命名'}</span>
                )}

                <button
                  type="button"
                  className="fp-tab-close-btn"
                  disabled={note.pinned}
                  title={note.pinned ? '已固定标签无法直接关闭' : '移入回收站（也可鼠标中键关闭）'}
                  onClick={(e) => {
                    e.stopPropagation()
                    props.onDeleteNote(note.id)
                  }}
                >
                  <X size={11} />
                </button>
              </div>
            )
          })}
        </div>

        <div className="fp-tab-actions">
          <button
            type="button"
            className="fp-tab-add-btn"
            title="新建便签 (Ctrl+T)"
            onClick={props.onCreateNote}
          >
            <Plus size={14} />
          </button>

          <button
            ref={tabListBtnRef}
            type="button"
            className={`fp-tab-list-btn ${tabListOpen ? 'is-active' : ''}`}
            title={`全部标签（共 ${notes.length} 个）`}
            onClick={toggleTabList}
          >
            <ChevronDown size={13} />
            {notes.length > 2 && <span>{notes.length}</span>}
          </button>
        </div>

        {tabListOpen && (
          <div
            ref={tabListPopoverRef}
            className="fp-tabs-popover"
            style={{ top: tabListPos.top, left: tabListPos.left }}
          >
            <div className="fp-menu-section-label">全部标签 ({notes.length})</div>
            {notes.length > 6 && (
              <input
                ref={tabSearchInputRef}
                type="text"
                className="fp-tabs-popover-search"
                value={tabSearch}
                onChange={(e) => setTabSearch(e.target.value)}
                placeholder="筛选标签…"
              />
            )}
            <div className="fp-tabs-popover-list fp-scroll">
              {filteredNotes.length === 0 ? (
                <div className="fp-tabs-popover-empty">没有匹配的标签</div>
              ) : (
                filteredNotes.map((note) => {
                  const isActive = note.id === activeNoteId
                  return (
                    <div
                      key={note.id}
                      className={`fp-tabs-popover-row ${isActive ? 'is-active' : ''}`}
                      onClick={() => {
                        props.onSelectNote(note.id)
                        setTabListOpen(false)
                      }}
                    >
                      <Star
                        size={11}
                        fill={note.pinned ? 'currentColor' : 'none'}
                        style={{
                          flexShrink: 0,
                          color: note.pinned ? '#f59e0b' : 'var(--fp-text-subtle)',
                          opacity: note.pinned ? 1 : 0.35
                        }}
                      />
                      <span className="fp-tabs-popover-title">{note.title || '未命名'}</span>
                      {!note.pinned && (
                        <button
                          type="button"
                          className="fp-tabs-popover-close"
                          title="移入回收站"
                          onClick={(e) => {
                            e.stopPropagation()
                            props.onDeleteNote(note.id)
                          }}
                        >
                          <X size={11} />
                        </button>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Right: Balanced Control Cluster */}
      <div className="fp-header-controls">
        {saveStatus !== 'idle' && (
          <div
            className={`fp-save-pill ${saveStatus === 'saving' ? 'is-saving' : saveStatus === 'error' ? 'is-error' : ''}`}
            title={
              saveStatus === 'saving'
                ? '正在写入本地存储…'
                : saveStatus === 'error'
                  ? '保存遇到异常'
                  : '已自动保存'
            }
          >
            <span className="fp-save-dot" />
            <span>{saveStatus === 'saving' ? '保存中' : saveStatus === 'error' ? '失败' : '已保存'}</span>
          </div>
        )}

        <div className="fp-segmented" title="切换视图模式 (Ctrl+E)">
          {VIEW_MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              className={`fp-seg-btn ${viewMode === m.value ? 'is-active' : ''}`}
              onClick={() => props.onChangeViewMode(m.value)}
            >
              {m.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className={`fp-icon-btn fp-ide-btn ${ideMode ? 'is-active' : ''}`}
          title={ideMode ? 'IDE 模式已开启（行号/代码增强）' : '切换 IDE 模式（行号/代码增强）'}
          onClick={props.onToggleIdeMode}
        >
          IDE
        </button>

        {/* Clean & Relay Dropdown Popover */}
        <div className="fp-popover-anchor" ref={menuAnchorRef}>
          <button
            type="button"
            className={`fp-icon-btn ${menuOpen ? 'is-active' : ''}`}
            title="清洗与中转操作"
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            <Sparkles size={13} />
            <span>清洗与中转</span>
            <ChevronDown size={11} />
          </button>

          {menuOpen && (
            <div className="fp-popover-menu">
              <div className="fp-menu-section-label">文本清洗</div>
              <button
                type="button"
                className="fp-menu-item"
                disabled={!hasActiveNote}
                onClick={() => runMenuAction(() => props.onApplyCleanAction('merge-pdf-lines'))}
              >
                <WrapText size={13} />
                <span>合并 PDF 断行</span>
              </button>
              <button
                type="button"
                className="fp-menu-item"
                disabled={!hasActiveNote}
                onClick={() => runMenuAction(() => props.onApplyCleanAction('collapse-blank-lines'))}
              >
                <Rows3 size={13} />
                <span>压缩多余空行</span>
              </button>
              <button
                type="button"
                className="fp-menu-item"
                disabled={!hasActiveNote}
                onClick={() => runMenuAction(() => props.onApplyCleanAction('trim-trailing-spaces'))}
              >
                <Eraser size={13} />
                <span>清理行尾空格</span>
              </button>

              <div className="fp-menu-sep" />
              <div className="fp-menu-section-label">复制中转</div>
              <button
                type="button"
                className="fp-menu-item"
                disabled={!hasActiveNote}
                onClick={() => runMenuAction(props.onCopyPlainText)}
              >
                <ClipboardCopy size={13} />
                <span>复制纯文本（自动剔除 MD 与图片）</span>
              </button>
              <button
                type="button"
                className="fp-menu-item"
                disabled={!hasActiveNote}
                onClick={() => runMenuAction(props.onCopyMarkdown)}
              >
                <Copy size={13} />
                <span>复制全文 Markdown</span>
              </button>

              <div className="fp-menu-sep" />
              <div className="fp-menu-section-label">挂看与版本</div>
              <button
                type="button"
                className="fp-menu-item"
                disabled={!hasActiveNote}
                onClick={() => runMenuAction(props.onPinActiveNote)}
              >
                <Pin size={13} />
                <span>钉出当前便签为独立挂看窗</span>
              </button>
              <button
                type="button"
                className="fp-menu-item"
                disabled={!hasActiveNote}
                onClick={() => runMenuAction(props.onCreateSnapshot)}
              >
                <Camera size={13} />
                <span>创建当前版本快照</span>
              </button>
              <button
                type="button"
                className="fp-menu-item is-danger"
                disabled={!hasActiveNote}
                onClick={() => runMenuAction(props.onClearNoteWithSnapshot)}
              >
                <Trash2 size={13} />
                <span>清空正文（自动存快照）</span>
              </button>
            </div>
          )}
        </div>

        <div className="fp-divider-v" />

        <button
          type="button"
          className="fp-icon-btn"
          title="主题工坊（毛玻璃 / 壁纸 / 贴图）"
          onClick={props.onOpenThemeStudio}
        >
          <Palette size={14} />
        </button>

        <button
          type="button"
          className="fp-icon-btn"
          title={trashCount > 0 ? `回收站与设置（回收站有 ${trashCount} 条）` : '回收站与设置 (Ctrl+,)'}
          onClick={props.onOpenSettings}
        >
          <Settings size={14} />
          {trashCount > 0 && <span className="fp-badge-dot" />}
        </button>

        <button
          type="button"
          className={`fp-icon-btn ${windowPinned ? 'is-pin-active' : ''}`}
          title={
            windowPinned
              ? '已钉住：常驻置顶 · 失焦不收起'
              : '未钉住：点击外部自动收拢为悬浮球'
          }
          onClick={props.onToggleWindowPin}
        >
          {windowPinned ? <Pin size={14} /> : <PinOff size={14} />}
        </button>

        <button
          type="button"
          className="fp-icon-btn"
          title="收起至悬浮球"
          onClick={props.onCollapseToBall}
        >
          <Minimize2 size={14} />
        </button>
      </div>
    </header>
  )
}
