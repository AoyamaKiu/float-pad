import { describe, expect, it } from 'vitest'
import {
  applyTextCleanAction,
  collapseBlankLines,
  countTextStats,
  extractReferencedMediaIds,
  mergePdfLines,
  stripMarkdownToPlain,
  trimTrailingSpaces
} from '@shared/text-cleaners'

describe('trimTrailingSpaces', () => {
  it('removes trailing spaces and tabs per line and normalizes CRLF', () => {
    expect(trimTrailingSpaces('hello   \r\nworld\t \nline\u00a0 ')).toBe('hello\nworld\nline')
  })
})

describe('collapseBlankLines', () => {
  it('collapses multiple consecutive blank lines to a single blank line', () => {
    expect(collapseBlankLines('\n\nfirst\n\n\n\nsecond\n  \n\nthird\n\n')).toBe(
      'first\n\nsecond\n\nthird'
    )
  })
})

describe('mergePdfLines', () => {
  it('merges wrapped English and CJK lines while preserving paragraphs and structures', () => {
    const input = [
      '# Heading',
      'This is a broken',
      'English inter-',
      'face sentence.',
      '',
      '这是一段被硬换行',
      '切断的中文段落。',
      '',
      '- item one',
      '- item two',
      '',
      '```ts',
      'const a = 1',
      'const b = 2',
      '```'
    ].join('\n')

    expect(mergePdfLines(input)).toBe(
      [
        '# Heading',
        'This is a broken English interface sentence.',
        '',
        '这是一段被硬换行切断的中文段落。',
        '',
        '- item one',
        '- item two',
        '',
        '```ts',
        'const a = 1',
        'const b = 2',
        '```'
      ].join('\n')
    )
  })
})

describe('stripMarkdownToPlain', () => {
  it('strips FloatPad media embeds and Markdown syntax cleanly', () => {
    const input = [
      '# Title',
      '',
      '![screenshot](floatpad://media/abc-123)',
      '',
      'Hello **bold** and *italic* with `code` and [FloatPad](https://example.com).',
      '- [x] done item',
      '1. ordered item',
      '> quoted text',
      '~~old~~'
    ].join('\n')

    expect(stripMarkdownToPlain(input)).toBe(
      [
        'Title',
        '',
        'Hello bold and italic with code and FloatPad.',
        'done item',
        'ordered item',
        'quoted text',
        'old'
      ].join('\n')
    )
  })

  it('keeps content inside fenced code blocks without backtick fences', () => {
    const input = '```js\nconsole.log(1)\n```'
    expect(stripMarkdownToPlain(input)).toBe('console.log(1)')
  })
})

describe('applyTextCleanAction', () => {
  it('dispatches all TextCleanAction values', () => {
    expect(applyTextCleanAction('a  \nb\t', 'trim-trailing-spaces')).toBe('a\nb')
    expect(applyTextCleanAction('a\n\n\nb', 'collapse-blank-lines')).toBe('a\n\nb')
    expect(applyTextCleanAction('foo\nbar', 'merge-pdf-lines')).toBe('foo bar')
    expect(applyTextCleanAction('**hi**', 'strip-markdown')).toBe('hi')
  })
})

describe('extractReferencedMediaIds', () => {
  it('extracts unique media IDs referenced via floatpad://media/<id>', () => {
    const md = [
      '![](floatpad://media/img_01)',
      '![alt](floatpad://media/img-02.png)',
      'dup ![alt2](floatpad://media/img_01)',
      'preset ![p](floatpad://preset/kiu/kiu_peek.webp)',
      'external ![e](https://example.com/a.png)'
    ].join('\n')

    expect(extractReferencedMediaIds(md)).toEqual(['img_01', 'img-02.png'])
  })

  it('returns an empty list when no floatpad media is referenced', () => {
    expect(extractReferencedMediaIds('plain text only')).toEqual([])
  })
})

describe('countTextStats', () => {
  it('counts empty text accurately', () => {
    expect(countTextStats('')).toEqual({
      chars: 0,
      charsNoSpaces: 0,
      words: 0,
      lines: 0
    })
  })

  it('counts mixed CJK and Latin text accurately', () => {
    expect(countTextStats('你好 FloatPad\n世界 2026')).toEqual({
      chars: 19,
      charsNoSpaces: 16,
      words: 6,
      lines: 2
    })
  })
})
