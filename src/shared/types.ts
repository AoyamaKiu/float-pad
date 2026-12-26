export type EditorViewMode = 'source' | 'preview' | 'split'

export type TextCleanAction =
  | 'merge-pdf-lines'
  | 'collapse-blank-lines'
  | 'trim-trailing-spaces'
  | 'strip-markdown'

export type ColorScheme = 'light' | 'dark'

export type GlassMaterial = 'acrylic' | 'mica' | 'none'

export type UnfocusedBlurMode = 'native' | 'swca-blur'

export type WindowSizePresetId = 'compact' | 'standard' | 'wide'

export interface WindowSizePreset {
  id: WindowSizePresetId
  label: string
  shortLabel: string
  width: number
  height: number
}

export type EditorExtensionCategory = 'math' | 'format' | 'ide'

export interface EditorExtensionMeta {
  id: string
  name: string
  description: string
  category: EditorExtensionCategory
  defaultEnabled: boolean
  status: 'builtin' | 'planned'
}

export type WallpaperFit = 'cover' | 'contain' | 'fit-height' | 'fit-width'

export type WallpaperAnchor =
  | 'top-left'
  | 'top-center'
  | 'top-right'
  | 'center-left'
  | 'center'
  | 'center-right'
  | 'bottom-left'
  | 'bottom-center'
  | 'bottom-right'

export type WallpaperEdgeMode = 'none' | 'feather' | 'reading-fade' | 'blur-fill'

export interface WallpaperTransform {
  fit: WallpaperFit
  anchor: WallpaperAnchor
  scale: number        // 0.5 .. 2.0 (default 1)
  offsetX: number      // -50 .. 50 percentage (default 0)
  offsetY: number      // -50 .. 50 percentage (default 0)
  edgeMode: WallpaperEdgeMode
  edgeStrength: number // 0 .. 1 (default 0.45)
}

export type ThemeAssetKind = 'wallpaper' | 'header-sticker' | 'ball-avatar' | 'empty-state'

export type ToastLevel = 'info' | 'success' | 'warning' | 'error'

export interface WindowBounds {
  x?: number
  y?: number
  width: number
  height: number
}

export interface Point2D {
  x: number
  y: number
}

export interface NoteSnapshot {
  id: string
  noteId: string
  title: string
  content: string
  createdAt: string
}

export interface NoteItem {
  id: string
  title: string
  content: string
  createdAt: string
  updatedAt: string
  pinned: boolean
  order: number
}

export interface TrashedNoteItem extends NoteItem {
  deletedAt: string
}

export interface MediaItem {
  id: string
  hash: string
  ext: string
  label: string
  width: number
  height: number
  sizeBytes: number
  locked: boolean
  createdAt: string
  mediaUrl: string
  thumbUrl: string
  referencedInNotes: string[]
}

export interface StickerConfig {
  enabled: boolean
  headerStickerUrl: string
  headerScale: number
  headerOffsetX: number
  headerOffsetY: number
  ballAvatarUrl: string
  emptyStateUrl: string
  quotes: string[]
}

export interface ThemeProfile {
  id: string
  name: string
  builtin: boolean
  colorScheme: ColorScheme
  glassMaterial: GlassMaterial
  accentColor: string
  surfaceColor: string
  textColor: string
  tintColor: string
  tintOpacity: number
  windowOpacity?: number
  wallpaperUrl: string
  wallpaperOpacity: number
  wallpaperBlurPx: number
  wallpaperTransform?: WallpaperTransform
  sticker: StickerConfig
}

export interface AppSettings {
  activeThemeId: string
  pinned: boolean
  ideMode: boolean
  markdownToolsOpen: boolean
  viewMode: EditorViewMode
  fontSize: number
  editorFontFamily: string
  monoFontFamily: string
  enabledExtensions: string[]
  wordWrap: boolean
  imageDrawerOpen: boolean
  autoCaptureClipboardImages: boolean
  maxUnlockedImages: number
  toggleHotkey: string
  relayHotkey: string
  launchAtStartup: boolean
  unfocusedBlurMode: UnfocusedBlurMode
  unfocusedOpacity: number
  mainBounds: WindowBounds
  ballPosition: Point2D | null
}

export type PinCardKind = 'image' | 'note'

export interface PinCardPayload {
  pinId: string
  kind: PinCardKind
  title: string
  mediaId?: string
  mediaUrl?: string
  markdownContent?: string
  opacity: number
  clickThrough: boolean
  alwaysOnTop: boolean
  width: number
  height: number
}

export interface OpenPinCardInput {
  kind: PinCardKind
  title: string
  mediaId?: string
  mediaUrl?: string
  markdownContent?: string
  opacity?: number
  clickThrough?: boolean
  alwaysOnTop?: boolean
  width?: number
  height?: number
}

export interface ImportMediaBytesPayload {
  bytes: Uint8Array
  mimeType: string
  fileName?: string
  label?: string
}

export interface QuickDropPayload {
  text?: string
  html?: string
  imageBytes?: Uint8Array
  mimeType?: string
  fileName?: string
  source?: 'relay-hotkey' | 'drop' | 'paste' | 'manual'
}

export interface QuickDropResult {
  createdNote: NoteItem | null
  importedMedia: MediaItem | null
  message: string
}

export interface DeleteMediaResult {
  deleted: boolean
  referencedInNotes: string[]
}

export interface ClearUnlockedMediaResult {
  deletedCount: number
  skippedReferencedCount: number
}

export interface DialogExportResult {
  canceled: boolean
  filePath?: string
}

