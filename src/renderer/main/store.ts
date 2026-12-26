import { create } from 'zustand'
import { BUILTIN_THEMES, DEFAULT_SETTINGS } from '@shared/presets'
import type {
  AppSettings,
  EditorViewMode,
  InitialBootstrapData,
  MediaItem,
  NoteItem,
  NoteSnapshot,
  NoteUpdatePatch,
  PinCardPayload,
  StateSyncPayload,
  ThemeAssetKind,
  ThemeProfile,
  ToastLevel,
  TrashedNoteItem,
  WindowSizePresetId
} from '@shared/types'

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'
export type SettingsModalTab = 'trash' | 'settings' | 'appearance' | 'backup'

export interface ToastItem {
  id: string
  message: string
  level: ToastLevel
}

const SAVE_DEBOUNCE_MS = 280
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg'])

const saveTimers = new Map<string, ReturnType<typeof setTimeout>>()
const pendingPatches = new Map<string, NoteUpdatePatch>()
let toastSeq = 0
let savedResetTimer: ReturnType<typeof setTimeout> | null = null

function hasElectronApi(): boolean {
  return typeof window !== 'undefined' && typeof window.floatpad !== 'undefined'
}

function makeMockBootstrap(): InitialBootstrapData {
  const now = new Date().toISOString()
  const note: NoteItem = {
    id: 'mock-welcome',
    title: '欢迎使用 FloatPad',
    content: [
      '# 欢迎使用 FloatPad',
      '',
      '这是一个轻盈的桌面光学毛玻璃悬浮便签与剪贴板中转站。',
      '',
      '- 按 `Ctrl+E` 快速切换 **源码 / 分屏 / 渲染** 模式',
      '- 按 `Ctrl+V` 或直接拖入图片到窗口即可存入底部剪贴板抽屉',
      '- 点击右上角 **🎨 主题工坊** 自由调节毛玻璃、壁纸与贴图'
    ].join('\n'),
    createdAt: now,
    updatedAt: now,
    pinned: false,
    order: 0
  }
  return {
    notes: [note],
    trash: [],
    media: [],
    themes: BUILTIN_THEMES,
    settings: { ...DEFAULT_SETTINGS },
    activeNoteId: note.id,
    pinCards: []
  }
}

function isImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true
  const dot = file.name.lastIndexOf('.')
  if (dot < 0) return false
  return IMAGE_EXTENSIONS.has(file.name.slice(dot).toLowerCase())
}

function fileBaseName(name: string): string {
  const clean = name.replace(/\.[^.]+$/, '').trim()
  return clean || '导入图片'
}

export interface FloatPadStoreState {
  initialized: boolean
  loading: boolean
  isMockMode: boolean
  notes: NoteItem[]
  trash: TrashedNoteItem[]
  media: MediaItem[]
  themes: ThemeProfile[]
  settings: AppSettings
  activeNoteId: string | null
  pinCards: PinCardPayload[]
  saveStatus: SaveStatus
  toasts: ToastItem[]
  lightboxMediaId: string | null
  previewThemeDraft: ThemeProfile | null
  settingsModalOpen: boolean
  settingsModalTab: SettingsModalTab
  snapshotsByNoteId: Record<string, NoteSnapshot[]>
  systemFonts: string[]
  systemFontsLoaded: boolean
  quoteIndex: number
  quoteBubbleVisible: boolean

  // Lifecycle
  bootstrap: () => Promise<void>
  subscribeEvents: () => () => void
  applyStateSync: (payload: StateSyncPayload) => void

  // Toasts
  pushToast: (message: string, level?: ToastLevel) => void
  dismissToast: (id: string) => void

  // Modals & UI
  setLightboxMediaId: (id: string | null) => void
  setPreviewThemeDraft: (draft: ThemeProfile | null) => void
  openSettingsModal: (tab?: SettingsModalTab) => void
  closeSettingsModal: () => void
  cycleQuoteBubble: (totalQuotes: number) => void
  hideQuoteBubble: () => void

  // Notes & Trash
  selectNote: (id: string) => void
  createNote: (title?: string, content?: string) => Promise<void>
  updateNoteContent: (id: string, content: string) => void
  updateNoteTitle: (id: string, title: string) => void
  toggleNotePinned: (id: string) => Promise<void>
  deleteNote: (id: string) => Promise<void>
  reorderNotes: (orderedIds: string[]) => Promise<void>
  flushNoteSave: (id?: string) => Promise<void>
  restoreTrashNote: (id: string) => Promise<void>
  deleteTrashNote: (id: string) => Promise<void>
  emptyTrash: () => Promise<void>
  createSnapshot: (noteId: string, silent?: boolean) => Promise<NoteSnapshot | null>
  loadSnapshots: (noteId: string) => Promise<NoteSnapshot[]>
  restoreSnapshot: (noteId: string, snapshotId: string) => Promise<void>

