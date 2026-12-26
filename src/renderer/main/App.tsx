import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ClipboardCopy, ImagePlus, Loader2 } from 'lucide-react'
import type { EditorWorkspaceHandle } from '@shared/editor-contract'
import { countTextStats, stripMarkdownToPlain } from '@shared/text-cleaners'
import type { MediaItem, TextCleanAction } from '@shared/types'
import { computeWallpaperRenderStyles } from '@shared/wallpaper-style'
import { EditorWorkspace } from './editor'
import { HeaderBar } from './components/HeaderBar'
import { ImageDrawer } from './components/ImageDrawer'
import { LightboxModal } from './components/LightboxModal'
import { TrashSettingsModal } from './components/TrashSettingsModal'
import { ToastHost } from './components/ToastHost'
import { resolveActiveTheme, useFloatPadStore } from './store'

const DEFAULT_SANS_FONT_STACK =
  "'Segoe UI Variable Text', 'Segoe UI', 'PingFang SC', 'Microsoft YaHei UI', 'Hiragino Sans GB', system-ui, -apple-system, sans-serif"
const DEFAULT_MONO_FONT_STACK =
  "'Cascadia Mono', 'Cascadia Code', 'JetBrains Mono', 'Consolas', 'Microsoft YaHei UI', 'PingFang SC', monospace"

function quoteFontFamily(fontFamily: string): string {
  const trimmed = fontFamily.trim()
  if (!trimmed) return ''
  if (trimmed.includes(',') || trimmed.includes("'") || trimmed.includes('"')) return trimmed
  if (/[\s0-9]|[^\x20-\x7e]/.test(trimmed)) {
    return `'${trimmed.replace(/'/g, "\\'")}'`
  }
  return trimmed
}

function buildFontStack(customFamily: string | undefined, fallbackStack: string): string {
  const quoted = quoteFontFamily(customFamily ?? '')
  return quoted ? `${quoted}, ${fallbackStack}` : fallbackStack
}

function hexToRgbChannels(hex: string, fallback: string): string {
  const clean = hex.trim().replace('#', '')
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16)
    const g = parseInt(clean.slice(2, 4), 16)
    const b = parseInt(clean.slice(4, 6), 16)
    return `${r}, ${g}, ${b}`
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16)
    const g = parseInt(clean[1] + clean[1], 16)
    const b = parseInt(clean[2] + clean[2], 16)
    return `${r}, ${g}, ${b}`
  }
  return fallback
}

