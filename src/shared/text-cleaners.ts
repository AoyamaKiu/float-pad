import type { TextCleanAction, TextStats } from './types'

const FLOATPAD_MEDIA_RE = /floatpad:\/\/media\/([A-Za-z0-9._-]+)/g

function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

/**
 * Trim trailing horizontal whitespace on every line while preserving line endings.
 */
export function trimTrailingSpaces(text: string): string {
  return normalizeLineEndings(text)
    .split('\n')
    .map((line) => line.replace(/[ \t\u00a0]+$/g, ''))
    .join('\n')
}

/**
 * Collapse 3+ consecutive newlines (2+ blank lines) into a single blank line.
 */
export function collapseBlankLines(text: string): string {
  return normalizeLineEndings(text)
    .replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, '\n\n')
    .replace(/^\n+/, '')
    .replace(/\n+$/, '')
}

/**
 * Merge hard line breaks typical of copied PDF text while preserving paragraph breaks,
 * fenced code blocks, headings, list items, blockquotes, and horizontal rules.
 */
export function mergePdfLines(text: string): string {
  const lines = normalizeLineEndings(text).split('\n')
  const out: string[] = []
  let inCodeFence = false

  const isStructuralLine = (line: string): boolean => {
    const trimmed = line.trim()
    if (!trimmed) return true
    if (/^(```|~~~)/.test(trimmed)) return true
    if (/^#{1,6}\s+/.test(trimmed)) return true
    if (/^[-*+]\s+/.test(trimmed)) return true
    if (/^\d+[.)]\s+/.test(trimmed)) return true
    if (/^>\s*/.test(trimmed)) return true
    if (/^\|.*\|$/.test(trimmed)) return true
    if (/^([-*_])\1{2,}$/.test(trimmed)) return true
    if (/^!\[.*\]\(.*\)$/.test(trimmed)) return true
    return false
  }

  const isCjkChar = (ch: string): boolean => /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(ch)

  const endsSentence = (line: string): boolean => /[。！？；：.!?;:]["'”’」』）)\]]*$/.test(line.trim())

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (/^(```|~~~)/.test(trimmed)) {
      inCodeFence = !inCodeFence
      out.push(rawLine)
      continue
    }

    if (inCodeFence) {
      out.push(rawLine)
      continue
    }

    if (!trimmed) {
      out.push('')
      continue
    }

    if (out.length === 0) {
      out.push(trimmed)
      continue
    }

    const prev = out[out.length - 1]
    if (!prev || isStructuralLine(prev) || isStructuralLine(trimmed) || endsSentence(prev)) {
      out.push(trimmed)
      continue
    }

    // Rejoin hyphenated English line breaks (e.g. "inter-\nface" -> "interface")
    if (/[A-Za-z]-$/.test(prev) && /^[a-z]/.test(trimmed)) {
      out[out.length - 1] = prev.slice(0, -1) + trimmed
      continue
    }

    const lastChar = prev.charAt(prev.length - 1)
    const firstChar = trimmed.charAt(0)
    const separator = isCjkChar(lastChar) && isCjkChar(firstChar) ? '' : ' '
    out[out.length - 1] = `${prev}${separator}${trimmed}`
  }

  return out.join('\n')
}

/**
 * Strip Markdown syntax and FloatPad image embeds for clean plain-text copying.
 */
export function stripMarkdownToPlain(text: string): string {
  let result = normalizeLineEndings(text)

  // Remove FloatPad image embeds completely (including optional trailing spaces on the same line)
  result = result.replace(/!\[[^\]]*]\(floatpad:\/\/[^)]+\)/g, '')

  // Replace other Markdown images with their alt text (or empty)
  result = result.replace(/!\[([^\]]*)]\([^)]+\)/g, '$1')

  // Replace Markdown links [label](url) with label
  result = result.replace(/\[([^\]]+)]\([^)]+\)/g, '$1')

  // Strip fenced code block markers, keeping code contents
  result = result.replace(/^```[^\n]*\n?/gm, '').replace(/^~~~[^\n]*\n?/gm, '')

  // Strip inline code backticks
  result = result.replace(/`([^`\n]+)`/g, '$1')

  // Strip headings, blockquotes, horizontal rules, and list markers
  result = result
    .replace(/^#{1,6}[ \t]+/gm, '')
    .replace(/^>[ \t]?/gm, '')
    .replace(/^([-*_])\1{2,}[ \t]*$/gm, '')
    .replace(/^[ \t]*[-*+][ \t]+\[[ xX]\][ \t]+/gm, '')
    .replace(/^[ \t]*[-*+][ \t]+/gm, '')
    .replace(/^[ \t]*\d+[.)][ \t]+/gm, '')

  // Strip emphasis/strikethrough/highlight markers
  result = result
    .replace(/\*\*\*([^*\n]+)\*\*\*/g, '$1')
    .replace(/___([^_\n]+)___/g, '$1')
    .replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/~~([^~\n]+)~~/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/(^|\s)_([^_\n]+)_(?=\s|$)/g, '$1$2')

  // Clean up table pipes
  result = result
    .replace(/^\|?[\s:|-]+\|[\s:|-]*$/gm, (line) => (line.includes('-') && !/[A-Za-z0-9\u4e00-\u9fff]/.test(line) ? '' : line))
    .replace(/^[ \t]*\|/gm, '')
    .replace(/\|[ \t]*$/gm, '')
    .replace(/[ \t]*\|[ \t]*/g, '  ')

  return collapseBlankLines(trimTrailingSpaces(result)).trim()
}

/**
 * Apply one of the named text cleaning actions.
 */
export function applyTextCleanAction(text: string, action: TextCleanAction): string {
  switch (action) {
    case 'merge-pdf-lines':
      return mergePdfLines(text)
    case 'collapse-blank-lines':
      return collapseBlankLines(text)
    case 'trim-trailing-spaces':
      return trimTrailingSpaces(text)
    case 'strip-markdown':
      return stripMarkdownToPlain(text)
  }
}

/**
 * Extract unique `floatpad://media/<id>` IDs referenced in Markdown content.
 */
export function extractReferencedMediaIds(content: string): string[] {
  const ids = new Set<string>()
  FLOATPAD_MEDIA_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = FLOATPAD_MEDIA_RE.exec(content)) !== null) {
    if (match[1]) {
      ids.add(match[1])
    }
  }
  return Array.from(ids)
}

/**
 * Count characters, non-space characters, words (Latin words + CJK chars), and lines.
 */
export function countTextStats(text: string): TextStats {
  const normalized = normalizeLineEndings(text)
  const chars = normalized.length
  const charsNoSpaces = normalized.replace(/\s+/g, '').length
  const lines = normalized.length === 0 ? 0 : normalized.split('\n').length

  const cjkMatches = normalized.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g)
  const latinText = normalized.replace(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g, ' ')
  const latinWords = latinText.trim() ? latinText.trim().split(/\s+/).length : 0
  const words = (cjkMatches ? cjkMatches.length : 0) + latinWords

  return { chars, charsNoSpaces, words, lines }
}
