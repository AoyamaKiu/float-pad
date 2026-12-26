import { acceptCompletion, closeBrackets, closeBracketsKeymap, completionStatus } from '@codemirror/autocomplete'
import { deleteLine, moveLineDown, moveLineUp } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import {
  HighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
  syntaxHighlighting
} from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { openSearchPanel, selectNextOccurrence } from '@codemirror/search'
import { EditorSelection, EditorState, Prec, type Extension } from '@codemirror/state'
import {
  EditorView,
  crosshairCursor,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  rectangularSelection
} from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { ColorScheme } from '@shared/types'
import { createIdeAutocompletion } from './ide-completions'

export const lightHighlightStyle = HighlightStyle.define([
  { tag: tags.heading1, fontWeight: '700', fontSize: '1.22em', color: '#0f172a' },
  { tag: tags.heading2, fontWeight: '700', fontSize: '1.14em', color: '#1e293b' },
  { tag: [tags.heading3, tags.heading4, tags.heading5, tags.heading6], fontWeight: '700', color: '#1e293b' },
  { tag: tags.strong, fontWeight: '700', color: '#0f172a' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through', opacity: '0.68' },
  { tag: [tags.link, tags.url], color: '#2563eb' },
  { tag: tags.monospace, fontFamily: "var(--fp-font-mono, 'Cascadia Mono', 'JetBrains Mono', Consolas, monospace)", color: '#0f766e' },
  { tag: tags.quote, color: '#475569', fontStyle: 'italic' },
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: '#7c3aed', fontWeight: '600' },
  { tag: [tags.string, tags.special(tags.string)], color: '#059669' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: '#d97706' },
  { tag: [tags.comment, tags.meta, tags.processingInstruction], color: '#64748b', fontStyle: 'italic' },
  { tag: [tags.variableName, tags.propertyName], color: '#0369a1' },
  { tag: [tags.function(tags.variableName), tags.labelName], color: '#2563eb' },
  { tag: [tags.typeName, tags.className, tags.tagName], color: '#be185d' },
  { tag: [tags.punctuation, tags.list], color: '#64748b' }
])

export const darkHighlightStyle = HighlightStyle.define([
  { tag: tags.heading1, fontWeight: '700', fontSize: '1.22em', color: '#f8fafc' },
  { tag: tags.heading2, fontWeight: '700', fontSize: '1.14em', color: '#f1f5f9' },
  { tag: [tags.heading3, tags.heading4, tags.heading5, tags.heading6], fontWeight: '700', color: '#e2e8f0' },
  { tag: tags.strong, fontWeight: '700', color: '#f8fafc' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through', opacity: '0.62' },
  { tag: [tags.link, tags.url], color: '#60a5fa' },
  { tag: tags.monospace, fontFamily: "var(--fp-font-mono, 'Cascadia Mono', 'JetBrains Mono', Consolas, monospace)", color: '#5eead4' },
  { tag: tags.quote, color: '#94a3b8', fontStyle: 'italic' },
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: '#c4b5fd', fontWeight: '600' },
  { tag: [tags.string, tags.special(tags.string)], color: '#6ee7b7' },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: '#fcd34d' },
  { tag: [tags.comment, tags.meta, tags.processingInstruction], color: '#94a3b8', fontStyle: 'italic' },
  { tag: [tags.variableName, tags.propertyName], color: '#7dd3fc' },
  { tag: [tags.function(tags.variableName), tags.labelName], color: '#93c5fd' },
  { tag: [tags.typeName, tags.className, tags.tagName], color: '#f9a8d4' },
  { tag: [tags.punctuation, tags.list], color: '#94a3b8' }
])

/**
 * Multi-cursor-aware inline wrapper toggle (e.g. `**`, `*`, `~~`, `` ` ``, `$`).
 */
export function toggleInlineMarker(marker: string): (view: EditorView) => boolean {
  const mLen = marker.length
  return (view: EditorView): boolean => {
    const tr = view.state.changeByRange((range) => {
      const selected = view.state.sliceDoc(range.from, range.to)

      // Case 1: Selected text itself starts and ends with the marker
      if (
        !range.empty &&
        selected.length >= mLen * 2 &&
        selected.startsWith(marker) &&
        selected.endsWith(marker)
      ) {
        const inner = selected.slice(mLen, selected.length - mLen)
        return {
          changes: { from: range.from, to: range.to, insert: inner },
          range: EditorSelection.range(range.from, range.from + inner.length)
        }
      }

      // Case 2: Marker immediately wraps the range outside
      const before = range.from >= mLen ? view.state.sliceDoc(range.from - mLen, range.from) : ''
      const after =
        range.to + mLen <= view.state.doc.length
          ? view.state.sliceDoc(range.to, range.to + mLen)
          : ''
      if (before === marker && after === marker) {
        return {
          changes: [
            { from: range.from - mLen, to: range.from, insert: '' },
            { from: range.to, to: range.to + mLen, insert: '' }
          ],
          range: EditorSelection.range(range.from - mLen, range.to - mLen)
        }
      }

      // Case 3: Wrap selection (or insert empty marker pair)
      const insert = `${marker}${selected}${marker}`
      return {
        changes: { from: range.from, to: range.to, insert },
        range: EditorSelection.range(range.from + mLen, range.from + mLen + selected.length)
      }
    })

    view.dispatch(tr, { scrollIntoView: true, userEvent: 'input.format' })
    return true
  }
}