  // Clipboard & Media
  captureClipboardImage: () => Promise<MediaItem | null>
  importMediaFiles: (files: FileList | File[]) => Promise<MediaItem[]>
  copyImage: (mediaId: string) => Promise<void>
  copyText: (text: string, toastMessage?: string) => Promise<void>
  toggleMediaLock: (mediaId: string) => Promise<void>
  deleteMedia: (mediaId: string, force?: boolean) => Promise<{ deleted: boolean; referencedInNotes: string[] }>
  clearUnlockedMedia: () => Promise<void>
  pinImage: (mediaId: string) => Promise<void>
  pinNoteSelection: (markdown: string, title?: string) => Promise<void>

  // Themes
  setActiveTheme: (themeId: string) => Promise<void>
  saveTheme: (theme: ThemeProfile, toastMessage?: string) => Promise<ThemeProfile | null>
  deleteTheme: (themeId: string) => Promise<void>
  pickThemeAsset: (kind: ThemeAssetKind) => Promise<string | null>
  exportThemeJson: (themeId: string) => Promise<void>
  importThemeJson: () => Promise<ThemeProfile | null>

  // Settings & Window
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>
  loadSystemFonts: () => Promise<string[]>
  applyWindowSizePreset: (presetId: WindowSizePresetId) => Promise<void>
  cycleViewMode: () => Promise<void>
  toggleWindowPinned: () => Promise<void>
  collapseToBall: () => Promise<void>
  exportBackupZip: () => Promise<void>
  importBackupZip: () => Promise<void>
  openDataDir: () => Promise<void>
}

