import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import MarkdownIt from 'markdown-it'
import { Check, Copy, Lock, MousePointerClick, Pin, PinOff, X } from 'lucide-react'
import { BUILTIN_THEMES, DEFAULT_THEME_ID } from '@shared/presets'
import type { PinCardPayload, StateSyncPayload, ThemeProfile } from '@shared/types'
import {
  DEFAULT_ENABLED_EXTENSION_IDS,
  ensureKatexExtensionsLoaded
} from '../main/editor/extensions/registry'

const DEFAULT_SANS_FALLBACK =
  "'Segoe UI Variable Text', 'Segoe UI', 'PingFang SC', 'Microsoft YaHei UI', 'Hiragino Sans GB', system-ui, -apple-system, sans-serif"
const DEFAULT_MONO_FALLBACK =
  "'Cascadia Mono', 'Cascadia Code', 'JetBrains Mono', 'Consolas', 'Microsoft YaHei UI', 'PingFang SC', monospace"

const GENERIC_FONT_KEYWORDS = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-monospace',
  'inherit'
])

function quoteFontFamily(fontFamily: string): string {
  const trimmed = fontFamily.trim()
  if (!trimmed) return ''
  if (GENERIC_FONT_KEYWORDS.has(trimmed.toLowerCase())) return trimmed.toLowerCase()
  if (trimmed.includes(',') || trimmed.includes("'") || trimmed.includes('"')) return trimmed
  if (/[\s0-9]|[^\x20-\x7e]/.test(trimmed)) {
    return `'${trimmed.replace(/'/g, "\\'")}'`
  }
  return trimmed
}

function formatFontFamilyValue(custom: string | undefined, fallback: string): string {
  const quoted = quoteFontFamily(custom ?? '')
  return quoted ? `${quoted}, ${fallback}` : fallback
}

const UNLOCK_HOLD_MS = 650
const MIN_ZOOM = 0.25
const MAX_ZOOM = 6
const ZOOM_STEP = 1.12
const RING_RADIUS = 7
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS

interface PanDragState {
  active: boolean
  pointerId: number
  startX: number
  startY: number
  originX: number
  originY: number
}

interface ParsedMarkdownResult {
  html: string
  mathItems: Array<{ expr: string; display: boolean }>
  hasMermaid: boolean
}

