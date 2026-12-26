import { Facet, RangeSetBuilder, StateEffect, StateField, type Extension } from '@codemirror/state'
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import type { MediaItem } from '@shared/types'

export interface InlineImageCallbacks {
  onOpenLightbox: (mediaId: string) => void
  onCopyImage: (mediaId: string) => void
  onPinImage: (mediaId: string) => void
}

export interface InlineImageConfig {
  mediaMap: Record<string, MediaItem>
  callbacks: InlineImageCallbacks
}

const FLOATPAD_IMG_LINE_RE = /!\[([^\]]*)\]\(floatpad:\/\/media\/([A-Za-z0-9._-]+)\)/g

export const setInlineImageMediaEffect = StateEffect.define<Record<string, MediaItem>>()

export const inlineImageCallbacksFacet = Facet.define<InlineImageCallbacks, InlineImageCallbacks>({
  combine: (values) =>
    values[values.length - 1] ?? {
      onOpenLightbox: () => undefined,
      onCopyImage: () => undefined,
      onPinImage: () => undefined
    }
})

interface MatchedImageRef {
  id: string
  label: string
  thumbUrl: string
  dims: string
}

function createActionSvg(kind: 'zoom' | 'copy' | 'pin'): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('width', '12')
  svg.setAttribute('height', '12')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')

  const add = (tag: string, attrs: Record<string, string>): void => {
    const el = document.createElementNS(ns, tag)
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v)
    }
    svg.appendChild(el)
  }

  if (kind === 'zoom') {
    add('circle', { cx: '11', cy: '11', r: '7' })
    add('line', { x1: '21', y1: '21', x2: '16.65', y2: '16.65' })
    add('line', { x1: '11', y1: '8', x2: '11', y2: '14' })
    add('line', { x1: '8', y1: '11', x2: '14', y2: '11' })
  } else if (kind === 'copy') {
    add('rect', { x: '9', y: '9', width: '13', height: '13', rx: '2', ry: '2' })
    add('path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' })
  } else {
    add('line', { x1: '12', y1: '17', x2: '12', y2: '22' })
    add('path', { d: 'M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z' })
  }
  return svg
}

class InlineImageLineWidget extends WidgetType {
  constructor(private readonly items: MatchedImageRef[]) {
    super()
  }

  override eq(other: WidgetType): boolean {
    if (!(other instanceof InlineImageLineWidget)) return false
    if (this.items.length !== other.items.length) return false
    for (let i = 0; i < this.items.length; i++) {
      const a = this.items[i]
      const b = other.items[i]
      if (a.id !== b.id || a.label !== b.label || a.thumbUrl !== b.thumbUrl || a.dims !== b.dims) {
        return false
      }
    }
    return true
  }

