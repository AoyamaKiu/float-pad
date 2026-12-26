import {
  autocompletion,
  snippetCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult
} from '@codemirror/autocomplete'
import type { Extension, Text } from '@codemirror/state'
import {
  DEFAULT_ENABLED_EXTENSION_IDS,
  getEnabledLatexCompletions,
  getEnabledSlashCompletions,
  type SnippetTemplateSpec
} from './extensions/registry'

export interface DiagramTemplate {
  id: string
  command: string
  label: string
  shortLabel: string
  detail: string
  snippet: string
  cursorOffset?: number
}

export interface FormulaTemplate {
  id: string
  label: string
  detail: string
  snippet: string
  cursorOffset?: number
}

export const MERMAID_TEMPLATES: DiagramTemplate[] = [
  {
    id: 'flowchart',
    command: '/flowchart',
    label: '流程图',
    shortLabel: '流程',
    detail: 'Mermaid 流程图 (flowchart LR)',
    snippet: [
      '```mermaid',
      'flowchart LR',
      '  A[输入灵感] --> B{快速整理}',
      '  B -->|公式/图| C[实时预览]',
      '  B -->|片段| D[钉出挂看]',
      '```'
    ].join('\n')
  },
  {
    id: 'sequence',
    command: '/sequence',
    label: '时序图',
    shortLabel: '时序',
    detail: 'Mermaid 时序图 (sequenceDiagram)',
    snippet: [
      '```mermaid',
      'sequenceDiagram',
      '  autonumber',
      '  actor U as 用户',
      '  participant A as FloatPad',
      '  participant S as 存储层',
      '  U->>A: 编辑便签',
      '  A->>S: 保存快照',
      '  S-->>A: 完成同步',
      '  A-->>U: 实时预览更新',
      '```'
    ].join('\n')
  },
  {
    id: 'mindmap',
    command: '/mindmap',
    label: '思维导图',
    shortLabel: '导图',
    detail: 'Mermaid 思维导图 (mindmap)',
    snippet: [
      '```mermaid',
      'mindmap',
      '  root((核心主题))',
      '    要点一',
      '      子项 A',
      '      子项 B',
      '    要点二',
      '      待办清单',
      '      参考资料',
      '```'
    ].join('\n')
  },
  {
    id: 'gantt',
    command: '/gantt',
    label: '甘特图',
    shortLabel: '甘特',
    detail: 'Mermaid 甘特图 (gantt)',
    snippet: [
      '```mermaid',
      'gantt',
      '  title 项目进度计划',
      '  dateFormat YYYY-MM-DD',
      '  section 设计阶段',
      '    需求梳理 :a1, 2025-01-01, 3d',
      '    方案评审 :after a1, 2d',
      '  section 开发阶段',
      '    核心实现 :a2, 2025-01-06, 5d',
      '    验收发布 :after a2, 2d',
      '```'
    ].join('\n')
  },
  {
    id: 'class',
    command: '/class',
    label: '类图',
    shortLabel: '类图',
    detail: 'Mermaid 类图 (classDiagram)',
    snippet: [
      '```mermaid',
      'classDiagram',
      '  class Note {',
      '    +string id',
      '    +string title',
      '    +string content',
      '    +save() void',
      '  }',
      '  class PinCard {',
      '    +string pinId',
      '    +number opacity',
      '    +toggleTop() void',
      '  }',
      '  Note --> PinCard : 钉出挂看',
      '```'
    ].join('\n')
  }
]

