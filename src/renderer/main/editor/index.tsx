import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from 'react'
import type { EditorWorkspaceHandle, EditorWorkspaceProps } from '@shared/editor-contract'
import { applyTextCleanAction, stripMarkdownToPlain } from '@shared/text-cleaners'
import { CodeMirrorEditor, type CodeMirrorEditorHandle } from './CodeMirrorEditor'
import { MarkdownPreview, type MarkdownPreviewHandle } from './MarkdownPreview'
import './editor.css'

const MIN_SPLIT_RATIO = 0.3
const MAX_SPLIT_RATIO = 0.7

export const EditorWorkspace = forwardRef<EditorWorkspaceHandle, EditorWorkspaceProps>(
  function EditorWorkspace(props, ref) {
    const {
      note,
      viewMode,
      ideMode,
      plainTextMode,
      enabledExtensions,
      fontSize,
      wordWrap,
      colorScheme,
      mediaMap,
      onChangeContent,
      onOpenLightbox,
      onCopyImage,
      onPinImage,
      onPinNoteSelection,
      onDropExternalFiles,
      onToast
    } = props

    const cmRef = useRef<CodeMirrorEditorHandle | null>(null)
    const previewRef = useRef<MarkdownPreviewHandle | null>(null)
    const panesRef = useRef<HTMLDivElement | null>(null)

    const [splitRatio, setSplitRatio] = useState(0.5)
    const [isDraggingDivider, setIsDraggingDivider] = useState(false)

    // Guard against scroll sync feedback loops
    const scrollSourceRef = useRef<'editor' | 'preview' | null>(null)
    const scrollResetTimerRef = useRef<number | null>(null)

    const propsRef = useRef(props)
    propsRef.current = props

    const scheduleScrollRelease = (): void => {
      if (scrollResetTimerRef.current !== null) {
        window.clearTimeout(scrollResetTimerRef.current)
      }
      scrollResetTimerRef.current = window.setTimeout(() => {
        scrollSourceRef.current = null
        scrollResetTimerRef.current = null
      }, 60)
    }

    useEffect(() => {
      return () => {
        if (scrollResetTimerRef.current !== null) {
          window.clearTimeout(scrollResetTimerRef.current)
        }
      }
    }, [])

    const handleEditorScroll = useCallback((ratio: number) => {
      if (propsRef.current.viewMode !== 'split') return
      if (scrollSourceRef.current === 'preview') return
      scrollSourceRef.current = 'editor'
      previewRef.current?.setScrollRatio(ratio)
      scheduleScrollRelease()
    }, [])

    const handlePreviewScroll = useCallback((ratio: number) => {
      if (propsRef.current.viewMode !== 'split') return
      if (scrollSourceRef.current === 'editor') return
      scrollSourceRef.current = 'preview'
      cmRef.current?.setScrollRatio(ratio)
      scheduleScrollRelease()
    }, [])

    const handleDividerPointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
      if (e.button !== 0) return
      const container = panesRef.current
      if (!container) return

      e.preventDefault()
      setIsDraggingDivider(true)
      const rect = container.getBoundingClientRect()

      const handleMove = (moveEvent: PointerEvent): void => {
        if (rect.width <= 0) return
        const raw = (moveEvent.clientX - rect.left) / rect.width
        const clamped = Math.max(MIN_SPLIT_RATIO, Math.min(MAX_SPLIT_RATIO, raw))
        setSplitRatio(clamped)
      }

      const handleUp = (): void => {
        setIsDraggingDivider(false)
        window.removeEventListener('pointermove', handleMove)
        window.removeEventListener('pointerup', handleUp)
        window.removeEventListener('pointercancel', handleUp)
      }

      window.addEventListener('pointermove', handleMove)
      window.addEventListener('pointerup', handleUp)
      window.addEventListener('pointercancel', handleUp)
    }

    const handlePinSelection = useCallback(
      (markdown: string) => {
        onPinNoteSelection(markdown, propsRef.current.note?.title)
      },
      [onPinNoteSelection]
    )

    useImperativeHandle(
      ref,
      () => ({
        insertTextAtCursor(text: string): void {
          const currentNote = propsRef.current.note
          if (!currentNote) return
          if (cmRef.current) {
            cmRef.current.insertTextAtCursor(text)
            return
          }
          propsRef.current.onChangeContent(currentNote.content + text)
        },
        insertMediaAtCursor(media): void {
          const currentNote = propsRef.current.note
          if (!currentNote) return
          if (cmRef.current) {
            cmRef.current.insertMediaAtCursor(media)
            return
          }
          const snippet = `![${media.label}](${media.mediaUrl})`
          propsRef.current.onChangeContent(
            currentNote.content ? `${currentNote.content}\n${snippet}` : snippet
          )
        },
        applyCleanAction(action): string {
          const currentNote = propsRef.current.note
          if (!currentNote) return ''
          if (cmRef.current) {
            return cmRef.current.applyCleanAction(action)
          }
          const cleaned = applyTextCleanAction(currentNote.content, action)
          propsRef.current.onChangeContent(cleaned)
          return cleaned
        },
        getPlainTextForCopy(): string {
          if (cmRef.current) {
            return cmRef.current.getPlainTextForCopy()
          }
          return stripMarkdownToPlain(propsRef.current.note?.content ?? '')
        },
        focus(): void {
          cmRef.current?.focus()
        }
      }),
      []
    )

    if (!note) {
      return (
        <div className="fp-editor-root" data-color-scheme={colorScheme}>
          <div className="fp-editor-empty">
            <div className="fp-editor-empty-title">暂无打开的便签</div>
            <div className="fp-editor-empty-hint">按 Ctrl+T 或点击顶部 + 新建便签</div>
          </div>
        </div>
      )
    }

    const showSource = viewMode === 'source' || viewMode === 'split'
    const showPreview = viewMode === 'preview' || viewMode === 'split'
    const isSplit = viewMode === 'split'

    return (
      <div className="fp-editor-root" data-color-scheme={colorScheme}>
        <div ref={panesRef} className="fp-editor-panes">
          {showSource && (
            <div
              className="fp-editor-pane"
              style={
                isSplit
                  ? { flex: `0 0 calc(${(splitRatio * 100).toFixed(2)}% - 3.5px)` }
                  : { flex: '1 1 auto' }
              }
            >
              <CodeMirrorEditor
                ref={cmRef}
                noteId={note.id}
                content={note.content}
                ideMode={ideMode}
                plainTextMode={plainTextMode}
                enabledExtensions={enabledExtensions}
                fontSize={fontSize}
                wordWrap={wordWrap}
                colorScheme={colorScheme}
                mediaMap={mediaMap}
                onChangeContent={onChangeContent}
                onOpenLightbox={onOpenLightbox}
                onCopyImage={onCopyImage}
                onPinImage={onPinImage}
                onPinNoteSelection={handlePinSelection}
                onDropExternalFiles={onDropExternalFiles}
                onToast={onToast}
                onScrollRatio={isSplit ? handleEditorScroll : undefined}
              />
            </div>
          )}

          {isSplit && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="调整源码与预览分屏比例"
              title="拖动调整分屏比例 (30%–70%)"
              className={isDraggingDivider ? 'fp-editor-divider is-dragging' : 'fp-editor-divider'}
              onPointerDown={handleDividerPointerDown}
            />
          )}

          {showPreview && (
            <div
              className="fp-editor-pane"
              style={
                isSplit
                  ? { flex: '1 1 0%' }
                  : { flex: '1 1 auto' }
              }
            >
              <MarkdownPreview
                ref={previewRef}
                content={note.content}
                colorScheme={colorScheme}
                fontSize={fontSize}
                enabledExtensions={enabledExtensions}
                mediaMap={mediaMap}
                onChangeContent={onChangeContent}
                onOpenLightbox={onOpenLightbox}
                onCopyImage={onCopyImage}
                onPinImage={onPinImage}
                onPinNoteSelection={handlePinSelection}
                onToast={onToast}
                onScrollRatio={isSplit ? handlePreviewScroll : undefined}
              />
            </div>
          )}
        </div>
      </div>
    )
  }
)

export default EditorWorkspace