export interface ImportThemeResult {
  canceled: boolean
  theme?: ThemeProfile
  error?: string
}

export interface ImportBackupResult {
  canceled: boolean
  importedNotes?: number
  importedMedia?: number
  error?: string
}

export interface PickThemeAssetResult {
  url: string
  fileName: string
}

export interface InitialBootstrapData {
  notes: NoteItem[]
  trash: TrashedNoteItem[]
  media: MediaItem[]
  themes: ThemeProfile[]
  settings: AppSettings
  activeNoteId: string | null
  pinCards: PinCardPayload[]
}

export interface StateSyncPayload {
  notes?: NoteItem[]
  trash?: TrashedNoteItem[]
  media?: MediaItem[]
  themes?: ThemeProfile[]
  settings?: AppSettings
  activeNoteId?: string | null
  pinCards?: PinCardPayload[]
  previewTheme?: ThemeProfile | null
  reason?: string
}

export interface ToastPayload {
  message: string
  level?: ToastLevel
}

export interface TextStats {
  chars: number
  charsNoSpaces: number
  words: number
  lines: number
}

export type NoteUpdatePatch = Partial<Pick<NoteItem, 'title' | 'content' | 'pinned'>>

export type PinCardUpdatePatch = Partial<
  Pick<PinCardPayload, 'title' | 'markdownContent' | 'opacity' | 'clickThrough' | 'alwaysOnTop' | 'width' | 'height'>
>

export interface FloatPadApi {
  bootstrap(): Promise<InitialBootstrapData>

  // Notes & Trash
  listNotes(): Promise<NoteItem[]>
  createNote(title?: string, content?: string): Promise<NoteItem>
  updateNote(id: string, patch: NoteUpdatePatch): Promise<NoteItem>
  deleteNote(id: string): Promise<{ trashed: TrashedNoteItem; notes: NoteItem[] }>
  reorderNotes(orderedIds: string[]): Promise<NoteItem[]>
  listTrash(): Promise<TrashedNoteItem[]>
  restoreTrashNote(id: string): Promise<{ note: NoteItem; trash: TrashedNoteItem[] }>
  deleteTrashNote(id: string): Promise<TrashedNoteItem[]>
  emptyTrash(): Promise<void>
  createSnapshot(noteId: string): Promise<NoteSnapshot>
  listSnapshots(noteId: string): Promise<NoteSnapshot[]>
  restoreSnapshot(noteId: string, snapshotId: string): Promise<NoteItem>

  // Clipboard & Media
  listMedia(): Promise<MediaItem[]>
  captureClipboardImage(): Promise<MediaItem | null>
  importMediaFiles(filePaths: string[]): Promise<MediaItem[]>
  importMediaBytes(payload: ImportMediaBytesPayload): Promise<MediaItem>
  copyImage(mediaId: string): Promise<boolean>
  copyText(text: string): Promise<boolean>
  toggleMediaLock(mediaId: string): Promise<MediaItem>
  deleteMedia(mediaId: string, force?: boolean): Promise<DeleteMediaResult>
  clearUnlockedMedia(): Promise<ClearUnlockedMediaResult>
  quickDropToFloatPad(payload: QuickDropPayload): Promise<QuickDropResult>

  // Themes
  listThemes(): Promise<ThemeProfile[]>
  setActiveTheme(themeId: string): Promise<AppSettings>
  saveTheme(theme: ThemeProfile): Promise<ThemeProfile>
  deleteTheme(themeId: string): Promise<ThemeProfile[]>
  pickThemeAsset(kind: ThemeAssetKind): Promise<PickThemeAssetResult | null>
  exportThemeJson(themeId: string): Promise<DialogExportResult>
  importThemeJson(): Promise<ImportThemeResult>
  previewThemeDraft(theme: ThemeProfile | null): Promise<void>

  // Settings & Backup
  getSettings(): Promise<AppSettings>
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>
  listSystemFonts(): Promise<string[]>
  exportBackupZip(): Promise<DialogExportResult>
  importBackupZip(): Promise<ImportBackupResult>
  openDataDir(): Promise<void>

  // Window controls
  collapseToBall(): Promise<void>
  expandFromBall(): Promise<void>
  togglePinned(): Promise<boolean>
  moveBall(x: number, y: number): Promise<void>
  finishBallDrag(x: number, y: number): Promise<void>
  setBallHover(hovered: boolean): Promise<void>
  showBallContextMenu(): Promise<void>
  applyWindowSizePreset(presetId: WindowSizePresetId): Promise<WindowBounds>
  minimizeMainWindow(): Promise<void>
  toggleMaximizeMainWindow(): Promise<void>
  hideMainWindow(): Promise<void>

  // Pin cards
  openPinCard(payload: OpenPinCardInput): Promise<PinCardPayload>
  getPinCardInit(pinId: string): Promise<PinCardPayload | null>
  updatePinCard(pinId: string, patch: PinCardUpdatePatch): Promise<PinCardPayload | null>
  setPinCardIgnoreMouse(pinId: string, ignore: boolean): Promise<void>
  closePinCard(pinId: string): Promise<void>

  // App lifecycle
  quitApp(): Promise<void>

  // Main -> renderer events
  onStateSync(cb: (payload: StateSyncPayload) => void): () => void
  onPinCardSync(cb: (payload: PinCardPayload) => void): () => void
  onToast(cb: (payload: ToastPayload) => void): () => void
}

declare global {
  interface Window {
    floatpad: FloatPadApi
  }
}