export const FORMULA_TEMPLATES: FormulaTemplate[] = [
  {
    id: 'block',
    label: '块级公式',
    detail: '$$ ... $$',
    snippet: '$$\n\n$$',
    cursorOffset: 3
  },
  {
    id: 'cases',
    label: '分段函数',
    detail: 'cases 环境',
    snippet: '$$\n\\begin{cases}\n  , &  \\\\\n  , & \n\\end{cases}\n$$',
    cursorOffset: 19
  },
  {
    id: 'matrix',
    label: '矩阵',
    detail: 'bmatrix 环境',
    snippet: '$$\n\\begin{bmatrix}\n   &  \\\\\n   & \n\\end{bmatrix}\n$$',
    cursorOffset: 21
  },
  {
    id: 'aligned',
    label: '对齐公式',
    detail: 'aligned 环境',
    snippet: '$$\n\\begin{aligned}\n   &=  \\\\\n   &= \n\\end{aligned}\n$$',
    cursorOffset: 21
  }
]

export interface FencedBlockInfo {
  lang: string
  openLine: number
}

/**
 * Lightweight line scanner to determine whether `pos` sits inside a Markdown fenced code block.
 */
export function getFencedCodeBlockInfo(doc: Text, pos: number): FencedBlockInfo | null {
  const targetLine = doc.lineAt(pos).number
  let openLang: string | null = null
  let openFenceLen = 0
  let openFenceChar = ''
  let openLine = -1

  for (let lineNo = 1; lineNo < targetLine; lineNo++) {
    const text = doc.line(lineNo).text
    const fenceMatch = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(text)
    if (!fenceMatch) continue

    const fence = fenceMatch[1]
    const rest = fenceMatch[2].trim()

    if (openLang === null) {
      openLang = rest.split(/\s+/)[0]?.toLowerCase() ?? ''
      openFenceLen = fence.length
      openFenceChar = fence[0]
      openLine = lineNo
    } else if (
      fence[0] === openFenceChar &&
      fence.length >= openFenceLen &&
      rest.length === 0
    ) {
      openLang = null
      openFenceLen = 0
      openFenceChar = ''
      openLine = -1
    }
  }

  if (openLang === null) return null
  return { lang: openLang, openLine }
}

const LATEX_ALLOWED_CODE_LANGS = new Set(['', 'latex', 'tex', 'math', 'katex'])