/**
 * Toggle inline `$...$` or block `$$\n...\n$$` math formula.
 */
function toggleMathShortcut(view: EditorView): boolean {
  const { state } = view
  const sel = state.selection.main
  const selected = sel.empty ? '' : state.sliceDoc(sel.from, sel.to)

  if (selected.includes('\n')) {
    const trimmed = selected.trim()
    if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4) {
      const inner = trimmed.slice(2, trimmed.length - 2).replace(/^\n|\n$/g, '')
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert: inner },
        selection: { anchor: sel.from, head: sel.from + inner.length }
      })
    } else {
      const insert = `$$\n${selected}\n$$`
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert },
        selection: { anchor: sel.from + 3, head: sel.from + 3 + selected.length }
      })
    }
    return true
  }

  if (sel.empty) {
    const line = state.doc.lineAt(sel.head)
    if (!line.text.trim()) {
      const insert = '$$\n\n$$'
      view.dispatch({
        changes: { from: sel.from, to: sel.to, insert },
        selection: { anchor: sel.from + 3 }
      })
      return true
    }
  }

  return toggleInlineMarker('$')(view)
}

/**
 * Smart link wrap/insert (`Mod-k`).
 */
function insertOrWrapLink(view: EditorView): boolean {
  const { state } = view
  const sel = state.selection.main
  const selected = sel.empty ? '' : state.sliceDoc(sel.from, sel.to)

  if (/^https?:\/\/\S+$/i.test(selected.trim())) {
    const label = '链接文本'
    const insert = `[${label}](${selected.trim()})`
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert },
      selection: { anchor: sel.from + 1, head: sel.from + 1 + label.length }
    })
    return true
  }

  if (!sel.empty) {
    const placeholderUrl = 'https://'
    const insert = `[${selected}](${placeholderUrl})`
    const urlStart = sel.from + selected.length + 3
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert },
      selection: { anchor: urlStart, head: urlStart + placeholderUrl.length }
    })
    return true
  }

  const label = '链接文本'
  const url = 'url'
  const insert = `[${label}](${url})`
  view.dispatch({
    changes: { from: sel.from, to: sel.to, insert },
    selection: { anchor: sel.from + 1, head: sel.from + 1 + label.length }
  })
  return true
}

/**
 * Opens CodeMirror search panel and moves focus straight to the Replace input (`Mod-h`).
 */
export function openReplacePanel(view: EditorView): boolean {
  openSearchPanel(view)
  window.requestAnimationFrame(() => {
    const replaceInput = view.dom.querySelector<HTMLInputElement>('.cm-search input[name="replace"]')
    if (replaceInput) {
      replaceInput.focus()
      replaceInput.select()
    }
  })
  return true
}

/**
 * Smart wrap-on-type for Markdown delimiters when text is selected (`*`, `~`, `` ` ``, `$`).
 * Brackets and quotes (`()`, `[]`, `{}`, `""`, `''`) are handled by `closeBrackets()`.
 */
const SMART_WRAP_CHARS = new Set(['*', '~', '`', '$'])

const smartWrapSelectionHandler = EditorView.inputHandler.of((view, from, to, text) => {
  if (from === to || text.length !== 1 || !SMART_WRAP_CHARS.has(text)) {
    return false
  }
  const hasSelection = view.state.selection.ranges.some((r) => !r.empty)
  if (!hasSelection) {
    return false
  }

  const tr = view.state.changeByRange((range) => {
    if (range.empty) {
      return {
        changes: { from: range.from, to: range.to, insert: text },
        range: EditorSelection.cursor(range.from + 1)
      }
    }
    const inner = view.state.sliceDoc(range.from, range.to)
    const wrapped = `${text}${inner}${text}`
    return {
      changes: { from: range.from, to: range.to, insert: wrapped },
      range: EditorSelection.range(range.from + 1, range.from + 1 + inner.length)
    }
  })

  view.dispatch(tr, { scrollIntoView: true, userEvent: 'input.type' })
  return true
})

/**
 * Smart Enter continuation for Markdown lists, task items (`- [ ] `), ordered lists, and blockquotes.
 * Pressing Enter on an empty list item exits the list cleanly.
 */