export const useFloatPadStore = create<FloatPadStoreState>((set, get) => {
  const scheduleNoteSave = (id: string, patch: NoteUpdatePatch): void => {
    const existing = pendingPatches.get(id) ?? {}
    pendingPatches.set(id, { ...existing, ...patch })
    set({ saveStatus: 'saving' })

    const prevTimer = saveTimers.get(id)
    if (prevTimer) clearTimeout(prevTimer)

    const timer = setTimeout(() => {
      void get().flushNoteSave(id)
    }, SAVE_DEBOUNCE_MS)
    saveTimers.set(id, timer)
  }

  const markSaved = (): void => {
    if (savedResetTimer) clearTimeout(savedResetTimer)
    set({ saveStatus: 'saved' })
    savedResetTimer = setTimeout(() => {
      if (get().saveStatus === 'saved') {
        set({ saveStatus: 'idle' })
      }
    }, 1800)
  }

  return {
    initialized: false,
    loading: false,
    isMockMode: false,
    notes: [],
    trash: [],
    media: [],
    themes: BUILTIN_THEMES,
    settings: { ...DEFAULT_SETTINGS },
    activeNoteId: null,
    pinCards: [],
    saveStatus: 'idle',
    toasts: [],
    lightboxMediaId: null,
    previewThemeDraft: null,
    settingsModalOpen: false,
    settingsModalTab: 'trash',
    snapshotsByNoteId: {},
    systemFonts: [],
    systemFontsLoaded: false,
    quoteIndex: 0,
    quoteBubbleVisible: false,

    async bootstrap(): Promise<void> {
      if (get().loading) return
      set({ loading: true })
      try {
        if (!hasElectronApi()) {
          const mock = makeMockBootstrap()
          set({
            ...mock,
            initialized: true,
            loading: false,
            isMockMode: true
          })
          return
        }
        const data = await window.floatpad.bootstrap()
        const resolvedActiveId =
          data.activeNoteId && data.notes.some((n) => n.id === data.activeNoteId)
            ? data.activeNoteId
            : (data.notes[0]?.id ?? null)
        set({
          notes: data.notes,
          trash: data.trash,
          media: data.media,
          themes: data.themes.length > 0 ? data.themes : BUILTIN_THEMES,
          settings: { ...DEFAULT_SETTINGS, ...data.settings },
          activeNoteId: resolvedActiveId,
          pinCards: data.pinCards ?? [],
          initialized: true,
          loading: false,
          isMockMode: false
        })
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        const mock = makeMockBootstrap()
        set({
          ...mock,
          initialized: true,
          loading: false,
          isMockMode: true
        })
        get().pushToast(`初始化失败，已进入预览模式：${message}`, 'warning')
      }
    },

    subscribeEvents(): () => void {
      if (!hasElectronApi()) return () => undefined
      const offSync = window.floatpad.onStateSync((payload) => {
        get().applyStateSync(payload)
      })
      const offToast = window.floatpad.onToast((payload) => {
        get().pushToast(payload.message, payload.level ?? 'info')
      })
      return () => {
        offSync()
        offToast()
      }
    },

    applyStateSync(payload: StateSyncPayload): void {
      const current = get()
      const next: Partial<FloatPadStoreState> = {}

      if (payload.notes) {
        // Preserve in-flight local edits so background syncs never jump the cursor
        const mergedNotes = payload.notes.map((incoming) => {
          const pending = pendingPatches.get(incoming.id)
          if (!pending) return incoming
          return {
            ...incoming,
            ...pending
          }
        })
        next.notes = mergedNotes

        if (payload.activeNoteId !== undefined) {
          next.activeNoteId =
            payload.activeNoteId && mergedNotes.some((n) => n.id === payload.activeNoteId)
              ? payload.activeNoteId
              : (mergedNotes[0]?.id ?? null)
        } else if (current.activeNoteId && !mergedNotes.some((n) => n.id === current.activeNoteId)) {
          next.activeNoteId = mergedNotes[0]?.id ?? null
        }
      } else if (payload.activeNoteId !== undefined) {
        next.activeNoteId = payload.activeNoteId
      }

      if (payload.trash) next.trash = payload.trash
      if (payload.media) {
        next.media = payload.media
        if (current.lightboxMediaId && !payload.media.some((m) => m.id === current.lightboxMediaId)) {
          next.lightboxMediaId = null
        }
      }
      if (payload.themes) next.themes = payload.themes.length > 0 ? payload.themes : BUILTIN_THEMES
      if (payload.settings) next.settings = { ...DEFAULT_SETTINGS, ...payload.settings }
      if (payload.pinCards) next.pinCards = payload.pinCards

      set(next)
    },

    pushToast(message: string, level: ToastLevel = 'info'): void {
      const id = `toast-${++toastSeq}`
      set((state) => ({
        toasts: [...state.toasts.slice(-3), { id, message, level }]
      }))
      const duration = level === 'error' ? 4500 : 2800
      setTimeout(() => {
        get().dismissToast(id)
      }, duration)
    },

    dismissToast(id: string): void {
      set((state) => ({
        toasts: state.toasts.filter((item) => item.id !== id)
      }))
    },

    setLightboxMediaId(id: string | null): void {
      set({ lightboxMediaId: id })
    },

    setPreviewThemeDraft(draft: ThemeProfile | null): void {
      set({ previewThemeDraft: draft })
      if (hasElectronApi()) {
        void window.floatpad.previewThemeDraft(draft)
      }
    },

    openSettingsModal(tab: SettingsModalTab = 'trash'): void {
      const leavingAppearance = tab !== 'appearance' && get().previewThemeDraft !== null
      set({
        settingsModalOpen: true,
        settingsModalTab: tab,
        ...(leavingAppearance ? { previewThemeDraft: null } : {})
      })
      if (leavingAppearance && hasElectronApi()) {
        void window.floatpad.previewThemeDraft(null)
      }
      if (tab === 'trash') {
        const activeId = get().activeNoteId
        if (activeId) {
          void get().loadSnapshots(activeId)
        }
      } else if (tab === 'settings') {
        void get().loadSystemFonts()
      }
    },

    closeSettingsModal(): void {
      const hasDraft = get().previewThemeDraft !== null
      set({ settingsModalOpen: false, previewThemeDraft: null })
      if (hasDraft && hasElectronApi()) {
        void window.floatpad.previewThemeDraft(null)
      }
    },

    cycleQuoteBubble(totalQuotes: number): void {
      if (totalQuotes <= 0) return
      set((state) => {
        if (!state.quoteBubbleVisible) {
          return { quoteBubbleVisible: true, quoteIndex: state.quoteIndex % totalQuotes }
        }
        return { quoteIndex: (state.quoteIndex + 1) % totalQuotes }
      })
    },

    hideQuoteBubble(): void {
      set({ quoteBubbleVisible: false })
    },

    selectNote(id: string): void {
      if (get().activeNoteId === id) return
      set({ activeNoteId: id })
    },

    async createNote(title?: string, content = ''): Promise<void> {
      if (!hasElectronApi()) {
        const now = new Date().toISOString()
        const id = `mock-${Date.now()}`
        const note: NoteItem = {
          id,
          title: title ?? `新便签 ${get().notes.length + 1}`,
          content,
          createdAt: now,
          updatedAt: now,
          pinned: false,
          order: get().notes.length
        }
        set((state) => ({
          notes: [...state.notes, note],
          activeNoteId: note.id
        }))
        return
      }
      try {
        const note = await window.floatpad.createNote(title, content)
        set((state) => {
          const exists = state.notes.some((n) => n.id === note.id)
          return {
            notes: exists ? state.notes.map((n) => (n.id === note.id ? note : n)) : [...state.notes, note],
            activeNoteId: note.id
          }
        })
      } catch (err) {
        get().pushToast(`新建便签失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    updateNoteContent(id: string, content: string): void {
      const now = new Date().toISOString()
      set((state) => ({
        notes: state.notes.map((n) => (n.id === id ? { ...n, content, updatedAt: now } : n))
      }))
      scheduleNoteSave(id, { content })
    },

    updateNoteTitle(id: string, title: string): void {
      const cleaned = title.trim() || '未命名便签'
      const now = new Date().toISOString()
      set((state) => ({
        notes: state.notes.map((n) => (n.id === id ? { ...n, title: cleaned, updatedAt: now } : n))
      }))
      scheduleNoteSave(id, { title: cleaned })
    },

    async toggleNotePinned(id: string): Promise<void> {
      const target = get().notes.find((n) => n.id === id)
      if (!target) return
      const nextPinned = !target.pinned
      set((state) => ({
        notes: state.notes.map((n) => (n.id === id ? { ...n, pinned: nextPinned } : n))
      }))
      if (!hasElectronApi()) return
      try {
        await window.floatpad.updateNote(id, { pinned: nextPinned })
      } catch (err) {
        get().pushToast(`更新固定状态失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async deleteNote(id: string): Promise<void> {
      const target = get().notes.find((n) => n.id === id)
      if (!target) return
      if (target.pinned) {
        get().pushToast('已固定的标签无法直接关闭，请先取消固定', 'warning')
        return
      }
      await get().flushNoteSave(id)

      if (!hasElectronApi()) {
        const trashed: TrashedNoteItem = { ...target, deletedAt: new Date().toISOString() }
        set((state) => {
          const remaining = state.notes.filter((n) => n.id !== id)
          return {
            notes: remaining,
            trash: [trashed, ...state.trash],
            activeNoteId: state.activeNoteId === id ? (remaining[0]?.id ?? null) : state.activeNoteId
          }
        })
        get().pushToast('便签已移入回收站', 'info')
        return
      }
      try {
        const res = await window.floatpad.deleteNote(id)
        set((state) => ({
          notes: res.notes,
          trash: [res.trashed, ...state.trash.filter((t) => t.id !== res.trashed.id)],
          activeNoteId: state.activeNoteId === id ? (res.notes[0]?.id ?? null) : state.activeNoteId
        }))
        get().pushToast(`「${target.title}」已移入回收站`, 'info')
      } catch (err) {
        get().pushToast(`删除便签失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async reorderNotes(orderedIds: string[]): Promise<void> {
      const map = new Map(get().notes.map((n) => [n.id, n]))
      const reordered: NoteItem[] = []
      orderedIds.forEach((id, idx) => {
        const item = map.get(id)
        if (item) reordered.push({ ...item, order: idx })
      })
      get().notes.forEach((item) => {
        if (!orderedIds.includes(item.id)) {
          reordered.push({ ...item, order: reordered.length })
        }
      })
      set({ notes: reordered })
      if (!hasElectronApi()) return
      try {
        const updated = await window.floatpad.reorderNotes(reordered.map((n) => n.id))
        set({ notes: updated })
      } catch (err) {
        get().pushToast(`重排标签失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async flushNoteSave(id?: string): Promise<void> {
      const ids = id ? [id] : Array.from(pendingPatches.keys())
      for (const noteId of ids) {
        const timer = saveTimers.get(noteId)
        if (timer) {
          clearTimeout(timer)
          saveTimers.delete(noteId)
        }
        const patch = pendingPatches.get(noteId)
        if (!patch) continue
        pendingPatches.delete(noteId)

        if (!hasElectronApi()) {
          markSaved()
          continue
        }
        try {
          await window.floatpad.updateNote(noteId, patch)
          if (pendingPatches.size === 0) {
            markSaved()
          }
        } catch (err) {
          set({ saveStatus: 'error' })
          get().pushToast(`保存便签失败：${err instanceof Error ? err.message : String(err)}`, 'error')
        }
      }
    },

    async restoreTrashNote(id: string): Promise<void> {
      if (!hasElectronApi()) {
        const item = get().trash.find((t) => t.id === id)
        if (!item) return
        const { deletedAt: _, ...note } = item
        set((state) => ({
          notes: [...state.notes, note],
          trash: state.trash.filter((t) => t.id !== id),
          activeNoteId: note.id
        }))
        return
      }
      try {
        const res = await window.floatpad.restoreTrashNote(id)
        set((state) => ({
          notes: state.notes.some((n) => n.id === res.note.id)
            ? state.notes.map((n) => (n.id === res.note.id ? res.note : n))
            : [...state.notes, res.note],
          trash: res.trash,
          activeNoteId: res.note.id
        }))
        get().pushToast(`已恢复「${res.note.title}」`, 'success')
      } catch (err) {
        get().pushToast(`恢复失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async deleteTrashNote(id: string): Promise<void> {
      if (!hasElectronApi()) {
        set((state) => ({ trash: state.trash.filter((t) => t.id !== id) }))
        return
      }
      try {
        const trash = await window.floatpad.deleteTrashNote(id)
        set({ trash })
        get().pushToast('已彻底删除回收站记录', 'info')
      } catch (err) {
        get().pushToast(`彻底删除失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async emptyTrash(): Promise<void> {
      if (!hasElectronApi()) {
        set({ trash: [] })
        return
      }
      try {
        await window.floatpad.emptyTrash()
        set({ trash: [] })
        get().pushToast('回收站已清空', 'success')
      } catch (err) {
        get().pushToast(`清空回收站失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async createSnapshot(noteId: string, silent = false): Promise<NoteSnapshot | null> {
      await get().flushNoteSave(noteId)
      if (!hasElectronApi()) {
        const note = get().notes.find((n) => n.id === noteId)
        if (!note) return null
        const snap: NoteSnapshot = {
          id: `snap-${Date.now()}`,
          noteId,
          title: note.title,
          content: note.content,
          createdAt: new Date().toISOString()
        }
        set((state) => ({
          snapshotsByNoteId: {
            ...state.snapshotsByNoteId,
            [noteId]: [snap, ...(state.snapshotsByNoteId[noteId] ?? [])]
          }
        }))
        if (!silent) get().pushToast('已创建版本快照', 'success')
        return snap
      }
      try {
        const snap = await window.floatpad.createSnapshot(noteId)
        set((state) => ({
          snapshotsByNoteId: {
            ...state.snapshotsByNoteId,
            [noteId]: [snap, ...(state.snapshotsByNoteId[noteId] ?? []).filter((s) => s.id !== snap.id)]
          }
        }))
        if (!silent) get().pushToast('已创建版本快照', 'success')
        return snap
      } catch (err) {
        get().pushToast(`创建快照失败：${err instanceof Error ? err.message : String(err)}`, 'error')
        return null
      }
    },

    async loadSnapshots(noteId: string): Promise<NoteSnapshot[]> {
      if (!hasElectronApi()) {
        return get().snapshotsByNoteId[noteId] ?? []
      }
      try {
        const snaps = await window.floatpad.listSnapshots(noteId)
        set((state) => ({
          snapshotsByNoteId: {
            ...state.snapshotsByNoteId,
            [noteId]: snaps
          }
        }))
        return snaps
      } catch {
        return []
      }
    },

    async restoreSnapshot(noteId: string, snapshotId: string): Promise<void> {
      if (!hasElectronApi()) {
        const snap = (get().snapshotsByNoteId[noteId] ?? []).find((s) => s.id === snapshotId)
        if (!snap) return
        set((state) => ({
          notes: state.notes.map((n) =>
            n.id === noteId ? { ...n, title: snap.title, content: snap.content, updatedAt: new Date().toISOString() } : n
          )
        }))
        get().pushToast('已恢复历史快照', 'success')
        return
      }
      try {
        const note = await window.floatpad.restoreSnapshot(noteId, snapshotId)
        pendingPatches.delete(noteId)
        const timer = saveTimers.get(noteId)
        if (timer) {
          clearTimeout(timer)
          saveTimers.delete(noteId)
        }
        set((state) => ({
          notes: state.notes.map((n) => (n.id === noteId ? note : n)),
          activeNoteId: note.id
        }))
        get().pushToast('已恢复历史快照', 'success')
      } catch (err) {
        get().pushToast(`恢复快照失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async captureClipboardImage(): Promise<MediaItem | null> {
      if (!hasElectronApi()) {
        get().pushToast('预览模式下无法读取系统剪贴板', 'warning')
        return null
      }
      try {
        const item = await window.floatpad.captureClipboardImage()
        if (!item) {
          get().pushToast('剪贴板中暂无图片', 'info')
          return null
        }
        set((state) => ({
          media: [item, ...state.media.filter((m) => m.id !== item.id)]
        }))
        get().pushToast(`已捕获图片：${item.label}`, 'success')
        return item
      } catch (err) {
        get().pushToast(`捕获剪贴板图片失败：${err instanceof Error ? err.message : String(err)}`, 'error')
        return null
      }
    },

    async importMediaFiles(files: FileList | File[]): Promise<MediaItem[]> {
      const list = Array.from(files).filter(isImageFile)
      if (list.length === 0) {
        get().pushToast('未检测到受支持的图片文件', 'warning')
        return []
      }
      if (!hasElectronApi()) {
        get().pushToast('预览模式下暂不支持持久化导入图片', 'warning')
        return []
      }
      const imported: MediaItem[] = []
      for (const file of list) {
        try {
          const buf = await file.arrayBuffer()
          const item = await window.floatpad.importMediaBytes({
            bytes: new Uint8Array(buf),
            mimeType: file.type || 'image/png',
            fileName: file.name,
            label: fileBaseName(file.name)
          })
          imported.push(item)
          set((state) => ({
            media: [item, ...state.media.filter((m) => m.id !== item.id)]
          }))
        } catch (err) {
          get().pushToast(`导入 ${file.name} 失败：${err instanceof Error ? err.message : String(err)}`, 'error')
        }
      }
      if (imported.length > 0) {
        get().pushToast(
          imported.length === 1 ? `已导入图片：${imported[0].label}` : `已导入 ${imported.length} 张图片`,
          'success'
        )
      }
      return imported
    },

    async copyImage(mediaId: string): Promise<void> {
      if (!hasElectronApi()) {
        get().pushToast('预览模式下无法写入系统剪贴板', 'warning')
        return
      }
      try {
        const ok = await window.floatpad.copyImage(mediaId)
        get().pushToast(ok ? '图片已复制到剪贴板' : '复制图片失败', ok ? 'success' : 'error')
      } catch (err) {
        get().pushToast(`复制图片失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async copyText(text: string, toastMessage = '已复制到剪贴板'): Promise<void> {
      if (!text) {
        get().pushToast('当前没有可复制的文本内容', 'info')
        return
      }
      try {
        if (hasElectronApi()) {
          await window.floatpad.copyText(text)
        } else if (navigator.clipboard) {
          await navigator.clipboard.writeText(text)
        }
        get().pushToast(toastMessage, 'success')
      } catch (err) {
        get().pushToast(`复制失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async toggleMediaLock(mediaId: string): Promise<void> {
      if (!hasElectronApi()) {
        set((state) => ({
          media: state.media.map((m) => (m.id === mediaId ? { ...m, locked: !m.locked } : m))
        }))
        return
      }
      try {
        const updated = await window.floatpad.toggleMediaLock(mediaId)
        set((state) => ({
          media: state.media.map((m) => (m.id === mediaId ? updated : m))
        }))
        get().pushToast(updated.locked ? '图片已锁定保护' : '图片已解除锁定', 'info')
      } catch (err) {
        get().pushToast(`更新锁定状态失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async deleteMedia(mediaId: string, force = false): Promise<{ deleted: boolean; referencedInNotes: string[] }> {
      if (!hasElectronApi()) {
        const target = get().media.find((m) => m.id === mediaId)
        if (!force && target && target.referencedInNotes.length > 0) {
          return { deleted: false, referencedInNotes: target.referencedInNotes }
        }
        set((state) => ({
          media: state.media.filter((m) => m.id !== mediaId),
          lightboxMediaId: state.lightboxMediaId === mediaId ? null : state.lightboxMediaId
        }))
        return { deleted: true, referencedInNotes: [] }
      }
      try {
        const res = await window.floatpad.deleteMedia(mediaId, force)
        if (res.deleted) {
          set((state) => ({
            media: state.media.filter((m) => m.id !== mediaId),
            lightboxMediaId: state.lightboxMediaId === mediaId ? null : state.lightboxMediaId
          }))
          get().pushToast('图片已删除', 'info')
        }
        return res
      } catch (err) {
        get().pushToast(`删除图片失败：${err instanceof Error ? err.message : String(err)}`, 'error')
        return { deleted: false, referencedInNotes: [] }
      }
    },

    async clearUnlockedMedia(): Promise<void> {
      if (!hasElectronApi()) {
        set((state) => ({
          media: state.media.filter((m) => m.locked || m.referencedInNotes.length > 0)
        }))
        get().pushToast('已清理未锁定且未引用的图片', 'info')
        return
      }
      try {
        const res = await window.floatpad.clearUnlockedMedia()
        const media = await window.floatpad.listMedia()
        set({ media })
        if (res.skippedReferencedCount > 0) {
          get().pushToast(
            `已清空 ${res.deletedCount} 张，跳过 ${res.skippedReferencedCount} 张被正文引用的图片`,
            'info'
          )
        } else {
          get().pushToast(`已清空 ${res.deletedCount} 张未锁定图片`, 'success')
        }
      } catch (err) {
        get().pushToast(`清空图片失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async pinImage(mediaId: string): Promise<void> {
      const target = get().media.find((m) => m.id === mediaId)
      if (!target) return
      if (!hasElectronApi()) {
        get().pushToast(`预览模式：已模拟钉出「${target.label}」挂看窗`, 'info')
        return
      }
      try {
        const aspect = target.height > 0 ? target.width / target.height : 1.33
        const width = Math.min(480, Math.max(240, Math.round(target.width > 420 ? 380 : target.width || 340)))
        const height = Math.min(420, Math.max(180, Math.round(width / Math.max(0.5, Math.min(2.6, aspect)))))
        await window.floatpad.openPinCard({
          kind: 'image',
          title: target.label || '挂看图片',
          mediaId: target.id,
          mediaUrl: target.mediaUrl,
          alwaysOnTop: true,
          opacity: 0.96,
          width,
          height
        })
        get().pushToast(`已钉出独立挂看窗：${target.label}`, 'success')
      } catch (err) {
        get().pushToast(`钉出挂看窗失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async pinNoteSelection(markdown: string, title?: string): Promise<void> {
      const content = markdown.trim()
      if (!content) {
        get().pushToast('当前便签内容为空，无法钉出', 'info')
        return
      }
      if (!hasElectronApi()) {
        get().pushToast(`预览模式：已模拟钉出便签「${title || '挂看便签'}」`, 'info')
        return
      }
      try {
        await window.floatpad.openPinCard({
          kind: 'note',
          title: title || '挂看便签',
          markdownContent: content,
          alwaysOnTop: true,
          opacity: 0.94,
          width: 340,
          height: 280
        })
        get().pushToast('已钉出独立便签挂看窗', 'success')
      } catch (err) {
        get().pushToast(`钉出便签窗失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async setActiveTheme(themeId: string): Promise<void> {
      set((state) => ({
        settings: { ...state.settings, activeThemeId: themeId }
      }))
      if (!hasElectronApi()) return
      try {
        const settings = await window.floatpad.setActiveTheme(themeId)
        set({ settings: { ...DEFAULT_SETTINGS, ...settings } })
      } catch (err) {
        get().pushToast(`切换主题失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async saveTheme(theme: ThemeProfile, toastMessage?: string): Promise<ThemeProfile | null> {
      if (!hasElectronApi()) {
        set((state) => {
          const exists = state.themes.some((t) => t.id === theme.id)
          return {
            themes: exists ? state.themes.map((t) => (t.id === theme.id ? theme : t)) : [...state.themes, theme]
          }
        })
        get().pushToast(toastMessage ?? `已保存主题「${theme.name}」`, 'success')
        return theme
      }
      try {
        const saved = await window.floatpad.saveTheme(theme)
        set((state) => {
          const exists = state.themes.some((t) => t.id === saved.id)
          return {
            themes: exists ? state.themes.map((t) => (t.id === saved.id ? saved : t)) : [...state.themes, saved]
          }
        })
        get().pushToast(toastMessage ?? `已保存主题「${saved.name}」`, 'success')
        return saved
      } catch (err) {
        get().pushToast(`保存主题失败：${err instanceof Error ? err.message : String(err)}`, 'error')
        return null
      }
    },

    async deleteTheme(themeId: string): Promise<void> {
      if (!hasElectronApi()) {
        set((state) => {
          const themes = state.themes.filter((t) => t.id !== themeId)
          const activeThemeId =
            state.settings.activeThemeId === themeId ? (themes[0]?.id ?? BUILTIN_THEMES[0].id) : state.settings.activeThemeId
          return {
            themes,
            settings: { ...state.settings, activeThemeId }
          }
        })
        return
      }
      try {
        const themes = await window.floatpad.deleteTheme(themeId)
        const nextActive = themes.some((t) => t.id === get().settings.activeThemeId)
          ? get().settings.activeThemeId
          : (themes[0]?.id ?? BUILTIN_THEMES[0].id)
        set((state) => ({
          themes,
          settings: { ...state.settings, activeThemeId: nextActive }
        }))
        get().pushToast('已删除自定义主题', 'info')
      } catch (err) {
        get().pushToast(`删除主题失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async pickThemeAsset(kind: ThemeAssetKind): Promise<string | null> {
      if (!hasElectronApi()) {
        get().pushToast('预览模式下无法打开本地图片选择器', 'warning')
        return null
      }
      try {
        const res = await window.floatpad.pickThemeAsset(kind)
        return res?.url ?? null
      } catch (err) {
        get().pushToast(`选择素材失败：${err instanceof Error ? err.message : String(err)}`, 'error')
        return null
      }
    },

    async exportThemeJson(themeId: string): Promise<void> {
      if (!hasElectronApi()) {
        get().pushToast('预览模式下不支持导出主题 JSON', 'warning')
        return
      }
      try {
        const res = await window.floatpad.exportThemeJson(themeId)
        if (!res.canceled) {
          get().pushToast('主题 JSON 已导出', 'success')
        }
      } catch (err) {
        get().pushToast(`导出主题失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async importThemeJson(): Promise<ThemeProfile | null> {
      if (!hasElectronApi()) {
        get().pushToast('预览模式下不支持导入主题 JSON', 'warning')
        return null
      }
      try {
        const res = await window.floatpad.importThemeJson()
        if (res.canceled) return null
        if (res.error || !res.theme) {
          get().pushToast(res.error || '导入主题格式无效', 'error')
          return null
        }
        const imported = res.theme
        set((state) => {
          const exists = state.themes.some((t) => t.id === imported.id)
          return {
            themes: exists ? state.themes.map((t) => (t.id === imported.id ? imported : t)) : [...state.themes, imported]
          }
        })
        await get().setActiveTheme(imported.id)
        get().pushToast(`已导入并应用主题「${imported.name}」`, 'success')
        return imported
      } catch (err) {
        get().pushToast(`导入主题失败：${err instanceof Error ? err.message : String(err)}`, 'error')
        return null
      }
    },

    async updateSettings(patch: Partial<AppSettings>): Promise<void> {
      set((state) => ({
        settings: { ...state.settings, ...patch }
      }))
      if (!hasElectronApi()) return
      try {
        const settings = await window.floatpad.updateSettings(patch)
        set({ settings: { ...DEFAULT_SETTINGS, ...settings } })
      } catch (err) {
        get().pushToast(`保存设置失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async loadSystemFonts(): Promise<string[]> {
      if (get().systemFontsLoaded) return get().systemFonts
      if (!hasElectronApi()) {
        set({ systemFonts: [], systemFontsLoaded: true })
        return []
      }
      try {
        const fonts = await window.floatpad.listSystemFonts()
        const cleaned = Array.isArray(fonts) ? fonts : []
        set({ systemFonts: cleaned, systemFontsLoaded: true })
        return cleaned
      } catch {
        set({ systemFontsLoaded: true })
        return get().systemFonts
      }
    },

    async applyWindowSizePreset(presetId: WindowSizePresetId): Promise<void> {
      if (!hasElectronApi()) {
        get().pushToast(`预览模式：切换窗口预设「${presetId}」`, 'info')
        return
      }
      try {
        const bounds = await window.floatpad.applyWindowSizePreset(presetId)
        set((state) => ({
          settings: { ...state.settings, mainBounds: bounds }
        }))
      } catch (err) {
        get().pushToast(`调整窗口大小失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async cycleViewMode(): Promise<void> {
      const order: EditorViewMode[] = ['source', 'split', 'preview']
      const idx = order.indexOf(get().settings.viewMode)
      const next = order[(idx + 1) % order.length]
      await get().updateSettings({
        viewMode: next,
        markdownToolsOpen: true
      })
    },

    async toggleWindowPinned(): Promise<void> {
      if (!hasElectronApi()) {
        const nextPinned = !get().settings.pinned
        set((state) => ({ settings: { ...state.settings, pinned: nextPinned } }))
        return
      }
      try {
        const pinned = await window.floatpad.togglePinned()
        set((state) => ({ settings: { ...state.settings, pinned } }))
        get().pushToast(
          pinned ? '已钉住窗口：常驻置顶，失焦不收起' : '已解除钉住：点击外部自动收拢为悬浮球',
          'info'
        )
      } catch (err) {
        get().pushToast(`切换置顶状态失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async collapseToBall(): Promise<void> {
      await get().flushNoteSave()
      if (!hasElectronApi()) {
        get().pushToast('预览模式：已模拟收起至悬浮球', 'info')
        return
      }
      await window.floatpad.collapseToBall()
    },

    async exportBackupZip(): Promise<void> {
      await get().flushNoteSave()
      if (!hasElectronApi()) {
        get().pushToast('预览模式下不支持导出备份包', 'warning')
        return
      }
      try {
        const res = await window.floatpad.exportBackupZip()
        if (!res.canceled) {
          get().pushToast('便携备份包 (.zip) 已导出', 'success')
        }
      } catch (err) {
        get().pushToast(`导出备份失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async importBackupZip(): Promise<void> {
      if (!hasElectronApi()) {
        get().pushToast('预览模式下不支持导入备份包', 'warning')
        return
      }
      try {
        const res = await window.floatpad.importBackupZip()
        if (res.canceled) return
        if (res.error) {
          get().pushToast(res.error, 'error')
          return
        }
        await get().bootstrap()
        get().pushToast(
          `备份已恢复（便签 ${res.importedNotes ?? 0} 条 · 图片 ${res.importedMedia ?? 0} 张）`,
          'success'
        )
      } catch (err) {
        get().pushToast(`导入备份失败：${err instanceof Error ? err.message : String(err)}`, 'error')
      }
    },

    async openDataDir(): Promise<void> {
      if (!hasElectronApi()) {
        get().pushToast('预览模式下无法打开本地目录', 'warning')
        return
      }
      await window.floatpad.openDataDir()
    }
  }
})

export function resolveActiveTheme(state: Pick<FloatPadStoreState, 'themes' | 'settings' | 'previewThemeDraft'>): ThemeProfile {
  if (state.previewThemeDraft) return state.previewThemeDraft
  return (
    state.themes.find((t) => t.id === state.settings.activeThemeId) ??
    BUILTIN_THEMES[0]
  )
}