export const LATEX_SNIPPET_TEMPLATES: SnippetTemplateSpec[] = [
  // Structures & Operators
  {
    label: '\\frac',
    detail: '分式',
    type: 'function',
    boost: 95,
    template: '\\frac{#{}}{#{}}'
  },
  {
    label: '\\dfrac',
    detail: '行间大号分式',
    type: 'function',
    boost: 70,
    template: '\\dfrac{#{}}{#{}}'
  },
  {
    label: '\\int',
    detail: '定积分',
    type: 'function',
    boost: 92,
    template: '\\int_{#{}}^{#{}} #{}'
  },
  {
    label: '\\iint',
    detail: '二重积分',
    type: 'function',
    boost: 68,
    template: '\\iint_{#{}} #{}'
  },
  {
    label: '\\sum',
    detail: '求和 Σ',
    type: 'function',
    boost: 91,
    template: '\\sum_{#{}}^{#{}} #{}'
  },
  {
    label: '\\prod',
    detail: '求积 Π',
    type: 'function',
    boost: 76,
    template: '\\prod_{#{}}^{#{}} #{}'
  },
  {
    label: '\\lim',
    detail: '极限',
    type: 'function',
    boost: 89,
    template: '\\lim_{#{}} #{}'
  },
  {
    label: '\\sqrt',
    detail: '平方根',
    type: 'function',
    boost: 88,
    template: '\\sqrt{#{}}'
  },
  {
    label: '\\sqrt[n]',
    detail: 'n 次方根',
    type: 'function',
    boost: 78,
    template: '\\sqrt[#{}}]{#{}}'
  },
  {
    label: '\\overset',
    detail: '上方标注',
    type: 'function',
    boost: 62,
    template: '\\overset{#{}}{#{}}'
  },
  {
    label: '\\underset',
    detail: '下方标注',
    type: 'function',
    boost: 60,
    template: '\\underset{#{}}{#{}}'
  },
  {
    label: '\\underbrace',
    detail: '下括号说明',
    type: 'function',
    boost: 66,
    template: '\\underbrace{#{}}_{#{}}'
  },
  {
    label: '\\overbrace',
    detail: '上括号说明',
    type: 'function',
    boost: 60,
    template: '\\overbrace{#{}}^{#{}}'
  },
  {
    label: '\\text',
    detail: '正体文本',
    type: 'function',
    boost: 85,
    template: '\\text{#{}}'
  },
  {
    label: '\\mathbb',
    detail: '黑板粗体 ℝ/ℕ/ℤ',
    type: 'type',
    boost: 82,
    template: '\\mathbb{#{}}'
  },
  {
    label: '\\mathcal',
    detail: '花体字母 ℒ/ℱ',
    type: 'type',
    boost: 75,
    template: '\\mathcal{#{}}'
  },
  {
    label: '\\mathbf',
    detail: '粗体向量/矩阵',
    type: 'type',
    boost: 72,
    template: '\\mathbf{#{}}'
  },
  {
    label: '\\hat',
    detail: '估计值/帽标 x̂',
    type: 'function',
    boost: 70,
    template: '\\hat{#{}}'
  },
  {
    label: '\\tilde',
    detail: '波浪标 x̃',
    type: 'function',
    boost: 58,
    template: '\\tilde{#{}}'
  },
  {
    label: '\\vec',
    detail: '向量箭头 v⃗',
    type: 'function',
    boost: 74,
    template: '\\vec{#{}}'
  },
  {
    label: '\\overline',
    detail: '上划线/共轭',
    type: 'function',
    boost: 69,
    template: '\\overline{#{}}'
  },
  {
    label: '\\binom',
    detail: '组合数 C(n,k)',
    type: 'function',
    boost: 64,
    template: '\\binom{#{}}{#{}}'
  },

  // Environments
  {
    label: '\\cases',
    detail: '分段函数环境',
    type: 'keyword',
    boost: 86,
    template: '\\begin{cases}\n  #{}, & #{} \\\\\n  #{}, & #{}\n\\end{cases}'
  },
  {
    label: '\\aligned',
    detail: '多行对齐环境',
    type: 'keyword',
    boost: 84,
    template: '\\begin{aligned}\n  #{} &= #{} \\\\\n  &= #{}\n\\end{aligned}'
  },
  {
    label: '\\bmatrix',
    detail: '方括号矩阵 [ ]',
    type: 'keyword',
    boost: 83,
    template: '\\begin{bmatrix}\n  #{} & #{} \\\\\n  #{} & #{}\n\\end{bmatrix}'
  },
  {
    label: '\\pmatrix',
    detail: '圆括号矩阵 ( )',
    type: 'keyword',
    boost: 80,
    template: '\\begin{pmatrix}\n  #{} & #{} \\\\\n  #{} & #{}\n\\end{pmatrix}'
  },
  {
    label: '\\vmatrix',
    detail: '行列式 | |',
    type: 'keyword',
    boost: 70,
    template: '\\begin{vmatrix}\n  #{} & #{} \\\\\n  #{} & #{}\n\\end{vmatrix}'
  },
  {
    label: '\\begin',
    detail: '通用 LaTeX 环境',
    type: 'keyword',
    boost: 77,
    template: '\\begin{#{}}\n  #{}\n\\end{#{}}'
  }
]

