import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import MarkdownIt from 'markdown-it'
import { Pin } from 'lucide-react'
import type { ColorScheme, MediaItem } from '@shared/types'
import {
  DEFAULT_ENABLED_EXTENSION_IDS,
  ensureKatexExtensionsLoaded
} from './extensions/registry'
import {
  floatpadMathPlugin,
  hasMathSyntax,
  hasMermaidSyntax,
  toggleTaskListItemInMarkdown
} from './markdown-math'

export interface MarkdownPreviewProps {
  content: string
  colorScheme: ColorScheme
  fontSize: number
  enabledExtensions?: string[]
  mediaMap: Record<string, MediaItem>
  onChangeContent: (content: string) => void
  onOpenLightbox: (mediaId: string) => void
  onCopyImage: (mediaId: string) => void
  onPinImage: (mediaId: string) => void
  onPinNoteSelection: (markdown: string) => void
  onToast: (msg: string) => void
  onScrollRatio?: (ratio: number) => void
}

export interface MarkdownPreviewHandle {
  setScrollRatio: (ratio: number) => void
}

const FLOATPAD_MEDIA_PREFIX = 'floatpad://media/'
const TASK_LIST_PREFIX_RE = /^\[([ xX])\][ \t]+/

let katexLoadPromise: Promise<typeof import('katex')> | null = null
let mermaidLoadPromise: Promise<typeof import('mermaid')> | null = null
let mermaidSeq = 0

function loadKatex(): Promise<typeof import('katex')> {
  if (!katexLoadPromise) {
    katexLoadPromise = Promise.all([
      import('katex'),
      import('katex/dist/katex.min.css')
    ]).then(([mod]) => mod)
  }
  return katexLoadPromise
}

function loadMermaid(): Promise<typeof import('mermaid')> {
  if (!mermaidLoadPromise) {
    mermaidLoadPromise = import('mermaid')
  }
  return mermaidLoadPromise
}

