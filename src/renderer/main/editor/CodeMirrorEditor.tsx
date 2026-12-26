import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { indentUnit } from '@codemirror/language'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView, dropCursor, keymap } from '@codemirror/view'
import {
  CheckSquare,
  ChevronDown,
  Code2,
  GitBranch,
  Hash,
  Heading2,
  Pin,
  Sigma,
  Table2
} from 'lucide-react'
import type { ColorScheme, MediaItem, TextCleanAction } from '@shared/types'
import { applyTextCleanAction, stripMarkdownToPlain } from '@shared/text-cleaners'
import { DEFAULT_ENABLED_EXTENSION_IDS } from './extensions/registry'
import { FORMULA_TEMPLATES, MERMAID_TEMPLATES } from './ide-completions'
import {
  createEditorThemeExtension,
  createIdeExtensions,
  createLineNumbersExtension,
  openReplacePanel
} from './ide-extensions'
import {
  createInlineImageExtension,
  setInlineImageMediaEffect
} from './InlineImageWidget'

export interface CodeMirrorEditorProps {
  noteId: string
  content: string
  ideMode: boolean
  plainTextMode?: boolean
  enabledExtensions?: string[]
  fontSize: number
  wordWrap: boolean
  colorScheme: ColorScheme
  mediaMap: Record<string, MediaItem>
  onChangeContent: (content: string) => void
  onOpenLightbox: (mediaId: string) => void
  onCopyImage: (mediaId: string) => void
  onPinImage: (mediaId: string) => void
  onPinNoteSelection: (markdown: string) => void
  onDropExternalFiles: (files: FileList | File[]) => void
  onToast: (msg: string) => void
  onScrollRatio?: (ratio: number) => void
}

export interface CodeMirrorEditorHandle {
  insertTextAtCursor: (text: string, cursorOffset?: number) => void
  insertMediaAtCursor: (media: MediaItem) => void
  applyCleanAction: (action: TextCleanAction) => string
  getPlainTextForCopy: () => string
  getSelectedText: () => string
  setScrollRatio: (ratio: number) => void
  focus: () => void
}

const SEARCH_PHRASES: Record<string, string> = {
  Find: '查找',
  Replace: '替换',
  next: '下一个',
  previous: '上一个',
  all: '全部',
  'match case': 'Aa',
  regexp: '.*',
  'by word': '\\b',
  replace: '替换',
  'replace all': '全部替换',
  close: '关闭'
}

type OpenMenuKind = 'mermaid' | 'formula' | null

function buildCleanLineInsert(docText: string, from: number, to: number, snippet: string): string {
  const before = from > 0 ? docText[from - 1] : '\n'
  const after = to < docText.length ? docText[to] : '\n'
  const prefix = before === '\n' ? '' : '\n'
  const suffix = after === '\n' ? '' : '\n'
  return `${prefix}${snippet}${suffix}`
}

function isDroppedMediaPayload(raw: string): raw is string {
  return raw.trim().startsWith('{')
}

function parseMediaDragPayload(raw: string): { id: string; label: string; mediaUrl: string } | null {
  if (!isDroppedMediaPayload(raw)) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (
      parsed &&
      typeof parsed === 'object' &&
      'mediaUrl' in parsed &&
      typeof (parsed as { mediaUrl?: unknown }).mediaUrl === 'string'
    ) {
      const rec = parsed as { id?: unknown; label?: unknown; mediaUrl: string }
      return {
        id: typeof rec.id === 'string' ? rec.id : '',
        label: typeof rec.label === 'string' ? rec.label : 'image',
        mediaUrl: rec.mediaUrl
      }
    }
  } catch {
    return null
  }
  return null
}

async function importImageFile(file: File): Promise<MediaItem> {
  const buffer = await file.arrayBuffer()
  return window.floatpad.importMediaBytes({
    bytes: new Uint8Array(buffer),
    mimeType: file.type || 'image/png',
    fileName: file.name || undefined
  })
}