const LATEX_COMPLETIONS: Completion[] = [
  ...LATEX_SNIPPET_TEMPLATES.map((spec) =>
    snippetCompletion(spec.template, {
      label: spec.label,
      detail: spec.detail,
      type: spec.type,
      boost: spec.boost
    })
  ),

  // Greek Letters (lowercase & uppercase)
  { label: '\\alpha', detail: 'α 阿尔法', type: 'variable', boost: 80 },
  { label: '\\beta', detail: 'β 贝塔', type: 'variable', boost: 79 },
  { label: '\\gamma', detail: 'γ 伽马', type: 'variable', boost: 76 },
  { label: '\\delta', detail: 'δ 德尔塔', type: 'variable', boost: 76 },
  { label: '\\epsilon', detail: 'ϵ 艾普西隆', type: 'variable', boost: 73 },
  { label: '\\varepsilon', detail: 'ε 花体艾普西隆', type: 'variable', boost: 65 },
  { label: '\\theta', detail: 'θ 西塔', type: 'variable', boost: 77 },
  { label: '\\lambda', detail: 'λ 拉姆达', type: 'variable', boost: 76 },
  { label: '\\mu', detail: 'μ 缪/均值', type: 'variable', boost: 74 },
  { label: '\\pi', detail: 'π 圆周率', type: 'variable', boost: 78 },
  { label: '\\rho', detail: 'ρ 柔/密度', type: 'variable', boost: 64 },
  { label: '\\sigma', detail: 'σ 西格玛/标准差', type: 'variable', boost: 75 },
  { label: '\\tau', detail: 'τ 陶/时间常数', type: 'variable', boost: 63 },
  { label: '\\phi', detail: 'φ 斐', type: 'variable', boost: 72 },
  { label: '\\varphi', detail: 'φ 常用斐', type: 'variable', boost: 64 },
  { label: '\\omega', detail: 'ω 欧米伽', type: 'variable', boost: 72 },
  { label: '\\Delta', detail: 'Δ 大写德尔塔/增量', type: 'constant', boost: 74 },
  { label: '\\Sigma', detail: 'Σ 大写西格玛/协方差', type: 'constant', boost: 73 },
  { label: '\\Omega', detail: 'Ω 大写欧米伽', type: 'constant', boost: 70 },

  // Math Symbols & Logic
  { label: '\\infty', detail: '∞ 无穷大', type: 'constant', boost: 81 },
  { label: '\\partial', detail: '∂ 偏导符号', type: 'operator', boost: 76 },
  { label: '\\nabla', detail: '∇ 梯度/Nabla', type: 'operator', boost: 73 },
  { label: '\\pm', detail: '± 正负号', type: 'operator', boost: 74 },
  { label: '\\times', detail: '× 乘号', type: 'operator', boost: 73 },
  { label: '\\cdot', detail: '· 点乘', type: 'operator', boost: 76 },
  { label: '\\le', detail: '≤ 小于等于', type: 'operator', boost: 78 },
  { label: '\\ge', detail: '≥ 大于等于', type: 'operator', boost: 78 },
  { label: '\\neq', detail: '≠ 不等于', type: 'operator', boost: 77 },
  { label: '\\approx', detail: '≈ 约等于', type: 'operator', boost: 74 },
  { label: '\\equiv', detail: '≡ 恒等于/同余', type: 'operator', boost: 68 },
  { label: '\\in', detail: '∈ 属于', type: 'operator', boost: 77 },
  { label: '\\notin', detail: '∉ 不属于', type: 'operator', boost: 69 },
  { label: '\\subset', detail: '⊂ 真子集', type: 'operator', boost: 70 },
  { label: '\\subseteq', detail: '⊆ 子集', type: 'operator', boost: 66 },
  { label: '\\cup', detail: '∪ 并集', type: 'operator', boost: 69 },
  { label: '\\cap', detail: '∩ 交集', type: 'operator', boost: 69 },
  { label: '\\to', detail: '→ 趋近于/映射', type: 'operator', boost: 79 },
  { label: '\\mapsto', detail: '↦ 元素映射', type: 'operator', boost: 64 },
  { label: '\\Rightarrow', detail: '⇒ 蕴含/推出', type: 'operator', boost: 75 },
  { label: '\\Leftrightarrow', detail: '⇔ 等价/充要', type: 'operator', boost: 73 },
  { label: '\\forall', detail: '∀ 任意', type: 'operator', boost: 72 },
  { label: '\\exists', detail: '∃ 存在', type: 'operator', boost: 72 },
  { label: '\\ldots', detail: '… 低省略号', type: 'punctuation', boost: 67 },
  { label: '\\cdots', detail: '⋯ 中省略号', type: 'punctuation', boost: 68 }
]

