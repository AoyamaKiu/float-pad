import { snippetCompletion, type Completion } from '@codemirror/autocomplete'
import type { EditorExtensionMeta } from '@shared/types'

export interface SnippetTemplateSpec {
  label: string
  detail: string
  type: Completion['type']
  boost?: number
  template: string
}

export interface EditorExtensionDefinition extends EditorExtensionMeta {
  latexCompletions?: Completion[]
  slashCompletions?: Completion[]
  shouldLoadKatexPlugin?: (content: string) => boolean
  loadKatexPlugin?: () => Promise<void>
}

export const MHCHEM_LATEX_TEMPLATES: SnippetTemplateSpec[] = [
  {
    label: '\\ce',
    detail: '化学式/化学方程式 (mhchem)',
    type: 'function',
    boost: 87,
    template: '\\ce{#{}}'
  },
  {
    label: '\\pu',
    detail: '物理量与单位 (mhchem)',
    type: 'function',
    boost: 85,
    template: '\\pu{#{}}'
  }
]

export const MHCHEM_SLASH_TEMPLATES: SnippetTemplateSpec[] = [
  {
    label: '/chem',
    detail: '化学方程式公式块 (mhchem)',
    type: 'function',
    boost: 82,
    template: '$$\n\\ce{#{}}\n$$'
  }
]

function compileSnippetCompletions(specs: readonly SnippetTemplateSpec[]): Completion[] {
  return specs.map((spec) =>
    snippetCompletion(spec.template, {
      label: spec.label,
      detail: spec.detail,
      type: spec.type,
      boost: spec.boost
    })
  )
}

export function hasMhchemSyntax(content: string): boolean {
  return /\\(?:ce|pu)(?![a-zA-Z])/.test(content)
}

export const EDITOR_EXTENSION_REGISTRY: readonly EditorExtensionDefinition[] = [
  {
    id: 'mhchem',
    name: 'mhchem 化学与单位',
    description: '支持 LaTeX 化学方程式 \\ce{...} 与物理量单位 \\pu{...} 渲染及空模板补全',
    category: 'math',
    defaultEnabled: true,
    status: 'builtin',
    latexCompletions: compileSnippetCompletions(MHCHEM_LATEX_TEMPLATES),
    slashCompletions: compileSnippetCompletions(MHCHEM_SLASH_TEMPLATES),
    shouldLoadKatexPlugin: hasMhchemSyntax,
    loadKatexPlugin: async () => {
      // KaTeX contrib plugins register globally onto the katex singleton; ensure katex resolves first.
      await import('katex')
      // @ts-expect-error -- katex/contrib/mhchem ships without TypeScript declarations
      await import('katex/contrib/mhchem')
    }
  }
]

/**
 * Pure metadata list exported for Settings UI consumption.
 */
export const BUILTIN_EDITOR_EXTENSIONS: readonly EditorExtensionMeta[] = EDITOR_EXTENSION_REGISTRY.map(
  ({ id, name, description, category, defaultEnabled, status }) => ({
    id,
    name,
    description,
    category,
    defaultEnabled,
    status
  })
)

export const DEFAULT_ENABLED_EXTENSION_IDS: string[] = EDITOR_EXTENSION_REGISTRY.filter(
  (ext) => ext.defaultEnabled && ext.status === 'builtin'
).map((ext) => ext.id)

const loadedKatexPluginPromises = new Map<string, Promise<void>>()

export function isExtensionEnabled(
  enabledIds: readonly string[] | undefined,
  extensionId: string
): boolean {
  const effective = enabledIds ?? DEFAULT_ENABLED_EXTENSION_IDS
  return effective.includes(extensionId)
}

export function getEnabledLatexCompletions(
  enabledIds: readonly string[] = DEFAULT_ENABLED_EXTENSION_IDS
): Completion[] {
  const enabledSet = new Set(enabledIds)
  const items: Completion[] = []
  for (const ext of EDITOR_EXTENSION_REGISTRY) {
    if (ext.status !== 'builtin' || !enabledSet.has(ext.id)) continue
    if (ext.latexCompletions) {
      items.push(...ext.latexCompletions)
    }
  }
  return items
}

export function getEnabledSlashCompletions(
  enabledIds: readonly string[] = DEFAULT_ENABLED_EXTENSION_IDS
): Completion[] {
  const enabledSet = new Set(enabledIds)
  const items: Completion[] = []
  for (const ext of EDITOR_EXTENSION_REGISTRY) {
    if (ext.status !== 'builtin' || !enabledSet.has(ext.id)) continue
    if (ext.slashCompletions) {
      items.push(...ext.slashCompletions)
    }
  }
  return items
}

/**
 * Dynamically load KaTeX contrib plugins for enabled extensions (once per extension).
 * When `content` is provided, extensions with `shouldLoadKatexPlugin` are only fetched
 * if the rendered content actually uses their syntax.
 *
 * Note: KaTeX contrib plugins register globally on the KaTeX instance. Disabling an
 * extension immediately removes its completions and prevents loading on fresh sessions.
 */
export async function ensureKatexExtensionsLoaded(
  enabledIds: readonly string[] = DEFAULT_ENABLED_EXTENSION_IDS,
  content?: string
): Promise<void> {
  const enabledSet = new Set(enabledIds)
  const tasks: Promise<void>[] = []

  for (const ext of EDITOR_EXTENSION_REGISTRY) {
    if (ext.status !== 'builtin' || !enabledSet.has(ext.id)) continue
    if (!ext.loadKatexPlugin) continue
    if (content !== undefined && ext.shouldLoadKatexPlugin && !ext.shouldLoadKatexPlugin(content)) {
      continue
    }

    let pending = loadedKatexPluginPromises.get(ext.id)
    if (!pending) {
      pending = ext.loadKatexPlugin().catch((err) => {
        loadedKatexPluginPromises.delete(ext.id)
        throw err
      })
      loadedKatexPluginPromises.set(ext.id, pending)
    }
    tasks.push(pending)
  }

  if (tasks.length > 0) {
    await Promise.all(tasks)
  }
}