export const CodeMirrorEditor = forwardRef<CodeMirrorEditorHandle, CodeMirrorEditorProps>(
  function CodeMirrorEditor(props, ref) {
    const {
      noteId,
      content,
      ideMode,
      plainTextMode = false,
      enabledExtensions,
      fontSize,
      wordWrap,
      colorScheme,
      mediaMap
    } = props

    const activeExtensions = enabledExtensions ?? DEFAULT_ENABLED_EXTENSION_IDS
    const enabledExtensionsKey = activeExtensions.join(',')

    const hostRef = useRef<HTMLDivElement | null>(null)
    const stripRef = useRef<HTMLDivElement | null>(null)
    const viewRef = useRef<EditorView | null>(null)
    const [isDropActive, setIsDropActive] = useState(false)
    const [showLineNumbers, setShowLineNumbers] = useState(true)
    const [openMenu, setOpenMenu] = useState<OpenMenuKind>(null)
    const dragCounterRef = useRef(0)

    // Keep latest callbacks/props in refs so CodeMirror extensions never go stale
    const callbacksRef = useRef(props)
    callbacksRef.current = props
    const showLineNumbersRef = useRef(showLineNumbers)
    showLineNumbersRef.current = showLineNumbers

    // Prevent echoing external content sync back into onChangeContent
    const suppressChangeRef = useRef(false)
    const activeNoteIdRef = useRef(noteId)
    const lastEmittedContentRef = useRef(content)
    const stateCacheRef = useRef<Map<string, EditorState>>(new Map())

    // Dynamic Compartments so changing settings NEVER destroys EditorView or undo history
    const compartmentsRef = useRef<{
      ide: Compartment
      lineNumbers: Compartment
      theme: Compartment
      wrap: Compartment
    } | null>(null)
    if (!compartmentsRef.current) {
      compartmentsRef.current = {
        ide: new Compartment(),
        lineNumbers: new Compartment(),
        theme: new Compartment(),
        wrap: new Compartment()
      }
    }

    const createBaseState = (initialDoc: string): EditorState => {
      const comp = compartmentsRef.current!
      const p = callbacksRef.current

      return EditorState.create({
        doc: initialDoc,
        extensions: [
          history(),
          dropCursor(),
          highlightSelectionMatches(),
          indentUnit.of('  '),
          EditorState.phrases.of(SEARCH_PHRASES),
          search({ top: true }),
          keymap.of([
            {
              key: 'Mod-Shift-p',
              preventDefault: true,
              run: (view) => {
                const sel = view.state.selection.main
                if (sel.empty) {
                  callbacksRef.current.onToast('请先选中需要钉出的文本内容')
                  return true
                }
                const selected = view.state.sliceDoc(sel.from, sel.to)
                callbacksRef.current.onPinNoteSelection(selected)
                return true
              }
            },
            {
              key: 'Mod-h',
              preventDefault: true,
              run: openReplacePanel
            },
            indentWithTab,
            ...searchKeymap,
            ...historyKeymap,
            ...defaultKeymap
          ]),
          comp.ide.of(createIdeExtensions(p.ideMode, p.colorScheme, p.enabledExtensions)),
          comp.lineNumbers.of(createLineNumbersExtension(p.ideMode && showLineNumbersRef.current)),
          comp.theme.of(createEditorThemeExtension(p.colorScheme, p.fontSize)),
          comp.wrap.of(p.wordWrap ? EditorView.lineWrapping : []),
          createInlineImageExtension(p.mediaMap, {
            onOpenLightbox: (id) => callbacksRef.current.onOpenLightbox(id),
            onCopyImage: (id) => callbacksRef.current.onCopyImage(id),
            onPinImage: (id) => callbacksRef.current.onPinImage(id)
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged && !suppressChangeRef.current) {
              const nextDoc = update.state.doc.toString()
              lastEmittedContentRef.current = nextDoc
              callbacksRef.current.onChangeContent(nextDoc)
            }
          }),
          EditorView.domEventHandlers({
            paste: (event, view) => {
              const clipboard = event.clipboardData
              if (!clipboard) return false

              const imageFiles: File[] = []
              if (clipboard.files && clipboard.files.length > 0) {
                for (let i = 0; i < clipboard.files.length; i++) {
                  const file = clipboard.files[i]
                  if (file.type.startsWith('image/')) {
                    imageFiles.push(file)
                  }
                }
              }
              if (imageFiles.length === 0 && clipboard.items) {
                for (let i = 0; i < clipboard.items.length; i++) {
                  const item = clipboard.items[i]
                  if (item.kind === 'file' && item.type.startsWith('image/')) {
                    const file = item.getAsFile()
                    if (file) imageFiles.push(file)
                  }
                }
              }

              if (imageFiles.length === 0) return false

              event.preventDefault()
              void (async () => {
                try {
                  const snippets: string[] = []
                  for (const file of imageFiles) {
                    const imported = await importImageFile(file)
                    snippets.push(`![${imported.label}](${imported.mediaUrl})`)
                  }
                  if (snippets.length === 0) return
                  const sel = view.state.selection.main
                  const docText = view.state.doc.toString()
                  const safeFrom = Math.min(sel.from, docText.length)
                  const safeTo = Math.min(sel.to, docText.length)
                  const block = buildCleanLineInsert(docText, safeFrom, safeTo, snippets.join('\n'))
                  view.dispatch({
                    changes: { from: safeFrom, to: safeTo, insert: block },
                    selection: { anchor: safeFrom + block.length }
                  })
                  view.focus()
                  callbacksRef.current.onToast(
                    snippets.length > 1 ? `已粘贴并插入 ${snippets.length} 张图片` : '图片已导入并插入光标处'
                  )
                } catch (err) {
                  const msg = err instanceof Error ? err.message : String(err)
                  callbacksRef.current.onToast(`图片粘贴失败：${msg}`)
                }
              })()
              return true
            },
            dragenter: (event) => {
              const dt = event.dataTransfer
              if (!dt) return false
              const hasMedia = Array.from(dt.types).includes('application/x-floatpad-media')
              const hasFiles = Array.from(dt.types).includes('Files')
              if (hasMedia || hasFiles) {
                dragCounterRef.current += 1
                setIsDropActive(true)
              }
              return false
            },
            dragleave: () => {
              if (dragCounterRef.current > 0) {
                dragCounterRef.current -= 1
              }
              if (dragCounterRef.current === 0) {
                setIsDropActive(false)
              }
              return false
            },
            dragover: (event) => {
              const dt = event.dataTransfer
              if (!dt) return false
              const hasMedia = Array.from(dt.types).includes('application/x-floatpad-media')
              const hasFiles = Array.from(dt.types).includes('Files')
              if (hasMedia || hasFiles) {
                event.preventDefault()
                dt.dropEffect = 'copy'
                return true
              }
              return false
            },
            drop: (event, view) => {
              dragCounterRef.current = 0
              setIsDropActive(false)

              const dt = event.dataTransfer
              if (!dt) return false

              const dropPos =
                view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head

              // 1) Internal media drag from bottom ImageDrawer
              const rawMedia = dt.getData('application/x-floatpad-media')
              if (rawMedia) {
                const payload = parseMediaDragPayload(rawMedia)
                if (payload) {
                  event.preventDefault()
                  event.stopPropagation()
                  const docText = view.state.doc.toString()
                  const snippet = `![${payload.label}](${payload.mediaUrl})`
                  const insert = buildCleanLineInsert(docText, dropPos, dropPos, snippet)
                  view.dispatch({
                    changes: { from: dropPos, to: dropPos, insert },
                    selection: { anchor: dropPos + insert.length }
                  })
                  view.focus()
                  callbacksRef.current.onToast('已将图片插入到目标行')
                  return true
                }
              }

              // 2) External files dropped into editor
              if (dt.files && dt.files.length > 0) {
                const imageFiles: File[] = []
                const otherFiles: File[] = []
                for (let i = 0; i < dt.files.length; i++) {
                  const file = dt.files[i]
                  if (file.type.startsWith('image/')) {
                    imageFiles.push(file)
                  } else {
                    otherFiles.push(file)
                  }
                }

                if (imageFiles.length > 0) {
                  event.preventDefault()
                  event.stopPropagation()
                  void (async () => {
                    try {
                      const snippets: string[] = []
                      for (const file of imageFiles) {
                        const imported = await importImageFile(file)
                        snippets.push(`![${imported.label}](${imported.mediaUrl})`)
                      }
                      const safePos = Math.min(dropPos, view.state.doc.length)
                      const docText = view.state.doc.toString()
                      const insert = buildCleanLineInsert(docText, safePos, safePos, snippets.join('\n'))
                      view.dispatch({
                        changes: { from: safePos, to: safePos, insert },
                        selection: { anchor: safePos + insert.length }
                      })
                      view.focus()
                      callbacksRef.current.onToast(
                        snippets.length > 1 ? `已导入并插入 ${snippets.length} 张图片` : '图片已导入并插入光标处'
                      )
                    } catch (err) {
                      const msg = err instanceof Error ? err.message : String(err)
                      callbacksRef.current.onToast(`图片导入失败：${msg}`)
                    }
                  })()
                }

                if (otherFiles.length > 0) {
                  callbacksRef.current.onDropExternalFiles(otherFiles)
                }
                return imageFiles.length > 0
              }

              return false
            }
          })
        ]
      })
    }

    // Mount single EditorView
    useEffect(() => {
      const host = hostRef.current
      if (!host) return

      const initialState = createBaseState(callbacksRef.current.content)
      const view = new EditorView({
        state: initialState,
        parent: host
      })
      viewRef.current = view
      activeNoteIdRef.current = callbacksRef.current.noteId
      lastEmittedContentRef.current = callbacksRef.current.content

      const scroller = view.scrollDOM
      const onScroll = (): void => {
        const max = scroller.scrollHeight - scroller.clientHeight
        const ratio = max > 0 ? scroller.scrollTop / max : 0
        callbacksRef.current.onScrollRatio?.(ratio)
      }
      scroller.addEventListener('scroll', onScroll, { passive: true })

      return () => {
        scroller.removeEventListener('scroll', onScroll)
        view.destroy()
        viewRef.current = null
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // Close toolbar dropdowns on outside pointerdown or Escape
    useEffect(() => {
      if (!openMenu) return
      const handlePointerDown = (e: PointerEvent): void => {
        const target = e.target as Node | null
        if (stripRef.current && target && !stripRef.current.contains(target)) {
          setOpenMenu(null)
        }
      }
      const handleKeyDown = (e: KeyboardEvent): void => {
        if (e.key === 'Escape') {
          setOpenMenu(null)
        }
      }
      document.addEventListener('pointerdown', handlePointerDown)
      document.addEventListener('keydown', handleKeyDown)
      return () => {
        document.removeEventListener('pointerdown', handlePointerDown)
        document.removeEventListener('keydown', handleKeyDown)
      }
    }, [openMenu])

    // Reset dropdowns when exiting IDE mode
    useEffect(() => {
      if (!ideMode && openMenu) {
        setOpenMenu(null)
      }
    }, [ideMode, openMenu])

    // Switch note cleanly while preserving per-note undo history
    useEffect(() => {
      const view = viewRef.current
      if (!view) return
      if (activeNoteIdRef.current === noteId) return

      // Cache previous note's state
      stateCacheRef.current.set(activeNoteIdRef.current, view.state)
      if (stateCacheRef.current.size > 30) {
        const oldestKey = stateCacheRef.current.keys().next().value
        if (oldestKey !== undefined) stateCacheRef.current.delete(oldestKey)
      }

      const cached = stateCacheRef.current.get(noteId)
      const nextState = cached ?? createBaseState(content)

      suppressChangeRef.current = true
      try {
        view.setState(nextState)
        const comp = compartmentsRef.current!
        const effects = [
          comp.ide.reconfigure(createIdeExtensions(ideMode, colorScheme, enabledExtensions)),
          comp.lineNumbers.reconfigure(createLineNumbersExtension(ideMode && showLineNumbersRef.current)),
          comp.theme.reconfigure(createEditorThemeExtension(colorScheme, fontSize)),
          comp.wrap.reconfigure(wordWrap ? EditorView.lineWrapping : []),
          setInlineImageMediaEffect.of(mediaMap)
        ]
        if (view.state.doc.toString() !== content) {
          view.dispatch({
            changes: { from: 0, to: view.state.doc.length, insert: content },
            effects
          })
        } else {
          view.dispatch({ effects })
        }
        activeNoteIdRef.current = noteId
        lastEmittedContentRef.current = content
      } finally {
        suppressChangeRef.current = false
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [noteId])

    // Sync external content edits on the active note (e.g. checkbox toggle, snapshot restore)
    useEffect(() => {
      const view = viewRef.current
      if (!view) return
      if (activeNoteIdRef.current !== noteId) return
      if (content === lastEmittedContentRef.current) return
      if (view.state.doc.toString() === content) {
        lastEmittedContentRef.current = content
        return
      }

      suppressChangeRef.current = true
      try {
        const prevHead = view.state.selection.main.head
        const clamped = Math.min(prevHead, content.length)
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: content },
          selection: { anchor: clamped }
        })
        lastEmittedContentRef.current = content
      } finally {
        suppressChangeRef.current = false
      }
    }, [content, noteId])

    // Dynamic Compartment reconfigurations (never destroys view or undo history)
    useEffect(() => {
      const view = viewRef.current
      const comp = compartmentsRef.current
      if (!view || !comp) return
      view.dispatch({
        effects: comp.ide.reconfigure(createIdeExtensions(ideMode, colorScheme, activeExtensions))
      })
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ideMode, colorScheme, enabledExtensionsKey])

    useEffect(() => {
      const view = viewRef.current
      const comp = compartmentsRef.current
      if (!view || !comp) return
      view.dispatch({
        effects: comp.lineNumbers.reconfigure(createLineNumbersExtension(ideMode && showLineNumbers))
      })
    }, [ideMode, showLineNumbers])

    useEffect(() => {
      const view = viewRef.current
      const comp = compartmentsRef.current
      if (!view || !comp) return
      view.dispatch({
        effects: comp.theme.reconfigure(createEditorThemeExtension(colorScheme, fontSize))
      })
    }, [colorScheme, fontSize])

    useEffect(() => {
      const view = viewRef.current
      const comp = compartmentsRef.current
      if (!view || !comp) return
      view.dispatch({
        effects: comp.wrap.reconfigure(wordWrap ? EditorView.lineWrapping : [])
      })
    }, [wordWrap])

    useEffect(() => {
      const view = viewRef.current
      if (!view) return
      view.dispatch({
        effects: setInlineImageMediaEffect.of(mediaMap)
      })
    }, [mediaMap])

    const insertTextInternal = (text: string, cursorOffset?: number, blockLine = false): void => {
      const view = viewRef.current
      if (!view) return
      const sel = view.state.selection.main
      let insert = text
      let extraPrefixLen = 0
      if (blockLine) {
        const docText = view.state.doc.toString()
        const before = sel.from > 0 ? docText[sel.from - 1] : '\n'
        const after = sel.to < docText.length ? docText[sel.to] : '\n'
        const prefix = before === '\n' ? '' : '\n'
        const suffix = after === '\n' ? '' : '\n'
        insert = `${prefix}${text}${suffix}`
        extraPrefixLen = prefix.length
      }
      const nextCursor =
        typeof cursorOffset === 'number'
          ? sel.from + extraPrefixLen + cursorOffset
          : sel.from + insert.length
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert },
        selection: { anchor: Math.min(nextCursor, sel.from + insert.length) }
      })
      view.focus()
    }

    useImperativeHandle(
      ref,
      () => ({
        insertTextAtCursor(text: string, cursorOffset?: number): void {
          insertTextInternal(text, cursorOffset)
        },
        insertMediaAtCursor(media: MediaItem): void {
          const view = viewRef.current
          if (!view) return
          const sel = view.state.selection.main
          const docText = view.state.doc.toString()
          const snippet = `![${media.label}](${media.mediaUrl})`
          const insert = buildCleanLineInsert(docText, sel.from, sel.to, snippet)
          view.dispatch({
            changes: { from: sel.from, to: sel.to, insert },
            selection: { anchor: sel.from + insert.length }
          })
          view.focus()
        },
        applyCleanAction(action: TextCleanAction): string {
          const view = viewRef.current
          if (!view) {
            return applyTextCleanAction(callbacksRef.current.content, action)
          }
          const sel = view.state.selection.main
          if (!sel.empty) {
            const selected = view.state.sliceDoc(sel.from, sel.to)
            const cleaned = applyTextCleanAction(selected, action)
            if (cleaned !== selected) {
              view.dispatch({
                changes: { from: sel.from, to: sel.to, insert: cleaned },
                selection: { anchor: sel.from, head: sel.from + cleaned.length }
              })
            }
            view.focus()
            return cleaned
          }
          const full = view.state.doc.toString()
          const cleaned = applyTextCleanAction(full, action)
          if (cleaned !== full) {
            view.dispatch({
              changes: { from: 0, to: view.state.doc.length, insert: cleaned },
              selection: { anchor: Math.min(sel.head, cleaned.length) }
            })
          }
          view.focus()
          return cleaned
        },
        getPlainTextForCopy(): string {
          const view = viewRef.current
          if (!view) return stripMarkdownToPlain(callbacksRef.current.content)
          const sel = view.state.selection.main
          const raw = sel.empty ? view.state.doc.toString() : view.state.sliceDoc(sel.from, sel.to)
          return stripMarkdownToPlain(raw)
        },
        getSelectedText(): string {
          const view = viewRef.current
          if (!view) return ''
          const sel = view.state.selection.main
          return sel.empty ? '' : view.state.sliceDoc(sel.from, sel.to)
        },
        setScrollRatio(ratio: number): void {
          const view = viewRef.current
          if (!view) return
          const scroller = view.scrollDOM
          const max = scroller.scrollHeight - scroller.clientHeight
          if (max <= 0) return
          scroller.scrollTop = Math.max(0, Math.min(1, ratio)) * max
        },
        focus(): void {
          viewRef.current?.focus()
        }
      }),
      []
    )

    const handlePinSelectionClick = (): void => {
      const view = viewRef.current
      if (!view) return
      const sel = view.state.selection.main
      if (sel.empty) {
        onToast('请先在编辑器中选中要钉出的内容')
        return
      }
      callbacksRef.current.onPinNoteSelection(view.state.sliceDoc(sel.from, sel.to))
    }

    const onToast = (msg: string): void => callbacksRef.current.onToast(msg)

    return (
      <div className="fp-cm-wrapper">
        {ideMode && (
          <div ref={stripRef} className="fp-ide-strip-wrap">
            <div className="fp-ide-strip" role="toolbar" aria-label="IDE 快捷插入">
              <div className="fp-ide-strip-group">
                {/* Mermaid Dropdown */}
                <div className="fp-ide-menu-anchor">
                  <button
                    type="button"
                    className={
                      openMenu === 'mermaid'
                        ? 'fp-ide-strip-btn is-open'
                        : 'fp-ide-strip-btn'
                    }
                    title="插入 Mermaid 图表模板"
                    aria-haspopup="menu"
                    aria-expanded={openMenu === 'mermaid'}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setOpenMenu((cur) => (cur === 'mermaid' ? null : 'mermaid'))}
                  >
                    <GitBranch size={12} />
                    <span className="fp-ide-label-mid">Mermaid</span>
                    <ChevronDown size={11} className="fp-ide-caret" />
                  </button>
                  {openMenu === 'mermaid' && (
                    <div className="fp-ide-dropdown" role="menu" aria-label="Mermaid 图表模板">
                      {MERMAID_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          role="menuitem"
                          className="fp-ide-dropdown-item"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            insertTextInternal(tpl.snippet, tpl.cursorOffset, true)
                            setOpenMenu(null)
                          }}
                        >
                          <span className="fp-ide-dd-title">{tpl.label}</span>
                          <span className="fp-ide-dd-hint">{tpl.command}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Formula Dropdown */}
                <div className="fp-ide-menu-anchor">
                  <button
                    type="button"
                    className={
                      openMenu === 'formula'
                        ? 'fp-ide-strip-btn is-open'
                        : 'fp-ide-strip-btn'
                    }
                    title="插入 LaTeX 公式模板 (Ctrl+Shift+M)"
                    aria-haspopup="menu"
                    aria-expanded={openMenu === 'formula'}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => setOpenMenu((cur) => (cur === 'formula' ? null : 'formula'))}
                  >
                    <Sigma size={12} />
                    <span className="fp-ide-label-mid">公式</span>
                    <ChevronDown size={11} className="fp-ide-caret" />
                  </button>
                  {openMenu === 'formula' && (
                    <div className="fp-ide-dropdown" role="menu" aria-label="LaTeX 公式模板">
                      {FORMULA_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          role="menuitem"
                          className="fp-ide-dropdown-item"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => {
                            insertTextInternal(tpl.snippet, tpl.cursorOffset, true)
                            setOpenMenu(null)
                          }}
                        >
                          <span className="fp-ide-dd-title">{tpl.label}</span>
                          <span className="fp-ide-dd-hint">{tpl.detail}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <span className="fp-ide-strip-sep" />

                <button
                  type="button"
                  className="fp-ide-strip-btn is-icon-tight"
                  title="插入二级标题 (输入 /h1 /h2 /h3 可选)"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertTextInternal('## ')}
                >
                  <Heading2 size={13} />
                </button>
                <button
                  type="button"
                  className="fp-ide-strip-btn"
                  title="插入待办事项 (- [ ])"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertTextInternal('- [ ] ')}
                >
                  <CheckSquare size={12} />
                  <span className="fp-ide-label-narrow-hide">待办</span>
                </button>
                <button
                  type="button"
                  className="fp-ide-strip-btn"
                  title="插入代码块"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => insertTextInternal('```ts\n\n```', 6, true)}
                >
                  <Code2 size={12} />
                  <span className="fp-ide-label-narrow-hide">代码</span>
                </button>
                <button
                  type="button"
                  className="fp-ide-strip-btn"
                  title="插入 Markdown 表格"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() =>
                    insertTextInternal('| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |', undefined, true)
                  }
                >
                  <Table2 size={12} />
                  <span className="fp-ide-label-narrow-hide">表格</span>
                </button>

                <span className="fp-ide-strip-sep" />

                <button
                  type="button"
                  className={
                    showLineNumbers
                      ? 'fp-ide-strip-btn is-toggle-active'
                      : 'fp-ide-strip-btn'
                  }
                  title={showLineNumbers ? '隐藏行号' : '显示行号'}
                  aria-pressed={showLineNumbers}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setShowLineNumbers((prev) => !prev)}
                >
                  <Hash size={12} />
                  <span className="fp-ide-label-wide">行号</span>
                </button>
              </div>

              <span className="fp-ide-strip-spacer" />

              <span className="fp-ide-hint-badge" aria-hidden="true">
                / 命令 · \ 公式
              </span>

              <button
                type="button"
                className="fp-ide-strip-btn is-accent fp-ide-pin-btn"
                title="将当前选中内容钉出为独立挂看窗 (Ctrl+Shift+P)"
                onMouseDown={(e) => e.preventDefault()}
                onClick={handlePinSelectionClick}
              >
                <Pin size={12} />
                <span className="fp-ide-pin-short">钉出</span>
                <span className="fp-ide-pin-long">选区</span>
              </button>
            </div>
          </div>
        )}
        <div
          ref={hostRef}
          data-editor-mode={plainTextMode ? 'plain' : 'markdown'}
          className={isDropActive ? 'fp-cm-host is-drop-active' : 'fp-cm-host'}
        />
      </div>
    )
  }
)