  override toDOM(view: EditorView): HTMLElement {
    const strip = document.createElement('div')
    strip.className = 'fp-inline-img-strip'
    strip.setAttribute('contenteditable', 'false')

    const stopBubble = (e: Event): void => {
      e.stopPropagation()
    }

    for (const item of this.items) {
      const card = document.createElement('div')
      card.className = 'fp-inline-img-card'

      const thumbBtn = document.createElement('button')
      thumbBtn.type = 'button'
      thumbBtn.className = 'fp-inline-img-thumb-btn'
      thumbBtn.title = '点击放大查看'
      thumbBtn.addEventListener('mousedown', (e) => {
        e.preventDefault()
        e.stopPropagation()
      })
      thumbBtn.addEventListener('click', (e) => {
        e.preventDefault()
        e.stopPropagation()
        view.state.facet(inlineImageCallbacksFacet).onOpenLightbox(item.id)
      })

      const img = document.createElement('img')
      img.className = 'fp-inline-img-thumb'
      img.src = item.thumbUrl
      img.alt = item.label
      img.loading = 'lazy'
      img.draggable = false
      thumbBtn.appendChild(img)

      const meta = document.createElement('div')
      meta.className = 'fp-inline-img-meta'

      const labelEl = document.createElement('div')
      labelEl.className = 'fp-inline-img-label'
      labelEl.textContent = item.label || item.id
      labelEl.title = item.label || item.id
      meta.appendChild(labelEl)

      if (item.dims) {
        const dimsEl = document.createElement('div')
        dimsEl.className = 'fp-inline-img-dims'
        dimsEl.textContent = item.dims
        meta.appendChild(dimsEl)
      }

      const actions = document.createElement('div')
      actions.className = 'fp-inline-img-actions'

      const makeBtn = (
        kind: 'zoom' | 'copy' | 'pin',
        text: string,
        title: string,
        handler: (cb: InlineImageCallbacks, id: string) => void
      ): HTMLButtonElement => {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'fp-inline-img-act'
        btn.title = title
        btn.appendChild(createActionSvg(kind))
        const span = document.createElement('span')
        span.className = 'fp-inline-img-act-label'
        span.textContent = text
        btn.appendChild(span)
        btn.addEventListener('mousedown', (e) => {
          e.preventDefault()
          e.stopPropagation()
        })
        btn.addEventListener('click', (e) => {
          e.preventDefault()
          e.stopPropagation()
          handler(view.state.facet(inlineImageCallbacksFacet), item.id)
        })
        return btn
      }

      actions.appendChild(makeBtn('zoom', '放大', '放大查看原图', (cb, id) => cb.onOpenLightbox(id)))
      actions.appendChild(makeBtn('copy', '复制', '复制图片到剪贴板', (cb, id) => cb.onCopyImage(id)))
      actions.appendChild(makeBtn('pin', '钉出', '钉出为独立挂看窗', (cb, id) => cb.onPinImage(id)))

      meta.appendChild(actions)
      card.appendChild(thumbBtn)
      card.appendChild(meta)
      card.addEventListener('mousedown', stopBubble)
      strip.appendChild(card)
    }

    return strip
  }

  override ignoreEvent(): boolean {
    return true
  }
}

function buildDecorations(doc: { lines: number; line: (n: number) => { text: string; to: number } }, mediaMap: Record<string, MediaItem>): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()

  for (let i = 1; i <= doc.lines; i++) {
    const line = doc.line(i)
    if (!line.text.includes('floatpad://media/')) continue

    const matched: MatchedImageRef[] = []
    FLOATPAD_IMG_LINE_RE.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = FLOATPAD_IMG_LINE_RE.exec(line.text)) !== null) {
      const alt = m[1]
      const id = m[2]
      const item = mediaMap[id]
      matched.push({
        id,
        label: alt || item?.label || id,
        thumbUrl: item?.thumbUrl || `floatpad://thumb/${id}`,
        dims: item && item.width > 0 && item.height > 0 ? `${item.width} × ${item.height}` : ''
      })
    }

    if (matched.length > 0) {
      builder.add(
        line.to,
        line.to,
        Decoration.widget({
          widget: new InlineImageLineWidget(matched),
          block: true,
          side: 1
        })
      )
    }
  }

  return builder.finish()
}

export function createInlineImageExtension(initialMediaMap: Record<string, MediaItem>, callbacks: InlineImageCallbacks): Extension {
  const mediaField = StateField.define<Record<string, MediaItem>>({
    create: () => initialMediaMap,
    update: (value, tr) => {
      for (const eff of tr.effects) {
        if (eff.is(setInlineImageMediaEffect)) {
          return eff.value
        }
      }
      return value
    }
  })

  const decoField = StateField.define<DecorationSet>({
    create: (state) => buildDecorations(state.doc, state.field(mediaField)),
    update: (deco, tr) => {
      const mediaChanged = tr.effects.some((eff) => eff.is(setInlineImageMediaEffect))
      if (tr.docChanged || mediaChanged) {
        return buildDecorations(tr.state.doc, tr.state.field(mediaField))
      }
      return deco
    },
    provide: (field) => EditorView.decorations.from(field)
  })

  return [inlineImageCallbacksFacet.of(callbacks), mediaField, decoField]
}