function handleMarkdownEnter(view: EditorView): boolean {
  if (completionStatus(view.state) === 'active') {
    return false
  }

  const { state } = view
  const sel = state.selection.main
  if (!sel.empty) return false

  const line = state.doc.lineAt(sel.head)
  const beforeCursor = line.text.slice(0, sel.head - line.from)

  // Task list item: "  - [ ] text" or "  - [x] "
  const taskMatch = /^([ \t]*)([-*+])[ \t]+\[[ xX]\][ \t]+(.*)$/.exec(beforeCursor)
  if (taskMatch) {
    const [, indent, bullet, rest] = taskMatch
    if (!rest.trim() && sel.head === line.to) {
      view.dispatch({ changes: { from: line.from, to: line.to, insert: '' } })
      return true
    }
    const insert = `\n${indent}${bullet} [ ] `
    view.dispatch({
      changes: { from: sel.head, to: sel.head, insert },
      selection: { anchor: sel.head + insert.length }
    })
    return true
  }

  // Unordered list item: "  - text"
  const ulMatch = /^([ \t]*)([-*+])[ \t]+(.*)$/.exec(beforeCursor)
  if (ulMatch) {
    const [, indent, bullet, rest] = ulMatch
    if (!rest.trim() && sel.head === line.to) {
      view.dispatch({ changes: { from: line.from, to: line.to, insert: '' } })
      return true
    }
    const insert = `\n${indent}${bullet} `
    view.dispatch({
      changes: { from: sel.head, to: sel.head, insert },
      selection: { anchor: sel.head + insert.length }
    })
    return true
  }

  // Ordered list item: "  1. text"
  const olMatch = /^([ \t]*)(\d+)([.)])[ \t]+(.*)$/.exec(beforeCursor)
  if (olMatch) {
    const [, indent, numStr, punct, rest] = olMatch
    if (!rest.trim() && sel.head === line.to) {
      view.dispatch({ changes: { from: line.from, to: line.to, insert: '' } })
      return true
    }
    const nextNum = Number(numStr) + 1
    const insert = `\n${indent}${nextNum}${punct} `
    view.dispatch({
      changes: { from: sel.head, to: sel.head, insert },
      selection: { anchor: sel.head + insert.length }
    })
    return true
  }

  // Blockquote: "  > text"
  const bqMatch = /^([ \t]*>[ \t]?)(.*)$/.exec(beforeCursor)
  if (bqMatch) {
    const [, prefix, rest] = bqMatch
    if (!rest.trim() && sel.head === line.to) {
      view.dispatch({ changes: { from: line.from, to: line.to, insert: '' } })
      return true
    }
    const insert = `\n${prefix}`
    view.dispatch({
      changes: { from: sel.head, to: sel.head, insert },
      selection: { anchor: sel.head + insert.length }
    })
    return true
  }

  return false
}

export function createLineNumbersExtension(enabled: boolean): Extension {
  if (!enabled) return []
  return [lineNumbers(), highlightActiveLineGutter()]
}

export function createIdeExtensions(
  ideMode: boolean,
  colorScheme: ColorScheme,
  enabledExtensions?: readonly string[]
): Extension {
  if (!ideMode) {
    return []
  }

  return [
    markdown({ codeLanguages: languages }),
    syntaxHighlighting(colorScheme === 'dark' ? darkHighlightStyle : lightHighlightStyle),
    bracketMatching(),
    smartWrapSelectionHandler,
    closeBrackets(),
    foldGutter(),
    highlightActiveLine(),
    EditorState.allowMultipleSelections.of(true),
    drawSelection(),
    rectangularSelection(),
    crosshairCursor(),
    createIdeAutocompletion(enabledExtensions),
    Prec.high(
      keymap.of([
        { key: 'Mod-b', preventDefault: true, run: toggleInlineMarker('**') },
        { key: 'Mod-i', preventDefault: true, run: toggleInlineMarker('*') },
        { key: 'Mod-Shift-s', preventDefault: true, run: toggleInlineMarker('~~') },
        { key: 'Mod-k', preventDefault: true, run: insertOrWrapLink },
        { key: 'Mod-`', preventDefault: true, run: toggleInlineMarker('`') },
        { key: 'Mod-Shift-m', preventDefault: true, run: toggleMathShortcut },
        { key: 'Alt-ArrowUp', preventDefault: true, run: moveLineUp },
        { key: 'Alt-ArrowDown', preventDefault: true, run: moveLineDown },
        { key: 'Mod-Shift-k', preventDefault: true, run: deleteLine },
        { key: 'Mod-d', preventDefault: true, run: selectNextOccurrence },
        { key: 'Tab', run: acceptCompletion }
      ])
    ),
    keymap.of([
      { key: 'Enter', run: handleMarkdownEnter },
      ...closeBracketsKeymap,
      ...foldKeymap
    ])
  ]
}

export function createEditorThemeExtension(colorScheme: ColorScheme, fontSize: number): Extension {
  const safeSize = Math.min(28, Math.max(11, Math.round(fontSize)))
  return EditorView.theme(
    {
      '&': {
        backgroundColor: 'transparent',
        color: 'var(--fp-text, inherit)',
        fontSize: `${safeSize}px`
      },
      '.cm-scroller': {
        fontSize: `${safeSize}px`
      },
      '.cm-cursor': {
        borderLeftColor: 'var(--fp-accent, #3b82f6)'
      }
    },
    { dark: colorScheme === 'dark' }
  )
}