function createMarkdownRenderer(): MarkdownIt {
  const md = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: false
  })

  md.use(floatpadMathPlugin)

  // Wrap tables for horizontal overflow
  const defaultTableOpen = md.renderer.rules.table_open
  md.renderer.rules.table_open = (tokens, idx, options, env, self) => {
    const inner = defaultTableOpen
      ? defaultTableOpen(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options)
    return `<div class="fp-table-wrap">${inner}`
  }
  const defaultTableClose = md.renderer.rules.table_close
  md.renderer.rules.table_close = (tokens, idx, options, env, self) => {
    const inner = defaultTableClose
      ? defaultTableClose(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options)
    return `${inner}</div>`
  }

  // Open links safely without navigating the frameless app window
  const defaultLinkOpen = md.renderer.rules.link_open
  md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
    tokens[idx].attrSet('target', '_blank')
    tokens[idx].attrSet('rel', 'noopener noreferrer')
    return defaultLinkOpen
      ? defaultLinkOpen(tokens, idx, options, env, self)
      : self.renderToken(tokens, idx, options)
  }

  // Interactive task list checkboxes (GFM "- [ ]" / "- [x]")
  md.core.ruler.after('inline', 'floatpad_task_lists', (state) => {
    let taskCounter = 0
    const tokens = state.tokens
    for (let i = 2; i < tokens.length; i++) {
      const inlineToken = tokens[i]
      if (inlineToken.type !== 'inline') continue
      const prev = tokens[i - 1]
      const prevPrev = tokens[i - 2]
      if (prev.type !== 'paragraph_open' || prevPrev.type !== 'list_item_open') continue

      const children = inlineToken.children
      if (!children || children.length === 0) continue
      const first = children[0]
      if (first.type !== 'text') continue

      const match = TASK_LIST_PREFIX_RE.exec(first.content)
      if (!match) continue

      const checked = match[1].toLowerCase() === 'x'
      const taskIndex = taskCounter
      taskCounter += 1

      prevPrev.attrJoin('class', checked ? 'fp-task-item is-checked' : 'fp-task-item')
      first.content = first.content.slice(match[0].length)

      const checkboxToken = new state.Token('html_inline', '', 0)
      checkboxToken.content = `<input type="checkbox" class="fp-task-checkbox" data-task-index="${taskIndex}"${checked ? ' checked' : ''} />`
      const textWrapOpen = new state.Token('html_inline', '', 0)
      textWrapOpen.content = '<span>'
      const textWrapClose = new state.Token('html_inline', '', 0)
      textWrapClose.content = '</span>'

      children.unshift(textWrapOpen)
      children.unshift(checkboxToken)
      children.push(textWrapClose)
    }
  })

  // Custom fenced code block renderer (Mermaid placeholder + copyable code card)
  md.renderer.rules.fence = (tokens, idx) => {
    const token = tokens[idx]
    const info = token.info.trim()
    const lang = info ? info.split(/\s+/)[0].toLowerCase() : ''
    const code = token.content.replace(/\n$/, '')
    const escapedCode = md.utils.escapeHtml(code)

    if (lang === 'mermaid') {
      return [
        `<div class="fp-mermaid-card" data-mermaid-src="${escapedCode}">`,
        `  <div class="fp-code-header">`,
        `    <span class="fp-code-lang">mermaid</span>`,
        `    <div class="fp-code-actions">`,
        `      <button type="button" class="fp-code-btn" data-action="copy-mermaid">复制源码</button>`,
        `      <button type="button" class="fp-code-btn" data-action="pin-mermaid">📌 钉出图表</button>`,
        `    </div>`,
        `  </div>`,
        `  <div class="fp-mermaid-stage"><span class="fp-mermaid-loading">正在渲染图表…</span></div>`,
        `</div>`
      ].join('')
    }

    const displayLang = lang ? md.utils.escapeHtml(lang) : 'text'
    return [
      `<div class="fp-code-card">`,
      `  <div class="fp-code-header">`,
      `    <span class="fp-code-lang">${displayLang}</span>`,
      `    <div class="fp-code-actions">`,
      `      <button type="button" class="fp-code-btn" data-action="copy-code" data-code="${escapedCode}">复制代码</button>`,
      `    </div>`,
      `  </div>`,
      `  <pre><code class="language-${displayLang}">${escapedCode}</code></pre>`,
      `</div>`
    ].join('')
  }

  // Custom image renderer with hover toolbar (zoom / copy / pin)
  md.renderer.rules.image = (tokens, idx) => {
    const token = tokens[idx]
    const src = token.attrGet('src') ?? ''
    const alt = token.content || ''
    const escapedAlt = md.utils.escapeHtml(alt)
    const escapedSrc = md.utils.escapeHtml(src)

    if (src.startsWith(FLOATPAD_MEDIA_PREFIX)) {
      const id = src.slice(FLOATPAD_MEDIA_PREFIX.length)
      const escapedId = md.utils.escapeHtml(id)
      return [
        `<span class="fp-preview-img-wrap" data-media-id="${escapedId}">`,
        `  <img src="${escapedSrc}" alt="${escapedAlt}" loading="lazy" data-action="zoom-image" data-media-id="${escapedId}" />`,
        `  <span class="fp-preview-img-toolbar">`,
        `    <button type="button" class="fp-preview-img-btn" data-action="zoom-image" data-media-id="${escapedId}" title="放大查看">放大</button>`,
        `    <button type="button" class="fp-preview-img-btn" data-action="copy-image" data-media-id="${escapedId}" title="复制图片">复制</button>`,
        `    <button type="button" class="fp-preview-img-btn" data-action="pin-image" data-media-id="${escapedId}" title="钉出独立挂看窗">📌 钉出</button>`,
        `  </span>`,
        `</span>`
      ].join('')
    }

    return `<span class="fp-preview-img-wrap"><img src="${escapedSrc}" alt="${escapedAlt}" loading="lazy" /></span>`
  }

  return md
}

