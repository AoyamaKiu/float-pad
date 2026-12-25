import { markdown } from '@codemirror/lang-markdown'
import { HighlightStyle, bracketMatching, foldGutter, foldKeymap, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import type { Extension } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import type { ColorScheme } from '@shared/types'

export const lightHighlightStyle = HighlightStyle.define([
  { tag: tags.heading1, fontWeight: '700', fontSize: '1.22em', color: '#0f172a' },
  { tag: tags.heading2, fontWeight: '700', fontSize: '1.14em', color: '#1e293b' },
  { tag: [tags.heading3, tags.heading4, tags.heading5, tags.heading6], fontWeight: '700', color: '#1e293b' },
  { tag: tags.strong, fontWeight: '700', color: '#0f172a' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through', opacity: '0.68' },
  { tag: [tags.link, tags.url], color: '#2563eb' },
  { tag: tags.monospace, fontFamily: "'Cascadia Mono', 'JetBrains Mono', Consolas, monospace", color: '#0f766e' },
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
  { tag: tags.monospace, fontFamily: "'Cascadia Mono', 'JetBrains Mono', Consolas, monospace", color: '#5eead4' },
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
 * Smart Enter continuation for Markdown lists, task items (`- [ ] `), ordered lists, and blockquotes.
 * Pressing Enter on an empty list item exits the list cleanly.
 */
function handleMarkdownEnter(view: EditorView): boolean {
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

export function createIdeExtensions(ideMode: boolean, colorScheme: ColorScheme): Extension {
  if (!ideMode) {
    return []
  }

  return [
    markdown({ codeLanguages: languages }),
    syntaxHighlighting(colorScheme === 'dark' ? darkHighlightStyle : lightHighlightStyle),
    bracketMatching(),
    foldGutter(),
    keymap.of([
      { key: 'Enter', run: handleMarkdownEnter },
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

export interface IdeQuickInsertItem {
  id: string
  label: string
  title: string
  snippet: string
  cursorOffset?: number
}

export const IDE_QUICK_INSERTS: IdeQuickInsertItem[] = [
  { id: 'h1', label: 'H1', title: '一级标题', snippet: '# ' },
  { id: 'h2', label: 'H2', title: '二级标题', snippet: '## ' },
  { id: 'task', label: '待办', title: '插入待办事项', snippet: '- [ ] ' },
  {
    id: 'code',
    label: '代码块',
    title: '插入代码块',
    snippet: '```ts\n\n```',
    cursorOffset: 6
  },
  {
    id: 'math',
    label: '公式 $$',
    title: '插入 LaTeX 公式块',
    snippet: '$$\nE = mc^2\n$$',
    cursorOffset: 3
  },
  {
    id: 'mermaid',
    label: '流程图',
    title: '插入 Mermaid 流程图',
    snippet: '```mermaid\nflowchart LR\n  A[输入] --> B[整理] --> C[钉出]\n```'
  },
  {
    id: 'table',
    label: '表格',
    title: '插入 Markdown 表格',
    snippet: '| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |'
  }
]