export function createLatexCompletionSource(
  enabledExtensions: readonly string[] = DEFAULT_ENABLED_EXTENSION_IDS
): (context: CompletionContext) => CompletionResult | null {
  const options = [...LATEX_COMPLETIONS, ...getEnabledLatexCompletions(enabledExtensions)]
  return (context: CompletionContext): CompletionResult | null => {
    const match = context.matchBefore(/\\[a-zA-Z]*/)
    if (!match) return null

    const block = getFencedCodeBlockInfo(context.state.doc, context.pos)
    if (block && !LATEX_ALLOWED_CODE_LANGS.has(block.lang)) {
      return null
    }

    // Trigger automatically once at least one letter follows `\`, or explicitly on Ctrl+Space
    if (match.to - match.from <= 1 && !context.explicit) {
      return null
    }

    return {
      from: match.from,
      options,
      validFor: /^\\[a-zA-Z]*$/
    }
  }
}

export const latexCompletionSource = createLatexCompletionSource()

export const MATH_SLASH_TEMPLATES: SnippetTemplateSpec[] = [
  {
    label: '/math',
    detail: '块级公式 $$...$$',
    type: 'function',
    boost: 95,
    template: '$$\n#{}\n$$'
  },
  {
    label: '/inline-math',
    detail: '行内公式 $...$',
    type: 'function',
    boost: 84,
    template: '$#{}$'
  },
  {
    label: '/cases',
    detail: '分段函数公式块',
    type: 'function',
    boost: 72,
    template: '$$\n\\begin{cases}\n  #{}, & #{} \\\\\n  #{}, & #{}\n\\end{cases}\n$$'
  },
  {
    label: '/aligned',
    detail: '多行对齐公式块',
    type: 'function',
    boost: 71,
    template: '$$\n\\begin{aligned}\n  #{} &= #{} \\\\\n  &= #{}\n\\end{aligned}\n$$'
  },
  {
    label: '/matrix',
    detail: '矩阵公式块 [ ]',
    type: 'function',
    boost: 70,
    template: '$$\n\\begin{bmatrix}\n  #{} & #{} \\\\\n  #{} & #{}\n\\end{bmatrix}\n$$'
  }
]

const SLASH_COMPLETIONS: Completion[] = [
  // Mermaid Diagram Templates (all 5 + /mermaid alias)
  ...MERMAID_TEMPLATES.map((tpl) =>
    snippetCompletion(`${tpl.snippet}\n`, {
      label: tpl.command,
      detail: tpl.detail,
      type: 'class',
      boost: tpl.id === 'flowchart' ? 92 : 88
    })
  ),
  snippetCompletion(`${MERMAID_TEMPLATES[0].snippet}\n`, {
    label: '/mermaid',
    detail: 'Mermaid 流程图模板 (快速别名)',
    type: 'class',
    boost: 93
  }),
  // Math Templates (empty slots)
  ...MATH_SLASH_TEMPLATES.map((spec) =>
    snippetCompletion(spec.template, {
      label: spec.label,
      detail: spec.detail,
      type: spec.type,
      boost: spec.boost
    })
  ),
  // Markdown Blocks
  snippetCompletion('```#{ts}\n#{代码}\n```', {
    label: '/code',
    detail: '多语言代码块',
    type: 'keyword',
    boost: 91
  }),
  snippetCompletion('| #{列 1} | #{列 2} | #{列 3} |\n| --- | --- | --- |\n| #{内容} | #{内容} | #{内容} |', {
    label: '/table',
    detail: 'Markdown 表格',
    type: 'keyword',
    boost: 86
  }),
  snippetCompletion('- [ ] #{待办事项}', {
    label: '/todo',
    detail: '待办勾选框',
    type: 'keyword',
    boost: 90
  }),
  snippetCompletion('> **#{提示}**：#{内容}', {
    label: '/callout',
    detail: '引用提示块',
    type: 'keyword',
    boost: 80
  }),
  snippetCompletion('> #{引用内容}', {
    label: '/quote',
    detail: '普通引用块',
    type: 'keyword',
    boost: 82
  }),
  snippetCompletion('---\n', {
    label: '/hr',
    detail: '水平分割线',
    type: 'keyword',
    boost: 76
  }),
  snippetCompletion('# #{一级标题}', {
    label: '/h1',
    detail: '一级标题',
    type: 'keyword',
    boost: 85
  }),
  snippetCompletion('## #{二级标题}', {
    label: '/h2',
    detail: '二级标题',
    type: 'keyword',
    boost: 84
  }),
  snippetCompletion('### #{三级标题}', {
    label: '/h3',
    detail: '三级标题',
    type: 'keyword',
    boost: 83
  })
]