function resolveActiveTheme(themes: ThemeProfile[], activeThemeId: string): ThemeProfile {
  return (
    themes.find((t) => t.id === activeThemeId) ??
    BUILTIN_THEMES.find((t) => t.id === activeThemeId) ??
    themes[0] ??
    BUILTIN_THEMES.find((t) => t.id === DEFAULT_THEME_ID) ??
    BUILTIN_THEMES[0]
  )
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function renderMarkdownWithPlaceholders(source: string): ParsedMarkdownResult {
  const mathItems: Array<{ expr: string; display: boolean }> = []
  let hasMermaid = false

  const md = new MarkdownIt({
    html: false,
    linkify: true,
    typographer: false
  })

  const defaultValidateLink = md.validateLink.bind(md)
  md.validateLink = (url: string): boolean => {
    const trimmed = url.trim().toLowerCase()
    if (trimmed.startsWith('floatpad://media/') || trimmed.startsWith('floatpad://preset/')) {
      return true
    }
    return defaultValidateLink(url)
  }

  // Block math rule: $$ ... $$
  md.block.ruler.before('fence', 'fp_math_block', (state, startLine, endLine, silent) => {
    const startPos = state.bMarks[startLine] + state.tShift[startLine]
    const maxPos = state.eMarks[startLine]
    if (startPos + 2 > maxPos) return false
    if (state.src.slice(startPos, startPos + 2) !== '$$') return false

    const lineText = state.src.slice(startPos, maxPos).trim()
    // Single-line $$...$$
    if (lineText.length >= 4 && lineText.endsWith('$$')) {
      if (silent) return true
      const expr = lineText.slice(2, -2).trim()
      const idx = mathItems.length
      mathItems.push({ expr, display: true })
      const token = state.push('fp_math_block', 'div', 0)
      token.meta = { idx }
      token.map = [startLine, startLine + 1]
      state.line = startLine + 1
      return true
    }

    // Multi-line $$ ... $$
    let nextLine = startLine + 1
    let foundClosing = false
    while (nextLine < endLine) {
      const pos = state.bMarks[nextLine] + state.tShift[nextLine]
      const end = state.eMarks[nextLine]
      if (state.src.slice(pos, end).trim() === '$$') {
        foundClosing = true
        break
      }
      nextLine += 1
    }
    if (!foundClosing) return false
    if (silent) return true

    const firstLineRemainder = state.src.slice(startPos + 2, maxPos)
    const middleLines = state.getLines(startLine + 1, nextLine, state.tShift[startLine], true)
    const expr = `${firstLineRemainder}\n${middleLines}`.trim()
    const idx = mathItems.length
    mathItems.push({ expr, display: true })
    const token = state.push('fp_math_block', 'div', 0)
    token.meta = { idx }
    token.map = [startLine, nextLine + 1]
    state.line = nextLine + 1
    return true
  })

  // Inline math rule: $...$ and inline $$...$$
  md.inline.ruler.after('escape', 'fp_math_inline', (state, silent) => {
    const start = state.pos
    if (state.src.charCodeAt(start) !== 0x24 /* $ */) return false

    const isDouble = state.src.charCodeAt(start + 1) === 0x24
    const delimiter = isDouble ? '$$' : '$'
    const contentStart = start + delimiter.length
    if (contentStart >= state.posMax) return false

    if (!isDouble && /\s/.test(state.src[contentStart])) {
      return false
    }

    let matchPos = contentStart
    while (matchPos < state.posMax) {
      if (state.src[matchPos] === '\\') {
        matchPos += 2
        continue
      }
      if (isDouble) {
        if (state.src.startsWith('$$', matchPos)) break
      } else if (state.src.charCodeAt(matchPos) === 0x24) {
        if (matchPos > contentStart && !/\s/.test(state.src[matchPos - 1])) {
          break
        }
      }
      matchPos += 1
    }

    if (matchPos >= state.posMax) return false
    const raw = state.src.slice(contentStart, matchPos)
    if (!raw.trim()) return false
    // Avoid matching plain currency like "$10 and $20"
    if (!isDouble && /^\d+(?:[.,]\d+)?$/.test(raw.trim())) return false
    if (silent) return true

    const idx = mathItems.length
    mathItems.push({ expr: raw.trim(), display: isDouble })
    const token = state.push('fp_math_inline', 'span', 0)
    token.meta = { idx, display: isDouble }
    state.pos = matchPos + delimiter.length
    return true
  })

  md.renderer.rules.fp_math_block = (tokens, idx) => {
    const meta = tokens[idx].meta as { idx: number }
    return `<div class="pin-math-block" data-math-idx="${meta.idx}"></div>\n`
  }

  md.renderer.rules.fp_math_inline = (tokens, idx) => {
    const meta = tokens[idx].meta as { idx: number; display: boolean }
    const cls = meta.display ? 'pin-math-block' : 'pin-math-inline'
    return `<span class="${cls}" data-math-idx="${meta.idx}"></span>`
  }

  md.renderer.rules.fence = (tokens, idx) => {
    const token = tokens[idx]
    const lang = token.info.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
    const escapedCode = md.utils.escapeHtml(token.content)

    if (lang === 'mermaid') {
      hasMermaid = true
      return (
        `<div class="pin-mermaid-block" data-mermaid-src="${escapedCode}">` +
        `<div class="pin-mermaid-loading">图表渲染中……</div>` +
        `</div>`
      )
    }

    const label = md.utils.escapeHtml(lang || 'text')
    return (
      `<div class="pin-code-block">` +
      `<div class="pin-code-header">` +
      `<span class="pin-code-lang">${label}</span>` +
      `<button type="button" class="pin-code-copy" data-copy-code="${escapedCode}">复制</button>` +
      `</div>` +
      `<pre><code>${escapedCode}</code></pre>` +
      `</div>`
    )
  }

  return {
    html: md.render(source),
    mathItems,
    hasMermaid
  }
}

export function PinCardApp(): React.JSX.Element {
  const pinId = useMemo(
    () => new URLSearchParams(window.location.search).get('pinId') ?? '',
    []
  )

  const [pin, setPin] = useState<PinCardPayload | null>(null)
  const [themes, setThemes] = useState<ThemeProfile[]>(BUILTIN_THEMES)
  const [activeThemeId, setActiveThemeId] = useState<string>(DEFAULT_THEME_ID)
  const [editorFontFamily, setEditorFontFamily] = useState<string>('')
  const [monoFontFamily, setMonoFontFamily] = useState<string>('')
  const [enabledExtensions, setEnabledExtensions] = useState<string[]>(DEFAULT_ENABLED_EXTENSION_IDS)
  const [loading, setLoading] = useState<boolean>(true)
  const [copiedCard, setCopiedCard] = useState<boolean>(false)
  const [unlockHover, setUnlockHover] = useState<boolean>(false)

  // Image zoom & pan state
  const [zoom, setZoom] = useState<number>(1)
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [showZoomBadge, setShowZoomBadge] = useState<boolean>(false)
  const [imageError, setImageError] = useState<boolean>(false)

  const panRef = useRef<PanDragState>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0
  })
  const zoomBadgeTimerRef = useRef<number | null>(null)
  const copiedTimerRef = useRef<number | null>(null)
  const unlockTimerRef = useRef<number | null>(null)
  const unlockedByActionRef = useRef<boolean>(false)
  const noteBodyRef = useRef<HTMLDivElement | null>(null)

  const clearUnlockTimer = useCallback((): void => {
    if (unlockTimerRef.current !== null) {
      window.clearTimeout(unlockTimerRef.current)
      unlockTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    let mounted = true

    const init = async (): Promise<void> => {
      try {
        const [pinInit, bootstrap] = await Promise.all([
          pinId ? window.floatpad.getPinCardInit(pinId) : Promise.resolve(null),
          window.floatpad.bootstrap()
        ])
        if (!mounted) return
        if (pinInit) {
          setPin(pinInit)
        }
        if (bootstrap.themes.length > 0) {
          setThemes(bootstrap.themes)
        }
        setActiveThemeId(bootstrap.settings.activeThemeId || DEFAULT_THEME_ID)
        setEditorFontFamily(bootstrap.settings.editorFontFamily ?? '')
        setMonoFontFamily(bootstrap.settings.monoFontFamily ?? '')
        setEnabledExtensions(bootstrap.settings.enabledExtensions ?? DEFAULT_ENABLED_EXTENSION_IDS)
      } catch {
        // Keep safe empty state.
      } finally {
        if (mounted) {
          setLoading(false)
        }
      }
    }

    void init()

    const offPinSync = window.floatpad.onPinCardSync((payload: PinCardPayload) => {
      if (!mounted) return
      if (payload.pinId === pinId) {
        setPin(payload)
      }
    })

    const offStateSync = window.floatpad.onStateSync((payload: StateSyncPayload) => {
      if (!mounted) return
      if (payload.themes && payload.themes.length > 0) {
        setThemes(payload.themes)
      }
      if (payload.settings) {
        if (payload.settings.activeThemeId) {
          setActiveThemeId(payload.settings.activeThemeId)
        }
        setEditorFontFamily(payload.settings.editorFontFamily ?? '')
        setMonoFontFamily(payload.settings.monoFontFamily ?? '')
        setEnabledExtensions(payload.settings.enabledExtensions ?? DEFAULT_ENABLED_EXTENSION_IDS)
      }
    })

    return () => {
      mounted = false
      offPinSync()
      offStateSync()
      clearUnlockTimer()
      if (zoomBadgeTimerRef.current !== null) {
        window.clearTimeout(zoomBadgeTimerRef.current)
      }
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current)
      }
    }
  }, [pinId, clearUnlockTimer])

  // Reset unlock hover state whenever clickThrough changes
  useEffect(() => {
    if (!pin?.clickThrough) {
      clearUnlockTimer()
      setUnlockHover(false)
      unlockedByActionRef.current = false
    } else {
      unlockedByActionRef.current = false
    }
  }, [pin?.clickThrough, clearUnlockTimer])

  // Escape closes non-click-through pin card
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && pinId && !pin?.clickThrough) {
        e.preventDefault()
        void window.floatpad.closePinCard(pinId)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [pinId, pin?.clickThrough])

  // Reset image error when URL changes
  useEffect(() => {
    setImageError(false)
  }, [pin?.mediaUrl])

  const activeTheme = useMemo(
    () => resolveActiveTheme(themes, activeThemeId),
    [themes, activeThemeId]
  )

  const parsedMarkdown = useMemo(() => {
    if (!pin || pin.kind !== 'note') return null
    return renderMarkdownWithPlaceholders(pin.markdownContent ?? '')
  }, [pin])

  const enabledExtensionsKey = enabledExtensions.join(',')

  // Lazy-load KaTeX and Mermaid only when the rendered note uses them
  useEffect(() => {
    const container = noteBodyRef.current
    if (!container || !parsedMarkdown) return
    let cancelled = false

    const hydrateRichBlocks = async (): Promise<void> => {
      // 1. KaTeX math hydration (lazy dynamic import + enabled extensions such as mhchem)
      if (parsedMarkdown.mathItems.length > 0) {
        try {
          const [katexMod] = await Promise.all([
            import('katex'),
            import('katex/dist/katex.min.css')
          ])
          await ensureKatexExtensionsLoaded(enabledExtensions, pin?.markdownContent ?? '')
          if (cancelled) return
          const katex = katexMod.default
          const nodes = container.querySelectorAll<HTMLElement>('[data-math-idx]')
          nodes.forEach((node) => {
            const idx = Number(node.dataset.mathIdx)
            const item = parsedMarkdown.mathItems[idx]
            if (!item) return
            node.innerHTML = katex.renderToString(item.expr, {
              displayMode: item.display,
              throwOnError: false,
              strict: 'ignore'
            })
          })
        } catch {
          // Leave placeholders gracefully if KaTeX fails to load.
        }
      }

      // 2. Mermaid diagram hydration (lazy dynamic import)
      if (parsedMarkdown.hasMermaid) {
        try {
          const mermaidMod = await import('mermaid')
          if (cancelled) return
          const mermaid = mermaidMod.default
          mermaid.initialize({
            startOnLoad: false,
            theme: activeTheme.colorScheme === 'dark' ? 'dark' : 'default',
            securityLevel: 'strict',
            suppressErrorRendering: true
          })
          const blocks = container.querySelectorAll<HTMLElement>('.pin-mermaid-block')
          for (let i = 0; i < blocks.length; i += 1) {
            if (cancelled) return
            const block = blocks[i]
            const src = block.dataset.mermaidSrc ?? ''
            if (!src.trim()) continue
            const renderId = `fp-pin-mermaid-${pinId.replace(/[^a-zA-Z0-9_-]/g, '')}-${i}-${Date.now()}`
            try {
              const { svg } = await mermaid.render(renderId, src)
              if (cancelled) return
              block.innerHTML = svg
            } catch {
              if (!cancelled) {
                block.textContent = src
                block.classList.add('pin-mermaid-error')
              }
            }
          }
        } catch {
          // Ignore lazy-load failures gracefully.
        }
      }
    }

    void hydrateRichBlocks()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsedMarkdown, activeTheme.colorScheme, pinId, pin?.markdownContent, enabledExtensionsKey])

  const patchPin = useCallback(
    (
      patch: Partial<Pick<PinCardPayload, 'opacity' | 'clickThrough' | 'alwaysOnTop'>>
    ): void => {
      if (!pinId) return
      setPin((prev) => (prev ? { ...prev, ...patch } : prev))
      void window.floatpad.updatePinCard(pinId, patch).then((updated) => {
        if (updated) {
          setPin(updated)
        }
      })
    },
    [pinId]
  )

  const handleCopyCard = async (): Promise<void> => {
    if (!pin) return
    let ok = false
    try {
      if (pin.kind === 'image') {
        if (pin.mediaId) {
          ok = await window.floatpad.copyImage(pin.mediaId)
        } else if (pin.mediaUrl) {
          ok = await window.floatpad.copyText(pin.mediaUrl)
        }
      } else {
        ok = await window.floatpad.copyText(pin.markdownContent ?? '')
      }
    } catch {
      ok = false
    }

    if (ok) {
      setCopiedCard(true)
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current)
      }
      copiedTimerRef.current = window.setTimeout(() => {
        setCopiedCard(false)
        copiedTimerRef.current = null
      }, 1400)
    }
  }

  const handleNoteClick = (e: React.MouseEvent<HTMLDivElement>): void => {
    const target = e.target as HTMLElement | null
    const copyBtn = target?.closest<HTMLButtonElement>('[data-copy-code]')
    if (!copyBtn) return
    e.preventDefault()
    e.stopPropagation()
    const code = copyBtn.dataset.copyCode ?? ''
    void window.floatpad.copyText(code).then((ok) => {
      if (!ok) return
      copyBtn.textContent = '已复制'
      copyBtn.classList.add('is-copied')
      window.setTimeout(() => {
        copyBtn.textContent = '复制'
        copyBtn.classList.remove('is-copied')
      }, 1400)
    })
  }

  const handleWheelZoom = (e: React.WheelEvent<HTMLDivElement>): void => {
    if (!pin || pin.kind !== 'image' || pin.clickThrough) return
    e.preventDefault()
    const factor = e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP
    setZoom((prev) => clamp(Number((prev * factor).toFixed(3)), MIN_ZOOM, MAX_ZOOM))
    setShowZoomBadge(true)
    if (zoomBadgeTimerRef.current !== null) {
      window.clearTimeout(zoomBadgeTimerRef.current)
    }
    zoomBadgeTimerRef.current = window.setTimeout(() => {
      setShowZoomBadge(false)
      zoomBadgeTimerRef.current = null
    }, 1000)
  }

  const handleImagePointerDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || pin?.clickThrough) return
    panRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: offset.x,
      originY: offset.y
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Ignore synthetic event capture errors.
    }
  }

  const handleImagePointerMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const pan = panRef.current
    if (!pan.active || pan.pointerId !== e.pointerId) return
    setOffset({
      x: pan.originX + (e.clientX - pan.startX),
      y: pan.originY + (e.clientY - pan.startY)
    })
  }

  const handleImagePointerEnd = (e: React.PointerEvent<HTMLDivElement>): void => {
    const pan = panRef.current
    if (!pan.active || pan.pointerId !== e.pointerId) return
    panRef.current.active = false
    panRef.current.pointerId = -1
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    } catch {
      // Ignore release failures.
    }
  }

  const handleResetView = (): void => {
    setZoom(1)
    setOffset({ x: 0, y: 0 })
    setShowZoomBadge(true)
    if (zoomBadgeTimerRef.current !== null) {
      window.clearTimeout(zoomBadgeTimerRef.current)
    }
    zoomBadgeTimerRef.current = window.setTimeout(() => {
      setShowZoomBadge(false)
      zoomBadgeTimerRef.current = null
    }, 800)
  }

  // Click-through unlock capsule handlers
  const handleUnlockEnter = (): void => {
    if (!pinId || !pin?.clickThrough) return
    unlockedByActionRef.current = false
    setUnlockHover(true)
    void window.floatpad.setPinCardIgnoreMouse(pinId, false)
    clearUnlockTimer()
    unlockTimerRef.current = window.setTimeout(() => {
      unlockedByActionRef.current = true
      setUnlockHover(false)
      unlockTimerRef.current = null
      patchPin({ clickThrough: false })
    }, UNLOCK_HOLD_MS)
  }

  const handleUnlockLeave = (): void => {
    clearUnlockTimer()
    setUnlockHover(false)
    if (pinId && pin?.clickThrough && !unlockedByActionRef.current) {
      void window.floatpad.setPinCardIgnoreMouse(pinId, true)
    }
  }

  const handleUnlockClick = (): void => {
    if (!pinId) return
    clearUnlockTimer()
    unlockedByActionRef.current = true
    setUnlockHover(false)
    patchPin({ clickThrough: false })
  }

  const sansFontStack = useMemo(
    () => formatFontFamilyValue(editorFontFamily, DEFAULT_SANS_FALLBACK),
    [editorFontFamily]
  )
  const monoFontStack = useMemo(
    () => formatFontFamilyValue(monoFontFamily, DEFAULT_MONO_FALLBACK),
    [monoFontFamily]
  )

  useEffect(() => {
    document.documentElement.style.setProperty('--fp-font-sans', sansFontStack)
    document.documentElement.style.setProperty('--fp-font-mono', monoFontStack)
  }, [sansFontStack, monoFontStack])

  const themeStyle = useMemo(
    () =>
      ({
        '--pin-accent': activeTheme.accentColor,
        '--pin-surface': activeTheme.surfaceColor,
        '--pin-tint': activeTheme.tintColor,
        '--pin-text': activeTheme.textColor,
        '--pin-tint-opacity': String(activeTheme.tintOpacity),
        '--fp-font-sans': sansFontStack,
        '--fp-font-mono': monoFontStack,
        fontFamily: sansFontStack
      }) as React.CSSProperties,
    [activeTheme, sansFontStack, monoFontStack]
  )

  const shellClasses = [
    'pin-shell',
    activeTheme.colorScheme === 'dark' ? 'is-dark' : 'is-light',
    pin?.clickThrough ? 'is-click-through' : ''
  ]
    .filter(Boolean)
    .join(' ')

  if (loading) {
    return (
      <div className={shellClasses} style={themeStyle}>
        <div className="pin-empty-state">加载贴图中……</div>
      </div>
    )
  }

  if (!pin) {
    return (
      <div className={shellClasses} style={themeStyle}>
        <div className="pin-empty-state">未找到对应贴图卡片</div>
      </div>
    )
  }

  return (
    <div className={shellClasses} style={themeStyle}>
      {!pin.clickThrough ? (
        <header className="pin-bar">
          <div className="pin-bar-title" title={pin.title}>
            {pin.title || (pin.kind === 'image' ? '贴图参考' : '摘录参考')}
          </div>
          <div className="pin-bar-controls">
            <label
              className="pin-opacity-wrap"
              title={`不透明度 ${Math.round(pin.opacity * 100)}%`}
            >
              <input
                type="range"
                className="pin-opacity-slider"
                min={0.25}
                max={1}
                step={0.01}
                value={pin.opacity}
                aria-label="不透明度"
                onChange={(e) => patchPin({ opacity: Number(e.target.value) })}
              />
            </label>

            <button
              type="button"
              className={`pin-btn ${pin.alwaysOnTop ? 'is-active' : ''}`}
              title={pin.alwaysOnTop ? '取消置顶' : '窗口置顶'}
              aria-label={pin.alwaysOnTop ? '取消置顶' : '窗口置顶'}
              onClick={() => patchPin({ alwaysOnTop: !pin.alwaysOnTop })}
            >
              {pin.alwaysOnTop ? <Pin size={13} /> : <PinOff size={13} />}
            </button>

            <button
              type="button"
              className={`pin-btn ${copiedCard ? 'is-active' : ''}`}
              title={pin.kind === 'image' ? '复制图片' : '复制全文'}
              aria-label={pin.kind === 'image' ? '复制图片' : '复制全文'}
              onClick={() => void handleCopyCard()}
            >
              {copiedCard ? <Check size={13} /> : <Copy size={13} />}
            </button>

            <button
              type="button"
              className="pin-btn pin-btn-ghost"
              title="启用鼠标穿透对照模式"
              aria-label="穿透对照"
              onClick={() => patchPin({ clickThrough: true })}
            >
              <MousePointerClick size={13} />
              <span>穿透对照</span>
            </button>

            <button
              type="button"
              className="pin-btn pin-btn-close"
              title="关闭（Esc）"
              aria-label="关闭"
              onClick={() => void window.floatpad.closePinCard(pinId)}
            >
              <X size={14} />
            </button>
          </div>
        </header>
      ) : (
        <button
          type="button"
          className={`pin-unlock-capsule ${unlockHover ? 'is-unlocking' : ''}`}
          aria-label="穿透中，悬停或点击解锁"
          onMouseEnter={handleUnlockEnter}
          onMouseLeave={handleUnlockLeave}
          onClick={handleUnlockClick}
        >
          <span className="pin-unlock-icon-wrap" aria-hidden="true">
            <svg className="pin-unlock-ring" viewBox="0 0 18 18" width="18" height="18">
              <circle
                className="pin-unlock-ring-bg"
                cx="9"
                cy="9"
                r={RING_RADIUS}
                strokeWidth="2"
                fill="none"
              />
              <circle
                className="pin-unlock-ring-fg"
                cx="9"
                cy="9"
                r={RING_RADIUS}
                strokeWidth="2"
                fill="none"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={unlockHover ? 0 : RING_CIRCUMFERENCE}
                style={{
                  transitionDuration: unlockHover ? `${UNLOCK_HOLD_MS}ms` : '140ms'
                }}
              />
            </svg>
            <Lock size={9} strokeWidth={2.4} className="pin-unlock-lock" />
          </span>
          <span className="pin-unlock-label">穿透中 · 悬停或点击解锁</span>
        </button>
      )}

      <main className="pin-content">
        {pin.kind === 'image' ? (
          <div
            className="pin-image-stage"
            onWheel={handleWheelZoom}
            onPointerDown={handleImagePointerDown}
            onPointerMove={handleImagePointerMove}
            onPointerUp={handleImagePointerEnd}
            onPointerCancel={handleImagePointerEnd}
            onDoubleClick={handleResetView}
          >
            {pin.mediaUrl && !imageError ? (
              <img
                src={pin.mediaUrl}
                alt={pin.title}
                draggable={false}
                className="pin-image"
                style={{
                  transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${zoom})`
                }}
                onError={() => setImageError(true)}
              />
            ) : (
              <div className="pin-empty-state">图片加载失败</div>
            )}

            {!pin.clickThrough && showZoomBadge && (
              <div className="pin-zoom-badge">{Math.round(zoom * 100)}%</div>
            )}
          </div>
        ) : (
          <div className="pin-note-scroll" onClick={handleNoteClick}>
            <div
              ref={noteBodyRef}
              className="pin-note-body"
              dangerouslySetInnerHTML={{ __html: parsedMarkdown?.html ?? '' }}
            />
          </div>
        )}
      </main>
    </div>
  )
}
