import { describe, expect, it } from 'vitest'
import { EditorState } from '@codemirror/state'
import { CompletionContext } from '@codemirror/autocomplete'
import {
  BUILTIN_EDITOR_EXTENSIONS,
  DEFAULT_ENABLED_EXTENSION_IDS,
  MHCHEM_LATEX_TEMPLATES,
  MHCHEM_SLASH_TEMPLATES,
  ensureKatexExtensionsLoaded,
  getEnabledLatexCompletions,
  getEnabledSlashCompletions,
  hasMhchemSyntax,
  isExtensionEnabled
} from '../src/renderer/main/editor/extensions/registry'
import {
  FORMULA_TEMPLATES,
  LATEX_SNIPPET_TEMPLATES,
  MATH_SLASH_TEMPLATES,
  MERMAID_TEMPLATES,
  createLatexCompletionSource,
  createSlashCompletionSource
} from '../src/renderer/main/editor/ide-completions'

const CJK_RE = /[\u4e00-\u9fff]/
const NON_EMPTY_SLOT_RE = /#\{[^}]+\}/

function runCompletionAtEnd(
  source: ReturnType<typeof createLatexCompletionSource>,
  doc: string,
  explicit = false
) {
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.length }
  })
  const ctx = new CompletionContext(state, doc.length, explicit)
  return source(ctx)
}

describe('empty LaTeX & math templates (#7)', () => {
  it('uses only empty #{} slots with zero Chinese or example text in LATEX_SNIPPET_TEMPLATES', () => {
    expect(LATEX_SNIPPET_TEMPLATES.length).toBeGreaterThanOrEqual(20)
    for (const spec of LATEX_SNIPPET_TEMPLATES) {
      expect(spec.template, `${spec.label} should not contain CJK placeholders`).not.toMatch(CJK_RE)
      expect(
        spec.template,
        `${spec.label} should only use empty #{} placeholders`
      ).not.toMatch(NON_EMPTY_SLOT_RE)
      expect(spec.detail.length, `${spec.label} should keep descriptive detail`).toBeGreaterThan(0)
    }

    const byLabel = new Map(LATEX_SNIPPET_TEMPLATES.map((item) => [item.label, item.template]))
    expect(byLabel.get('\\frac')).toBe('\\frac{#{}}{#{}}')
    expect(byLabel.get('\\sqrt')).toBe('\\sqrt{#{}}')
    expect(byLabel.get('\\cases')).toBe('\\begin{cases}\n  #{}, & #{} \\\\\n  #{}, & #{}\n\\end{cases}')
    expect(byLabel.get('\\aligned')).toBe('\\begin{aligned}\n  #{} &= #{} \\\\\n  &= #{}\n\\end{aligned}')
    expect(byLabel.get('\\bmatrix')).toBe('\\begin{bmatrix}\n  #{} & #{} \\\\\n  #{} & #{}\n\\end{bmatrix}')
    expect(byLabel.get('\\begin')).toBe('\\begin{#{}}\n  #{}\n\\end{#{}}')
  })

  it('uses clean empty templates for FORMULA_TEMPLATES and keeps cursor inside valid bounds', () => {
    const forbidden = ['E = mc^2', '条件1', '条件2', 'a & b', 'c & d', 'f(x)', '公式内容']
    for (const tpl of FORMULA_TEMPLATES) {
      expect(tpl.snippet, `${tpl.id} should not contain CJK placeholders`).not.toMatch(CJK_RE)
      for (const word of forbidden) {
        expect(tpl.snippet, `${tpl.id} should not contain "${word}"`).not.toContain(word)
      }
      if (tpl.cursorOffset !== undefined) {
        expect(tpl.cursorOffset).toBeGreaterThanOrEqual(0)
        expect(tpl.cursorOffset).toBeLessThanOrEqual(tpl.snippet.length)
      }
    }
    expect(FORMULA_TEMPLATES.find((t) => t.id === 'block')?.snippet).toBe('$$\n\n$$')
    expect(FORMULA_TEMPLATES.find((t) => t.id === 'block')?.cursorOffset).toBe(3)
  })

  it('uses only empty #{} slots in MATH_SLASH_TEMPLATES', () => {
    const labels = MATH_SLASH_TEMPLATES.map((t) => t.label)
    expect(labels).toEqual(expect.arrayContaining(['/math', '/inline-math', '/cases', '/aligned', '/matrix']))
    for (const spec of MATH_SLASH_TEMPLATES) {
      expect(spec.template, `${spec.label} should not contain CJK placeholders`).not.toMatch(CJK_RE)
      expect(spec.template, `${spec.label} should only use empty #{} placeholders`).not.toMatch(
        NON_EMPTY_SLOT_RE
      )
    }
  })

  it('preserves Mermaid diagram templates and non-math slash blocks', () => {
    expect(MERMAID_TEMPLATES.length).toBe(5)
    expect(MERMAID_TEMPLATES[0].snippet).toContain('flowchart LR')

    const slashResult = runCompletionAtEnd(createSlashCompletionSource([]), '/')
    expect(slashResult).not.toBeNull()
    const labels = slashResult!.options.map((o) => o.label)
    expect(labels).toEqual(
      expect.arrayContaining(['/flowchart', '/sequence', '/mindmap', '/gantt', '/class', '/table', '/h1', '/todo'])
    )
  })
})

