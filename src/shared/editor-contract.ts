import type { ColorScheme, EditorViewMode, MediaItem, NoteItem, TextCleanAction } from './types'

export interface EditorWorkspaceProps {
  note: NoteItem | null
  viewMode: EditorViewMode
  ideMode: boolean
  plainTextMode?: boolean
  enabledExtensions?: string[]
  fontSize: number
  wordWrap: boolean
  colorScheme: ColorScheme
  mediaMap: Record<string, MediaItem>
  onChangeContent: (content: string) => void
  onOpenLightbox: (mediaId: string) => void
  onCopyImage: (mediaId: string) => void
  onPinImage: (mediaId: string) => void
  onPinNoteSelection: (markdown: string, title?: string) => void
  onDropExternalFiles: (files: FileList | File[]) => void
  onToast: (msg: string) => void
}

export interface EditorWorkspaceHandle {
  insertTextAtCursor: (text: string) => void
  insertMediaAtCursor: (media: MediaItem) => void
  applyCleanAction: (action: TextCleanAction) => string
  getPlainTextForCopy: () => string
  focus: () => void
}
