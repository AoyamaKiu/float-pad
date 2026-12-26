import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC_CHANNELS } from '@shared/ipc-channels'
import type {
  FloatPadApi,
  PinCardPayload,
  StateSyncPayload,
  ToastPayload
} from '@shared/types'

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T): void => {
    cb(payload)
  }
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

const api: FloatPadApi = {
  bootstrap: () => ipcRenderer.invoke(IPC_CHANNELS.BOOTSTRAP),

  // Notes & Trash
  listNotes: () => ipcRenderer.invoke(IPC_CHANNELS.NOTES_LIST),
  createNote: (title, content) => ipcRenderer.invoke(IPC_CHANNELS.NOTES_CREATE, title, content),
  updateNote: (id, patch) => ipcRenderer.invoke(IPC_CHANNELS.NOTES_UPDATE, id, patch),
  deleteNote: (id) => ipcRenderer.invoke(IPC_CHANNELS.NOTES_DELETE, id),
  reorderNotes: (orderedIds) => ipcRenderer.invoke(IPC_CHANNELS.NOTES_REORDER, orderedIds),
  listTrash: () => ipcRenderer.invoke(IPC_CHANNELS.TRASH_LIST),
  restoreTrashNote: (id) => ipcRenderer.invoke(IPC_CHANNELS.TRASH_RESTORE, id),
  deleteTrashNote: (id) => ipcRenderer.invoke(IPC_CHANNELS.TRASH_DELETE, id),
  emptyTrash: () => ipcRenderer.invoke(IPC_CHANNELS.TRASH_EMPTY),
  createSnapshot: (noteId) => ipcRenderer.invoke(IPC_CHANNELS.NOTES_SNAPSHOT_CREATE, noteId),
  listSnapshots: (noteId) => ipcRenderer.invoke(IPC_CHANNELS.NOTES_SNAPSHOT_LIST, noteId),
  restoreSnapshot: (noteId, snapshotId) =>
    ipcRenderer.invoke(IPC_CHANNELS.NOTES_SNAPSHOT_RESTORE, noteId, snapshotId),

  // Clipboard & Media
  listMedia: () => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_LIST),
  captureClipboardImage: () => ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_CAPTURE_IMAGE),
  importMediaFiles: (filePaths) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_IMPORT_FILES, filePaths),
  importMediaBytes: (payload) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_IMPORT_BYTES, payload),
  copyImage: (mediaId) => ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_COPY_IMAGE, mediaId),
  copyText: (text) => ipcRenderer.invoke(IPC_CHANNELS.CLIPBOARD_COPY_TEXT, text),
  toggleMediaLock: (mediaId) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_TOGGLE_LOCK, mediaId),
  deleteMedia: (mediaId, force) => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_DELETE, mediaId, force),
  clearUnlockedMedia: () => ipcRenderer.invoke(IPC_CHANNELS.MEDIA_CLEAR_UNLOCKED),
  quickDropToFloatPad: (payload) => ipcRenderer.invoke(IPC_CHANNELS.QUICK_DROP, payload),

  // Themes
  listThemes: () => ipcRenderer.invoke(IPC_CHANNELS.THEMES_LIST),
  setActiveTheme: (themeId) => ipcRenderer.invoke(IPC_CHANNELS.THEMES_SET_ACTIVE, themeId),
  saveTheme: (theme) => ipcRenderer.invoke(IPC_CHANNELS.THEMES_SAVE, theme),
  deleteTheme: (themeId) => ipcRenderer.invoke(IPC_CHANNELS.THEMES_DELETE, themeId),
  pickThemeAsset: (kind) => ipcRenderer.invoke(IPC_CHANNELS.THEMES_PICK_ASSET, kind),
  exportThemeJson: (themeId) => ipcRenderer.invoke(IPC_CHANNELS.THEMES_EXPORT_JSON, themeId),
  importThemeJson: () => ipcRenderer.invoke(IPC_CHANNELS.THEMES_IMPORT_JSON),
  previewThemeDraft: (theme) => ipcRenderer.invoke(IPC_CHANNELS.THEMES_PREVIEW_DRAFT, theme),

  // Settings & Backup
  getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
  updateSettings: (patch) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
  listSystemFonts: () => ipcRenderer.invoke(IPC_CHANNELS.FONTS_LIST_SYSTEM),
  exportBackupZip: () => ipcRenderer.invoke(IPC_CHANNELS.BACKUP_EXPORT_ZIP),
  importBackupZip: () => ipcRenderer.invoke(IPC_CHANNELS.BACKUP_IMPORT_ZIP),
  openDataDir: () => ipcRenderer.invoke(IPC_CHANNELS.DATA_OPEN_DIR),

  // Window controls
  collapseToBall: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_COLLAPSE_TO_BALL),
  expandFromBall: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_EXPAND_FROM_BALL),
  togglePinned: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_PINNED),
  moveBall: (x, y) => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MOVE_BALL, x, y),
  finishBallDrag: (x, y) => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_FINISH_BALL_DRAG, x, y),
  setBallHover: (hovered) => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_SET_BALL_HOVER, hovered),
  showBallContextMenu: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_SHOW_BALL_MENU),
  applyWindowSizePreset: (presetId) =>
    ipcRenderer.invoke(IPC_CHANNELS.WINDOW_APPLY_SIZE_PRESET, presetId),
  minimizeMainWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE_MAIN),
  toggleMaximizeMainWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE_MAIN),
  hideMainWindow: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_HIDE_MAIN),

  // Pin cards
  openPinCard: (payload) => ipcRenderer.invoke(IPC_CHANNELS.PIN_OPEN, payload),
  getPinCardInit: (pinId) => ipcRenderer.invoke(IPC_CHANNELS.PIN_GET_INIT, pinId),
  updatePinCard: (pinId, patch) => ipcRenderer.invoke(IPC_CHANNELS.PIN_UPDATE, pinId, patch),
  setPinCardIgnoreMouse: (pinId, ignore) =>
    ipcRenderer.invoke(IPC_CHANNELS.PIN_SET_IGNORE_MOUSE, pinId, ignore),
  closePinCard: (pinId) => ipcRenderer.invoke(IPC_CHANNELS.PIN_CLOSE, pinId),

  // App lifecycle
  quitApp: () => ipcRenderer.invoke(IPC_CHANNELS.APP_QUIT),

  // Events
  onStateSync: (cb) => subscribe<StateSyncPayload>(IPC_CHANNELS.EVENT_STATE_SYNC, cb),
  onPinCardSync: (cb) => subscribe<PinCardPayload>(IPC_CHANNELS.EVENT_PIN_CARD_SYNC, cb),
  onToast: (cb) => subscribe<ToastPayload>(IPC_CHANNELS.EVENT_TOAST, cb)
}

contextBridge.exposeInMainWorld('floatpad', api)