export function createSlashCompletionSource(
  enabledExtensions: readonly string[] = DEFAULT_ENABLED_EXTENSION_IDS
): (context: CompletionContext) => CompletionResult | null {
  const options = [...SLASH_COMPLETIONS, ...getEnabledSlashCompletions(enabledExtensions)]
  return (context: CompletionContext): CompletionResult | null => {
    const block = getFencedCodeBlockInfo(context.state.doc, context.pos)
    if (block) return null

    const match = context.matchBefore(/\/[a-zA-Z0-9_-]*/)
    if (!match) return null

    const line = context.state.doc.lineAt(match.from)
    const charBefore = match.from > line.from ? line.text[match.from - line.from - 1] : ''
    // Only trigger at line start or right after whitespace so URLs/paths stay clean
    if (charBefore !== '' && !/\s/.test(charBefore)) {
      return null
    }

    return {
      from: match.from,
      options,
      validFor: /^\/[a-zA-Z0-9_-]*$/
    }
  }
}

export const slashCompletionSource = createSlashCompletionSource()

const MERMAID_COMPLETIONS: Completion[] = [
  // Diagram Declarations
  { label: 'flowchart TD', detail: '自上而下流程图', type: 'keyword', boost: 95 },
  { label: 'flowchart LR', detail: '自左向右流程图', type: 'keyword', boost: 94 },
  { label: 'sequenceDiagram', detail: '时序图', type: 'keyword', boost: 92 },
  { label: 'mindmap', detail: '思维导图', type: 'keyword', boost: 90 },
  { label: 'gantt', detail: '甘特图', type: 'keyword', boost: 89 },
  { label: 'classDiagram', detail: '类图', type: 'keyword', boost: 88 },
  { label: 'stateDiagram-v2', detail: '状态图', type: 'keyword', boost: 80 },
  { label: 'erDiagram', detail: '实体关系图', type: 'keyword', boost: 78 },
  // Structure Blocks
  snippetCompletion('subgraph #{标题}\n  #{A} --> #{B}\nend', {
    label: 'subgraph',
    detail: '子图分组 ... end',
    type: 'keyword',
    boost: 87
  }),
  snippetCompletion('loop #{循环条件}\n  #{A}->>#{B}: #{消息}\nend', {
    label: 'loop',
    detail: '循环块 ... end',
    type: 'keyword',
    boost: 82
  }),
  snippetCompletion('alt #{条件 A}\n  #{A}->>#{B}: #{分支 A}\nelse #{条件 B}\n  #{A}->>#{B}: #{分支 B}\nend', {
    label: 'alt',
    detail: '条件分支 ... else ... end',
    type: 'keyword',
    boost: 83
  }),
  snippetCompletion('opt #{可选条件}\n  #{A}->>#{B}: #{消息}\nend', {
    label: 'opt',
    detail: '可选块 ... end',
    type: 'keyword',
    boost: 75
  }),
  // Sequence & Common Keywords
  snippetCompletion('participant #{id} as #{显示名称}', {
    label: 'participant',
    detail: '定义参与者',
    type: 'type',
    boost: 84
  }),
  snippetCompletion('actor #{id} as #{角色名称}', {
    label: 'actor',
    detail: '定义角色小人',
    type: 'type',
    boost: 81
  }),
  snippetCompletion('Note right of #{对象}: #{备注}', {
    label: 'Note',
    detail: '时序图备注',
    type: 'text',
    boost: 76
  }),
  { label: 'autonumber', detail: '自动编号', type: 'keyword', boost: 74 },
  { label: 'activate', detail: '激活生命线', type: 'keyword', boost: 70 },
  { label: 'deactivate', detail: '结束生命线', type: 'keyword', boost: 70 },
  { label: 'dateFormat YYYY-MM-DD', detail: '甘特图日期格式', type: 'keyword', boost: 72 },
  snippetCompletion('section #{阶段名称}', {
    label: 'section',
    detail: '甘特图分组',
    type: 'keyword',
    boost: 74
  }),
  snippetCompletion('style #{节点ID} fill:#{dbeafe},stroke:#{3b82f6},stroke-width:1.5px', {
    label: 'style',
    detail: '自定义节点样式',
    type: 'function',
    boost: 77
  }),
  // Arrows & Connectors
  { label: '-->', detail: '实线箭头', type: 'operator', boost: 86 },
  { label: '-.->', detail: '虚线箭头', type: 'operator', boost: 84 },
  { label: '==>', detail: '粗线箭头', type: 'operator', boost: 83 },
  snippetCompletion('-- #{文本} -->', {
    label: '-- 文本 -->',
    detail: '带标签实线箭头',
    type: 'operator',
    boost: 85
  }),
  { label: '->>', detail: '时序实线消息', type: 'operator', boost: 80 },
  { label: '-->>', detail: '时序虚线返回', type: 'operator', boost: 79 },
  { label: '<|--', detail: '类图继承', type: 'operator', boost: 72 },
  { label: '*--', detail: '类图组合', type: 'operator', boost: 71 },
  { label: 'o--', detail: '类图聚合', type: 'operator', boost: 70 }
]

