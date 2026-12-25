import { forwardRef, useImperativeHandle } from 'react'
import type { EditorWorkspaceHandle, EditorWorkspaceProps } from '@shared/editor-contract'
import { applyTextCleanAction, stripMarkdownToPlain } from '@shared/text-cleaners'

export const EditorWorkspace = forwardRef<EditorWorkspaceHandle, EditorWorkspaceProps>(
  function EditorWorkspace(props, ref) {
    const content = props.note?.content ?? ''

    useImperativeHandle(
      ref,
      () => ({
        insertTextAtCursor(text: string): void {
          if (!props.note) return
          props.onChangeContent(content + text)
        },
        insertMediaAtCursor(media): void {
          if (!props.note) return
          const snippet = `![${media.label}](${media.mediaUrl})`
          props.onChangeContent(content ? `${content}\n${snippet}` : snippet)
        },
        applyCleanAction(action): string {
          const next = applyTextCleanAction(content, action)
          props.onChangeContent(next)
          return next
        },
        getPlainTextForCopy(): string {
          return stripMarkdownToPlain(content)
        },
        focus(): void {
          // Implemented by Wave 2 editor workspace
        }
      }),
      [content, props]
    )

    return (
      <div data-floatpad-editor-stub="">
        {props.note ? props.note.title : 'FloatPad'}
      </div>
    )
  }
)

export default EditorWorkspace
