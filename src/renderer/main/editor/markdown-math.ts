import type MarkdownIt from 'markdown-it'

interface StateLike {
  src: string
  pos: number
  posMax: number
  pending: string
  push: (type: string, tag: string, nesting: number) => {
    content: string
    markup: string
    map?: [number, number]
  }
  line: number
  bMarks: number[]
  tShift: number[]
  eMarks: number[]
  parentType: string
  lineMax: number
}

function isEscaped(src: string, pos: number): boolean {
  let backslashes = 0
  let i = pos - 1
  while (i >= 0 && src.charCodeAt(i) === 0x5c /* \ */) {
    backslashes += 1
    i -= 1
  }
  return backslashes % 2 === 1
}

function mathInlineRule(state: StateLike, silent: boolean): boolean {
  const start = state.pos
  if (state.src.charCodeAt(start) !== 0x24 /* $ */) return false
  if (isEscaped(state.src, start)) return false

  // Ignore $$ inside inline rule (block rule handles display math, or treat inline $$...$$)
  const isDouble = state.src.charCodeAt(start + 1) === 0x24
  const delimiter = isDouble ? '$$' : '$'
  const contentStart = start + delimiter.length

  if (!isDouble) {
    if (contentStart >= state.posMax) return false
    const firstChar = state.src.charCodeAt(contentStart)
    // Inline $...$ should not open with whitespace
    if (firstChar === 0x20 || firstChar === 0x09 || firstChar === 0x0a) return false
  }

  let match = contentStart
  while ((match = state.src.indexOf(delimiter, match)) !== -1) {
    if (match >= state.posMax) return false
    if (!isEscaped(state.src, match)) {
      if (!isDouble) {
        const prevChar = state.src.charCodeAt(match - 1)
        const nextChar = state.src.charCodeAt(match + 1)
        // Closing single $ should not be preceded by whitespace or followed by digit (avoids "$5 and $10")
        if (prevChar === 0x20 || prevChar === 0x09 || prevChar === 0x0a) {
          match += 1
          continue
        }
        if (nextChar >= 0x30 && nextChar <= 0x39) {
          match += 1
          continue
        }
      }
      break
    }
    match += 1
  }

  if (match === -1 || match === contentStart) return false

  const raw = state.src.slice(contentStart, match)
  if (!raw.trim()) return false

  if (!silent) {
    const token = state.push(isDouble ? 'math_block' : 'math_inline', 'math', 0)
    token.markup = delimiter
    token.content = raw.trim()
  }

  state.pos = match + delimiter.length
  return true
}

function mathBlockRule(state: StateLike, startLine: number, endLine: number, silent: boolean): boolean {
  const startPos = state.bMarks[startLine] + state.tShift[startLine]
  const startMax = state.eMarks[startLine]

  if (startPos + 2 > startMax) return false
  if (state.src.slice(startPos, startPos + 2) !== '$$') return false
  if (isEscaped(state.src, startPos)) return false

  let nextLine = startLine
  let haveEndMarker = false
  let firstLine = state.src.slice(startPos + 2, startMax)
  let lastLine = ''

  if (firstLine.trim().endsWith('$$') && firstLine.trim().length >= 2) {
    firstLine = firstLine.trim().slice(0, -2)
    haveEndMarker = true
  } else {
    while (++nextLine < endLine) {
      const lineStart = state.bMarks[nextLine] + state.tShift[nextLine]
      const lineMax = state.eMarks[nextLine]
      const lineText = state.src.slice(lineStart, lineMax)
      const trimmed = lineText.trim()
      if (trimmed.endsWith('$$')) {
        lastLine = trimmed.slice(0, -2)
        haveEndMarker = true
        break
      }
    }
  }

  if (!haveEndMarker) return false
  if (silent) return true

  const oldParent = state.parentType
  const oldLineMax = state.lineMax
  state.parentType = 'math'
  state.lineMax = nextLine

  const middleLines: string[] = []
  if (firstLine.trim().length > 0) {
    middleLines.push(firstLine)
  }
  if (nextLine > startLine) {
    for (let i = startLine + 1; i < nextLine; i++) {
      middleLines.push(state.src.slice(state.bMarks[i], state.eMarks[i]))
    }
    if (lastLine.trim().length > 0) {
      middleLines.push(lastLine)
    }
  }

  const token = state.push('math_block', 'math', 0)
  token.markup = '$$'
  token.content = middleLines.join('\n').trim()
  token.map = [startLine, nextLine + 1]

  state.parentType = oldParent
  state.lineMax = oldLineMax
  state.line = nextLine + 1
  return true
}

export function floatpadMathPlugin(md: MarkdownIt): void {
  // Cast only at markdown-it's internal rule registration boundary
  md.inline.ruler.after('backticks', 'math_inline', mathInlineRule as never)
  md.block.ruler.after('blockquote', 'math_block', mathBlockRule as never, {
    alt: ['paragraph', 'reference', 'blockquote', 'list']
  })

  md.renderer.rules.math_inline = (tokens, idx) => {
    const raw = tokens[idx].content
    const escaped = md.utils.escapeHtml(raw)
    return `<span class="fp-math-inline" data-math-display="0" data-math-src="${escaped}" title="点击复制 LaTeX 公式"><span class="fp-math-pending">$${escaped}$</span></span>`
  }

  md.renderer.rules.math_block = (tokens, idx) => {
    const raw = tokens[idx].content
    const escaped = md.utils.escapeHtml(raw)
    return `<div class="fp-math-block" data-math-display="1" data-math-src="${escaped}" title="点击复制 LaTeX 公式"><span class="fp-math-pending">$$\n${escaped}\n$$</span></div>`
  }
}

const TASK_LINE_RE = /^([ \t]*(?:[-*+]|\d+[.)])[ \t]+\[)([ xX])(\][ \t]+.*)$/

/**
 * Toggle the Nth (0-indexed) GFM task list checkbox outside fenced code blocks.
 */
export function toggleTaskListItemInMarkdown(content: string, taskIndex: number): string {
  const usesCrlf = content.includes('\r\n')
  const lines = content.replace(/\r\n?/g, '\n').split('\n')
  let inFence = false
  let fenceChar = ''
  let currentIndex = 0

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trimStart()
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed)
    if (fenceMatch) {
      const ch = fenceMatch[1][0]
      if (!inFence) {
        inFence = true
        fenceChar = ch
      } else if (ch === fenceChar) {
        inFence = false
        fenceChar = ''
      }
      continue
    }

    if (inFence) continue

    const match = TASK_LINE_RE.exec(lines[i])
    if (match) {
      if (currentIndex === taskIndex) {
        const nextMark = match[2] === ' ' ? 'x' : ' '
        lines[i] = `${match[1]}${nextMark}${match[3]}`
        break
      }
      currentIndex += 1
    }
  }

  const result = lines.join('\n')
  return usesCrlf ? result.replace(/\n/g, '\r\n') : result
}

export function hasMathSyntax(content: string): boolean {
  return content.includes('$')
}

export function hasMermaidSyntax(content: string): boolean {
  return /```mermaid\b/i.test(content) || /~~~mermaid\b/i.test(content)
}