describe('editor extension registry & mhchem (#9)', () => {
  it('registers mhchem as a builtin math extension enabled by default', () => {
    const mhchem = BUILTIN_EDITOR_EXTENSIONS.find((ext) => ext.id === 'mhchem')
    expect(mhchem).toEqual({
      id: 'mhchem',
      name: 'mhchem 化学与单位',
      description: '支持 LaTeX 化学方程式 \\ce{...} 与物理量单位 \\pu{...} 渲染及空模板补全',
      category: 'math',
      defaultEnabled: true,
      status: 'builtin'
    })
    expect(DEFAULT_ENABLED_EXTENSION_IDS).toContain('mhchem')
    expect(isExtensionEnabled(undefined, 'mhchem')).toBe(true)
    expect(isExtensionEnabled([], 'mhchem')).toBe(false)
  })

  it('provides clean empty mhchem templates for \\ce, \\pu, and /chem', () => {
    const latexMap = new Map(MHCHEM_LATEX_TEMPLATES.map((t) => [t.label, t.template]))
    expect(latexMap.get('\\ce')).toBe('\\ce{#{}}')
    expect(latexMap.get('\\pu')).toBe('\\pu{#{}}')

    const slashMap = new Map(MHCHEM_SLASH_TEMPLATES.map((t) => [t.label, t.template]))
    expect(slashMap.get('/chem')).toBe('$$\n\\ce{#{}}\n$$')
  })

  it('dynamically includes or excludes mhchem completions based on enabledExtensions', () => {
    const enabledLatexLabels = getEnabledLatexCompletions(['mhchem']).map((c) => c.label)
    const disabledLatexLabels = getEnabledLatexCompletions([]).map((c) => c.label)
    expect(enabledLatexLabels).toEqual(expect.arrayContaining(['\\ce', '\\pu']))
    expect(disabledLatexLabels).not.toContain('\\ce')
    expect(disabledLatexLabels).not.toContain('\\pu')

    const enabledSlashLabels = getEnabledSlashCompletions(['mhchem']).map((c) => c.label)
    const disabledSlashLabels = getEnabledSlashCompletions([]).map((c) => c.label)
    expect(enabledSlashLabels).toContain('/chem')
    expect(disabledSlashLabels).not.toContain('/chem')

    // End-to-end completion source checks
    const latexOn = runCompletionAtEnd(createLatexCompletionSource(['mhchem']), '\\c')
    const latexOff = runCompletionAtEnd(createLatexCompletionSource([]), '\\c')
    expect(latexOn?.options.map((o) => o.label)).toEqual(expect.arrayContaining(['\\ce', '\\pu']))
    expect(latexOff?.options.map((o) => o.label)).not.toContain('\\ce')
    expect(latexOff?.options.map((o) => o.label)).not.toContain('\\pu')

    const slashOn = runCompletionAtEnd(createSlashCompletionSource(['mhchem']), '/ch')
    const slashOff = runCompletionAtEnd(createSlashCompletionSource([]), '/ch')
    expect(slashOn?.options.map((o) => o.label)).toContain('/chem')
    expect(slashOff?.options.map((o) => o.label)).not.toContain('/chem')
  })

  it('detects \\ce and \\pu accurately without false positives on regular LaTeX commands', () => {
    expect(hasMhchemSyntax('$\\ce{H2O}$')).toBe(true)
    expect(hasMhchemSyntax('$$\\ce{2H2 + O2 -> 2H2O}$$')).toBe(true)
    expect(hasMhchemSyntax('$\\pu{9.8 m/s^2}$')).toBe(true)
    expect(hasMhchemSyntax('$\\frac{a}{b} + \\cdots + \\centerdot$')).toBe(false)
    expect(hasMhchemSyntax('plain text')).toBe(false)
  })

  it('loads katex/contrib/mhchem on demand so \\ce and \\pu render cleanly', async () => {
    const katex = (await import('katex')).default
    await ensureKatexExtensionsLoaded([], '$\\ce{H2O}$')
    expect(() => katex.renderToString('\\ce{H2O}', { throwOnError: true })).toThrow()

    await ensureKatexExtensionsLoaded(['mhchem'], '$\\ce{2H2 + O2 -> 2H2O}$')
    const ceHtml = katex.renderToString('\\ce{2H2 + O2 -> 2H2O}', { throwOnError: true })
    const puHtml = katex.renderToString('\\pu{9.8 m/s^2}', { throwOnError: true })
    expect(ceHtml).toContain('katex')
    expect(puHtml).toContain('katex')
  })
})