export const MarkdownPreview = forwardRef<MarkdownPreviewHandle, MarkdownPreviewProps>(
  function MarkdownPreview(props, ref) {
    const {
      content,
      colorScheme,
      fontSize,
      enabledExtensions,
      onChangeContent,
      onOpenLightbox,
      onCopyImage,
      onPinImage,
      onPinNoteSelection,
      onToast,
      onScrollRatio
    } = props

    const scrollRef = useRef<HTMLDivElement | null>(null)
    const bodyRef = useRef<HTMLDivElement | null>(null)
    const renderGenRef = useRef(0)
    const [selectedPreviewText, setSelectedPreviewText] = useState('')
    const activeExtensions = enabledExtensions ?? DEFAULT_ENABLED_EXTENSION_IDS
    const enabledExtensionsKey = activeExtensions.join(',')

    const md = useMemo(() => createMarkdownRenderer(), [])

    const renderedHtml = useMemo(() => {
      if (!content.trim()) return ''
      return md.render(content)
    }, [content, md])

    useImperativeHandle(
      ref,
      () => ({
        setScrollRatio(ratio: number): void {
          const el = scrollRef.current
          if (!el) return
          const max = el.scrollHeight - el.clientHeight
          if (max <= 0) return
          el.scrollTop = Math.max(0, Math.min(1, ratio)) * max
        }
      }),
      []
    )

    // Scroll reporting
    useEffect(() => {
      const el = scrollRef.current
      if (!el || !onScrollRatio) return
      const handleScroll = (): void => {
        const max = el.scrollHeight - el.clientHeight
        const ratio = max > 0 ? el.scrollTop / max : 0
        onScrollRatio(ratio)
      }
      el.addEventListener('scroll', handleScroll, { passive: true })
      return () => el.removeEventListener('scroll', handleScroll)
    }, [onScrollRatio])

    // Lazily render KaTeX math and Mermaid diagrams after DOM update
    useEffect(() => {
      const root = bodyRef.current
      if (!root) return
      const gen = renderGenRef.current + 1
      renderGenRef.current = gen

      // KaTeX dynamic lazy-load (+ enabled KaTeX extensions like mhchem)
      if (hasMathSyntax(content)) {
        const mathNodes = root.querySelectorAll<HTMLElement>('[data-math-src]')
        if (mathNodes.length > 0) {
          void (async () => {
            try {
              const katexMod = await loadKatex()
              await ensureKatexExtensionsLoaded(activeExtensions, content)
              if (renderGenRef.current !== gen) return
              const katex = katexMod.default ?? katexMod
              mathNodes.forEach((node) => {
                const raw = node.getAttribute('data-math-src') ?? ''
                const displayMode = node.getAttribute('data-math-display') === '1'
                try {
                  node.innerHTML = katex.renderToString(raw, {
                    displayMode,
                    throwOnError: false,
                    trust: false
                  })
                } catch {
                  node.textContent = raw
                }
              })
            } catch {
              // Keep pending raw math text if dynamic load fails.
            }
          })()
        }
      }

      // Mermaid dynamic lazy-load
      if (hasMermaidSyntax(content)) {
        const mermaidCards = root.querySelectorAll<HTMLElement>('.fp-mermaid-card[data-mermaid-src]')
        if (mermaidCards.length > 0) {
          void loadMermaid().then(async (mermaidMod) => {
            if (renderGenRef.current !== gen) return
            const mermaid = mermaidMod.default ?? mermaidMod
            mermaid.initialize({
              startOnLoad: false,
              securityLevel: 'strict',
              suppressErrorRendering: true,
              theme: colorScheme === 'dark' ? 'dark' : 'default'
            })

            for (const card of Array.from(mermaidCards)) {
              if (renderGenRef.current !== gen) return
              const stage = card.querySelector<HTMLElement>('.fp-mermaid-stage')
              if (!stage) continue
              const src = card.getAttribute('data-mermaid-src') ?? ''
              const existingError = card.querySelector('.fp-mermaid-error')
              if (existingError) existingError.remove()

              mermaidSeq += 1
              const svgId = `fp-mermaid-svg-${gen}-${mermaidSeq}`
              try {
                const result = await mermaid.render(svgId, src)
                if (renderGenRef.current !== gen) return
                stage.innerHTML = result.svg
              } catch (err) {
                // Mermaid can leave a stray error container on document.body; remove it cleanly
                const stray = document.getElementById(svgId) ?? document.getElementById(`d${svgId}`)
                stray?.remove()
                if (renderGenRef.current !== gen) return
                stage.innerHTML = '<span class="fp-mermaid-loading">图表语法未完成或存在错误</span>'
                const errBox = document.createElement('div')
                errBox.className = 'fp-mermaid-error'
                const msg = err instanceof Error ? err.message : String(err)
                errBox.textContent = msg
                card.appendChild(errBox)
              }
            }
          })
        }
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [renderedHtml, colorScheme, content, enabledExtensionsKey])

    // Track text selection inside preview for quick-pin pill
    const handleMouseUp = (): void => {
      const sel = window.getSelection()
      const text = sel?.toString().trim() ?? ''
      if (text && bodyRef.current && sel?.anchorNode && bodyRef.current.contains(sel.anchorNode)) {
        setSelectedPreviewText(text)
      } else {
        setSelectedPreviewText('')
      }
    }

    // Delegated click handler for checkboxes, copy code, math copy, mermaid actions, image toolbar
    const handleClick = (e: React.MouseEvent<HTMLDivElement>): void => {
      const target = e.target as HTMLElement | null
      if (!target) return

      // Interactive task checkbox
      if (target instanceof HTMLInputElement && target.classList.contains('fp-task-checkbox')) {
        const indexAttr = target.getAttribute('data-task-index')
        if (indexAttr !== null) {
          const idx = Number(indexAttr)
          if (Number.isInteger(idx) && idx >= 0) {
            const nextContent = toggleTaskListItemInMarkdown(content, idx)
            if (nextContent !== content) {
              onChangeContent(nextContent)
            }
          }
        }
        return
      }

      // Action buttons & zoomable images
      const actionEl = target.closest<HTMLElement>('[data-action]')
      if (actionEl) {
        const action = actionEl.getAttribute('data-action')
        if (action === 'copy-code') {
          const code = actionEl.getAttribute('data-code') ?? ''
          void window.floatpad.copyText(code).then(() => onToast('代码已复制'))
          return
        }
        if (action === 'copy-mermaid') {
          const card = actionEl.closest<HTMLElement>('.fp-mermaid-card')
          const src = card?.getAttribute('data-mermaid-src') ?? ''
          void window.floatpad.copyText(src).then(() => onToast('Mermaid 源码已复制'))
          return
        }
        if (action === 'pin-mermaid') {
          const card = actionEl.closest<HTMLElement>('.fp-mermaid-card')
          const src = card?.getAttribute('data-mermaid-src') ?? ''
          if (src) {
            onPinNoteSelection(`\`\`\`mermaid\n${src}\n\`\`\``)
          }
          return
        }
        if (action === 'zoom-image') {
          const id = actionEl.getAttribute('data-media-id')
          if (id) onOpenLightbox(id)
          return
        }
        if (action === 'copy-image') {
          const id = actionEl.getAttribute('data-media-id')
          if (id) onCopyImage(id)
          return
        }
        if (action === 'pin-image') {
          const id = actionEl.getAttribute('data-media-id')
          if (id) onPinImage(id)
          return
        }
      }

      // Click-to-copy LaTeX formula source
      const mathEl = target.closest<HTMLElement>('[data-math-src]')
      if (mathEl) {
        const rawLatex = mathEl.getAttribute('data-math-src') ?? ''
        if (rawLatex) {
          void window.floatpad.copyText(rawLatex).then(() => onToast('LaTeX 公式已复制'))
        }
      }
    }

    return (
      <div
        ref={scrollRef}
        className="fp-preview-scroll"
        onMouseUp={handleMouseUp}
        onClick={handleClick}
      >
        <div
          ref={bodyRef}
          className="fp-preview-body"
          style={{ fontSize: `${Math.min(24, Math.max(12, fontSize))}px` }}
        >
          {renderedHtml ? (
            <div dangerouslySetInnerHTML={{ __html: renderedHtml }} />
          ) : (
            <div className="fp-preview-empty">暂无内容，切换到「源码」或「分屏」开始记录。</div>
          )}
        </div>
        {selectedPreviewText && (
          <div className="fp-preview-pin-pill">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onPinNoteSelection(selectedPreviewText)
                setSelectedPreviewText('')
              }}
            >
              <Pin size={12} />
              <span>钉出选中内容</span>
            </button>
          </div>
        )}
      </div>
    )
  }
)