export function App(): React.JSX.Element {
  const editorRef = useRef<EditorWorkspaceHandle | null>(null)
  const wallpaperRef = useRef<HTMLDivElement | null>(null)
  const foregroundRef = useRef<HTMLDivElement | null>(null)
  const dragDepthRef = useRef(0)
  const [externalDragOver, setExternalDragOver] = useState(false)

  const initialized = useFloatPadStore((s) => s.initialized)
  const notes = useFloatPadStore((s) => s.notes)
  const trash = useFloatPadStore((s) => s.trash)
  const media = useFloatPadStore((s) => s.media)
  const themes = useFloatPadStore((s) => s.themes)
  const settings = useFloatPadStore((s) => s.settings)
  const activeNoteId = useFloatPadStore((s) => s.activeNoteId)
  const saveStatus = useFloatPadStore((s) => s.saveStatus)
  const toasts = useFloatPadStore((s) => s.toasts)
  const lightboxMediaId = useFloatPadStore((s) => s.lightboxMediaId)
  const previewThemeDraft = useFloatPadStore((s) => s.previewThemeDraft)
  const settingsModalOpen = useFloatPadStore((s) => s.settingsModalOpen)
  const settingsModalTab = useFloatPadStore((s) => s.settingsModalTab)
  const snapshotsByNoteId = useFloatPadStore((s) => s.snapshotsByNoteId)
  const systemFonts = useFloatPadStore((s) => s.systemFonts)
  const systemFontsLoaded = useFloatPadStore((s) => s.systemFontsLoaded)
  const quoteIndex = useFloatPadStore((s) => s.quoteIndex)
  const quoteBubbleVisible = useFloatPadStore((s) => s.quoteBubbleVisible)

  const store = useFloatPadStore

  useEffect(() => {
    void store.getState().bootstrap()
    const unsubscribe = store.getState().subscribeEvents()
    return () => {
      unsubscribe()
      void store.getState().flushNoteSave()
    }
  }, [store])

  // Drive zero-rerender spring pop-in synced with main-process Cloak lifecycle
  useEffect(() => {
    if (typeof window === 'undefined' || !window.floatpad?.onStateSync) return
    let cleanupTimer: number | null = null

    const clearCleanupTimer = (): void => {
      if (cleanupTimer !== null) {
        window.clearTimeout(cleanupTimer)
        cleanupTimer = null
      }
    }

    const getTargets = (): HTMLDivElement[] => {
      const list: HTMLDivElement[] = []
      if (foregroundRef.current) list.push(foregroundRef.current)
      if (wallpaperRef.current) list.push(wallpaperRef.current)
      return list
    }

    const resetPopClasses = (): void => {
      clearCleanupTimer()
      for (const el of getTargets()) {
        el.classList.remove('is-pop-parked', 'is-pop-entering')
      }
    }

    const off = window.floatpad.onStateSync((payload) => {
      if (payload.reason === 'panel-parked') {
        clearCleanupTimer()
        for (const el of getTargets()) {
          el.classList.remove('is-pop-entering')
          el.classList.add('is-pop-parked')
        }
        return
      }

      if (payload.reason === 'panel-expand') {
        clearCleanupTimer()
        const targets = getTargets()
        let startedTransition = false
        for (const el of targets) {
          if (el.classList.contains('is-pop-parked')) {
            void el.offsetWidth
            el.classList.remove('is-pop-parked')
            el.classList.add('is-pop-entering')
            startedTransition = true
          } else {
            el.classList.remove('is-pop-entering')
          }
        }
        if (startedTransition) {
          cleanupTimer = window.setTimeout(() => {
            cleanupTimer = null
            for (const el of getTargets()) {
              el.classList.remove('is-pop-entering')
            }
          }, 220)
        }
        return
      }

      if (payload.reason === 'panel-visible') {
        resetPopClasses()
      }
    })

    return () => {
      resetPopClasses()
      off()
    }
  }, [])

  const activeTheme = useMemo(
    () => resolveActiveTheme({ themes, settings, previewThemeDraft }),
    [themes, settings, previewThemeDraft]
  )

  const wallpaperStyles = useMemo(() => {
    if (!activeTheme.wallpaperUrl) return null
    return computeWallpaperRenderStyles({
      url: activeTheme.wallpaperUrl,
      opacity: activeTheme.wallpaperOpacity,
      blurPx: activeTheme.wallpaperBlurPx,
      transform: activeTheme.wallpaperTransform
    })
  }, [
    activeTheme.wallpaperUrl,
    activeTheme.wallpaperOpacity,
    activeTheme.wallpaperBlurPx,
    activeTheme.wallpaperTransform
  ])

  const activeNote = useMemo(
    () => notes.find((n) => n.id === activeNoteId) ?? notes[0] ?? null,
    [notes, activeNoteId]
  )

  const mediaMap = useMemo<Record<string, MediaItem>>(() => {
    const map: Record<string, MediaItem> = {}
    for (const item of media) {
      map[item.id] = item
    }
    return map
  }, [media])

  const textStats = useMemo(
    () => countTextStats(activeNote?.content ?? ''),
    [activeNote?.content]
  )

  const resolvedSansFont = useMemo(
    () => buildFontStack(settings.editorFontFamily, DEFAULT_SANS_FONT_STACK),
    [settings.editorFontFamily]
  )

  const resolvedMonoFont = useMemo(
    () => buildFontStack(settings.monoFontFamily, DEFAULT_MONO_FONT_STACK),
    [settings.monoFontFamily]
  )

  const rootStyle = useMemo<React.CSSProperties>(() => {
    return {
      ['--fp-accent' as string]: activeTheme.accentColor,
      ['--fp-accent-rgb' as string]: hexToRgbChannels(activeTheme.accentColor, '37, 99, 235'),
      ['--fp-surface' as string]: activeTheme.surfaceColor,
      ['--fp-surface-rgb' as string]: hexToRgbChannels(activeTheme.surfaceColor, '248, 250, 252'),
      ['--fp-text' as string]: activeTheme.textColor,
      ['--fp-text-rgb' as string]: hexToRgbChannels(activeTheme.textColor, '15, 23, 42'),
      ['--fp-tint' as string]: activeTheme.tintColor,
      ['--fp-tint-opacity' as string]: String(activeTheme.tintOpacity),
      ['--fp-font-sans' as string]: resolvedSansFont,
      ['--fp-font-mono' as string]: resolvedMonoFont
    }
  }, [activeTheme, resolvedSansFont, resolvedMonoFont])

  // Mirror color scheme and CSS tokens onto documentElement for portals / editor stylesheets
  useEffect(() => {
    const el = document.documentElement
    el.setAttribute('data-color-scheme', activeTheme.colorScheme)
    el.style.setProperty('--fp-accent', activeTheme.accentColor)
    el.style.setProperty('--fp-accent-rgb', hexToRgbChannels(activeTheme.accentColor, '37, 99, 235'))
    el.style.setProperty('--fp-surface', activeTheme.surfaceColor)
    el.style.setProperty('--fp-surface-rgb', hexToRgbChannels(activeTheme.surfaceColor, '248, 250, 252'))
    el.style.setProperty('--fp-text', activeTheme.textColor)
    el.style.setProperty('--fp-text-rgb', hexToRgbChannels(activeTheme.textColor, '15, 23, 42'))
    el.style.setProperty('--fp-tint', activeTheme.tintColor)
    el.style.setProperty('--fp-tint-opacity', String(activeTheme.tintOpacity))
    el.style.setProperty('--fp-font-sans', resolvedSansFont)
    el.style.setProperty('--fp-font-mono', resolvedMonoFont)
  }, [activeTheme, resolvedSansFont, resolvedMonoFont])

  // Global keyboard shortcuts (Ctrl+T, Ctrl+E, Ctrl+,)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.ctrlKey && !e.altKey && !e.shiftKey) {
        const key = e.key.toLowerCase()
        if (key === 't') {
          e.preventDefault()
          void store.getState().createNote()
        } else if (key === 'e') {
          e.preventDefault()
          void store.getState().cycleViewMode()
        } else if (key === ',') {
          e.preventDefault()
          store.getState().openSettingsModal('settings')
        }
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [store])

  // Global window drag-and-drop overlay for external image files
  useEffect(() => {
    const isExternalFileDrag = (e: DragEvent): boolean => {
      const types = Array.from(e.dataTransfer?.types ?? [])
      if (types.includes('application/x-floatpad-media') || types.includes('application/x-floatpad-tab')) {
        return false
      }
      return types.includes('Files')
    }

    const handleDragEnter = (e: DragEvent): void => {
      if (!isExternalFileDrag(e)) return
      e.preventDefault()
      dragDepthRef.current += 1
      setExternalDragOver(true)
    }

    const handleDragOver = (e: DragEvent): void => {
      if (!isExternalFileDrag(e)) return
      e.preventDefault()
      if (e.dataTransfer) {
        e.dataTransfer.dropEffect = 'copy'
      }
    }

    const handleDragLeave = (e: DragEvent): void => {
      if (!isExternalFileDrag(e)) return
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
      if (dragDepthRef.current === 0) {
        setExternalDragOver(false)
      }
    }

    const clearOverlay = (): void => {
      dragDepthRef.current = 0
      setExternalDragOver(false)
    }

    const handleDrop = (e: DragEvent): void => {
      if (!isExternalFileDrag(e)) return
      e.preventDefault()
      clearOverlay()
      const files = e.dataTransfer?.files
      if (files && files.length > 0) {
        void store.getState().importMediaFiles(files)
        void store.getState().updateSettings({ imageDrawerOpen: true })
      }
    }

    window.addEventListener('dragenter', handleDragEnter)
    window.addEventListener('dragover', handleDragOver)
    window.addEventListener('dragleave', handleDragLeave)
    window.addEventListener('drop', clearOverlay, true)
    window.addEventListener('dragend', clearOverlay)
    window.addEventListener('drop', handleDrop)
    return () => {
      window.removeEventListener('dragenter', handleDragEnter)
      window.removeEventListener('dragover', handleDragOver)
      window.removeEventListener('dragleave', handleDragLeave)
      window.removeEventListener('drop', clearOverlay, true)
      window.removeEventListener('dragend', clearOverlay)
      window.removeEventListener('drop', handleDrop)
    }
  }, [store])

  // Global non-editor Ctrl+V image paste handler
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent): void => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.closest('.cm-editor') ||
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return
      }
      const items = Array.from(e.clipboardData?.items ?? [])
      const imageFiles = items
        .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter((file): file is File => Boolean(file))

      if (imageFiles.length > 0) {
        e.preventDefault()
        void store.getState().importMediaFiles(imageFiles)
        void store.getState().updateSettings({ imageDrawerOpen: true })
      }
    }
    window.addEventListener('paste', handlePaste)
    return () => window.removeEventListener('paste', handlePaste)
  }, [store])

  const handleApplyCleanAction = (action: TextCleanAction): void => {
    if (!activeNote) return
    editorRef.current?.applyCleanAction(action)
    const labelMap: Record<TextCleanAction, string> = {
      'merge-pdf-lines': '已合并 PDF 断行',
      'collapse-blank-lines': '已压缩多余空行',
      'trim-trailing-spaces': '已清理行尾空格',
      'strip-markdown': '已剔除 Markdown 标记'
    }
    store.getState().pushToast(labelMap[action], 'success')
  }

  const handleCopyPlainText = (): void => {
    if (!activeNote) return
    const plain = editorRef.current?.getPlainTextForCopy() ?? stripMarkdownToPlain(activeNote.content)
    void store.getState().copyText(plain, '已复制纯文本（已剔除 MD 与图片标记）')
  }

  const handleCopyMarkdown = (): void => {
    if (!activeNote) return
    void store.getState().copyText(activeNote.content, '已复制全文 Markdown')
  }

  const handlePinActiveNote = (): void => {
    if (!activeNote) return
    void store.getState().pinNoteSelection(activeNote.content, activeNote.title)
  }

  const handleCreateSnapshot = (): void => {
    if (!activeNote) return
    void store.getState().createSnapshot(activeNote.id)
  }

  const handleClearNoteWithSnapshot = async (): Promise<void> => {
    if (!activeNote) return
    if (activeNote.content.trim().length > 0) {
      await store.getState().createSnapshot(activeNote.id, true)
    }
    store.getState().updateNoteContent(activeNote.id, '')
    store.getState().pushToast('已清空正文，并自动保存清空前快照', 'info')
  }

  const handleInsertMedia = (item: MediaItem): void => {
    if (!activeNote) {
      store.getState().pushToast('请先新建或选择一个便签', 'warning')
      return
    }
    editorRef.current?.insertMediaAtCursor(item)
    editorRef.current?.focus()
    store.getState().pushToast(`已插入图片：${item.label}`, 'success')
  }

  const handlePreviewThemeDraft = useCallback(
    (draft: Parameters<ReturnType<typeof store.getState>['setPreviewThemeDraft']>[0]) => {
      store.getState().setPreviewThemeDraft(draft)
    },
    [store]
  )

  const quotes = activeTheme.sticker.enabled ? activeTheme.sticker.quotes : []
  const currentQuote = quotes.length > 0 ? quotes[quoteIndex % quotes.length] : ''

  return (
    <div
      className="fp-root"
      data-color-scheme={activeTheme.colorScheme}
      data-glass-material={activeTheme.glassMaterial}
      style={rootStyle}
    >
      {/* Layer 1: Custom Wallpaper */}
      {activeTheme.wallpaperUrl && wallpaperStyles && (
        <div ref={wallpaperRef} className="fp-layer-wallpaper" aria-hidden="true">
          {wallpaperStyles.backdropStyle && (
            <img
              className="fp-layer-wallpaper-fill"
              src={activeTheme.wallpaperUrl}
              alt=""
              draggable={false}
              style={wallpaperStyles.backdropStyle}
            />
          )}
          <div className="fp-layer-wallpaper-stage" style={wallpaperStyles.stageStyle}>
            <img
              className="fp-layer-wallpaper-img"
              src={activeTheme.wallpaperUrl}
              alt=""
              draggable={false}
              style={wallpaperStyles.imageStyle}
            />
          </div>
        </div>
      )}

      {/* Layer 2: Contrast Veil */}
      <div className="fp-layer-veil" aria-hidden="true" />

      {/* Layer 3: Crisp Foreground UI */}
      <div ref={foregroundRef} className="fp-layer-foreground">
        {!initialized ? (
          <div className="fp-boot-loading">
            <Loader2 size={16} />
            <span>正在启动 FloatPad…</span>
          </div>
        ) : (
          <>
            {/* Zone 1: Slim Draggable Header & Multi-Tab Bar */}
            <HeaderBar
              notes={notes}
              activeNoteId={activeNote?.id ?? null}
              viewMode={settings.viewMode}
              ideMode={settings.ideMode}
              markdownToolsOpen={settings.markdownToolsOpen !== false}
              windowPinned={settings.pinned}
              trashCount={trash.length}
              saveStatus={saveStatus}
              onSelectNote={(id) => store.getState().selectNote(id)}
              onCreateNote={() => void store.getState().createNote()}
              onRenameNote={(id, title) => store.getState().updateNoteTitle(id, title)}
              onToggleNotePin={(id) => void store.getState().toggleNotePinned(id)}
              onDeleteNote={(id) => void store.getState().deleteNote(id)}
              onReorderNotes={(ids) => void store.getState().reorderNotes(ids)}
              onChangeViewMode={(mode) => void store.getState().updateSettings({ viewMode: mode })}
              onToggleIdeMode={() => void store.getState().updateSettings({ ideMode: !settings.ideMode })}
              onToggleMarkdownTools={() =>
                void store.getState().updateSettings({
                  markdownToolsOpen: settings.markdownToolsOpen === false
                })
              }
              onApplyCleanAction={handleApplyCleanAction}
              onCopyPlainText={handleCopyPlainText}
              onCopyMarkdown={handleCopyMarkdown}
              onPinActiveNote={handlePinActiveNote}
              onCreateSnapshot={handleCreateSnapshot}
              onClearNoteWithSnapshot={() => void handleClearNoteWithSnapshot()}
              onOpenSettings={() => store.getState().openSettingsModal('trash')}
              onToggleWindowPin={() => void store.getState().toggleWindowPinned()}
              onCollapseToBall={() => void store.getState().collapseToBall()}
            />

            {/* Zone 2: Editor Workspace + Floating Status Capsule */}
            <main className="fp-workspace">
              <div className="fp-workspace-inner">
                <EditorWorkspace
                  ref={editorRef}
                  note={activeNote}
                  viewMode={settings.markdownToolsOpen !== false ? settings.viewMode : 'source'}
                  ideMode={settings.markdownToolsOpen !== false ? settings.ideMode : false}
                  plainTextMode={settings.markdownToolsOpen === false}
                  enabledExtensions={settings.enabledExtensions}
                  fontSize={settings.fontSize}
                  wordWrap={settings.wordWrap}
                  colorScheme={activeTheme.colorScheme}
                  mediaMap={mediaMap}
                  onChangeContent={(content) => {
                    if (activeNote) {
                      store.getState().updateNoteContent(activeNote.id, content)
                    }
                  }}
                  onOpenLightbox={(mediaId) => store.getState().setLightboxMediaId(mediaId)}
                  onCopyImage={(mediaId) => void store.getState().copyImage(mediaId)}
                  onPinImage={(mediaId) => void store.getState().pinImage(mediaId)}
                  onPinNoteSelection={(markdown, title) =>
                    void store.getState().pinNoteSelection(markdown, title)
                  }
                  onDropExternalFiles={(files) => {
                    void store.getState().importMediaFiles(files)
                    void store.getState().updateSettings({ imageDrawerOpen: true })
                  }}
                  onToast={(msg) => store.getState().pushToast(msg, 'info')}
                />
              </div>

              {/* Unified Bottom-Right Quote Avatar + Status Capsule */}
              <div className="fp-bottom-right-bar">
                {quotes.length > 0 && quoteBubbleVisible && currentQuote && (
                  <div
                    className="fp-sticker-bubble"
                    onClick={() => store.getState().hideQuoteBubble()}
                    title="点击隐藏气泡"
                  >
                    {currentQuote}
                  </div>
                )}

                <div className="fp-bottom-right-row">
                  <div className="fp-status-capsule">
                    <span className="fp-status-stat">
                      {textStats.chars} 字 · {textStats.lines} 行
                    </span>
                    <button
                      type="button"
                      className="fp-status-copy-btn"
                      onClick={handleCopyPlainText}
                      title="复制纯文本（自动剔除 Markdown 与图片标记）"
                    >
                      <ClipboardCopy size={11} />
                      <span>复制纯文本</span>
                    </button>
                    {settings.toggleHotkey && (
                      <span className="fp-status-hotkey" title="全局呼出/收起快捷键">
                        {settings.toggleHotkey}
                      </span>
                    )}
                  </div>

                  {quotes.length > 0 && (
                    <button
                      type="button"
                      className="fp-sticker-badge-btn"
                      title="点击切换今日小语"
                      onClick={() => store.getState().cycleQuoteBubble(quotes.length)}
                    >
                      {activeTheme.sticker.ballAvatarUrl ? (
                        <img src={activeTheme.sticker.ballAvatarUrl} alt="贴士角标" draggable={false} />
                      ) : (
                        <span style={{ fontSize: 13 }}>💬</span>
                      )}
                    </button>
                  )}
                </div>
              </div>
            </main>

            {/* Zone 3: Collapsible Clipboard Image Drawer */}
            <ImageDrawer
              open={settings.imageDrawerOpen}
              media={media}
              autoCapture={settings.autoCaptureClipboardImages}
              theme={activeTheme}
              onToggleOpen={() =>
                void store.getState().updateSettings({ imageDrawerOpen: !settings.imageDrawerOpen })
              }
              onToggleAutoCapture={() =>
                void store.getState().updateSettings({
                  autoCaptureClipboardImages: !settings.autoCaptureClipboardImages
                })
              }
              onCaptureClipboard={() => void store.getState().captureClipboardImage()}
              onImportFiles={(files) => {
                void store.getState().importMediaFiles(files)
                void store.getState().updateSettings({ imageDrawerOpen: true })
              }}
              onClearUnlocked={() => void store.getState().clearUnlockedMedia()}
              onInsertMedia={handleInsertMedia}
              onOpenLightbox={(mediaId) => store.getState().setLightboxMediaId(mediaId)}
              onCopyImage={(mediaId) => void store.getState().copyImage(mediaId)}
              onPinImage={(mediaId) => void store.getState().pinImage(mediaId)}
              onToggleLock={(mediaId) => void store.getState().toggleMediaLock(mediaId)}
              onDeleteMedia={(mediaId, force) => store.getState().deleteMedia(mediaId, force)}
              onApplyWindowSizePreset={(id) => void store.getState().applyWindowSizePreset(id)}
            />
          </>
        )}
      </div>

      {/* Global Drag-and-Drop Overlay */}
      {externalDragOver && (
        <div className="fp-drop-overlay" aria-hidden="true">
          <ImagePlus size={36} />
          <div className="fp-drop-overlay-title">释放以导入图片到剪贴板抽屉</div>
          <div className="fp-drop-overlay-sub">支持 PNG / JPG / WebP / GIF 等常见格式</div>
        </div>
      )}

      {/* Zoomable Lightbox Modal */}
      <LightboxModal
        media={media}
        activeMediaId={lightboxMediaId}
        onSelectMedia={(id) => store.getState().setLightboxMediaId(id)}
        onInsertMedia={handleInsertMedia}
        onCopyImage={(mediaId) => void store.getState().copyImage(mediaId)}
        onPinImage={(mediaId) => void store.getState().pinImage(mediaId)}
        onToggleLock={(mediaId) => void store.getState().toggleMediaLock(mediaId)}
      />

      {/* Unified Trash, Settings, Appearance & Backup Modal */}
      {settingsModalOpen && (
        <TrashSettingsModal
          tab={settingsModalTab}
          notes={notes}
          activeNoteId={activeNote?.id ?? null}
          trash={trash}
          mediaCount={media.length}
          themes={themes}
          snapshotsByNoteId={snapshotsByNoteId}
          settings={settings}
          systemFonts={systemFonts}
          systemFontsLoaded={systemFontsLoaded}
          onLoadSystemFonts={() => store.getState().loadSystemFonts()}
          onChangeTab={(nextTab) => store.getState().openSettingsModal(nextTab)}
          onClose={() => store.getState().closeSettingsModal()}
          onRestoreTrash={(id) => store.getState().restoreTrashNote(id)}
          onDeleteTrash={(id) => store.getState().deleteTrashNote(id)}
          onEmptyTrash={() => store.getState().emptyTrash()}
          onLoadSnapshots={(noteId) => store.getState().loadSnapshots(noteId)}
          onCreateSnapshot={(noteId) => store.getState().createSnapshot(noteId)}
          onRestoreSnapshot={(noteId, snapId) => store.getState().restoreSnapshot(noteId, snapId)}
          onUpdateSettings={(patch) => store.getState().updateSettings(patch)}
          onSelectTheme={(id) => void store.getState().setActiveTheme(id)}
          onPreviewThemeDraft={handlePreviewThemeDraft}
          onSaveTheme={(theme, toastMessage) => store.getState().saveTheme(theme, toastMessage)}
          onDeleteTheme={(id) => store.getState().deleteTheme(id)}
          onPickThemeAsset={(kind) => store.getState().pickThemeAsset(kind)}
          onExportTheme={(id) => store.getState().exportThemeJson(id)}
          onImportTheme={() => store.getState().importThemeJson()}
          onOpenDataDir={() => store.getState().openDataDir()}
          onExportBackup={() => store.getState().exportBackupZip()}
          onImportBackup={() => store.getState().importBackupZip()}
        />
      )}

      {/* Floating Toast Host */}
      <ToastHost
        toasts={toasts}
        drawerOpen={settings.imageDrawerOpen}
        onDismiss={(id) => store.getState().dismissToast(id)}
      />
    </div>
  )
}