export function mermaidCompletionSource(context: CompletionContext): CompletionResult | null {
  const block = getFencedCodeBlockInfo(context.state.doc, context.pos)
  if (!block || block.lang !== 'mermaid') {
    return null
  }

  const arrowMatch = context.matchBefore(/(?:-->|-\.->|==>|---|--|-\.|==|->>|-->>|<\|--|\*--|o--)$/)
  if (arrowMatch) {
    return {
      from: arrowMatch.from,
      options: MERMAID_COMPLETIONS.filter((c) => c.type === 'operator'),
      validFor: /^[-.=*<>o|]+$/
    }
  }

  const wordMatch = context.matchBefore(/[a-zA-Z][a-zA-Z0-9_-]*/)
  if (!wordMatch && !context.explicit) {
    return null
  }

  return {
    from: wordMatch ? wordMatch.from : context.pos,
    options: MERMAID_COMPLETIONS,
    validFor: /^[a-zA-Z][a-zA-Z0-9_-]*$/
  }
}

export function createIdeAutocompletion(
  enabledExtensions: readonly string[] = DEFAULT_ENABLED_EXTENSION_IDS
): Extension {
  return autocompletion({
    override: [
      createLatexCompletionSource(enabledExtensions),
      createSlashCompletionSource(enabledExtensions),
      mermaidCompletionSource
    ],
    activateOnTyping: true,
    icons: false,
    maxRenderedOptions: 14,
    defaultKeymap: true
  })
}
