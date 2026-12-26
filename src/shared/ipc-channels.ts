export const IPC_CHANNELS = {
  // Bootstrap
  BOOTSTRAP: 'floatpad:bootstrap',

  // Notes & Trash
  NOTES_LIST: 'notes:list',
  NOTES_CREATE: 'notes:create',
  NOTES_UPDATE: 'notes:update',
  NOTES_DELETE: 'notes:delete',
  NOTES_REORDER: 'notes:reorder',
  TRASH_LIST: 'trash:list',
  TRASH_RESTORE: 'trash:restore',
  TRASH_DELETE: 'trash:delete',
  TRASH_EMPTY: 'trash:empty',
  NOTES_SNAPSHOT_CREATE: 'notes:snapshot:create',
  NOTES_SNAPSHOT_LIST: 'notes:snapshot:list',
  NOTES_SNAPSHOT_RESTORE: 'notes:snapshot:restore',

  // Clipboard & Media
  MEDIA_LIST: 'media:list',
  CLIPBOARD_CAPTURE_IMAGE: 'clipboard:capture-image',
  MEDIA_IMPORT_FILES: 'media:import-files',
  MEDIA_IMPORT_BYTES: 'media:import-bytes',
  CLIPBOARD_COPY_IMAGE: 'clipboard:copy-image',
  CLIPBOARD_COPY_TEXT: 'clipboard:copy-text',
  MEDIA_TOGGLE_LOCK: 'media:toggle-lock',
  MEDIA_DELETE: 'media:delete',
  MEDIA_CLEAR_UNLOCKED: 'media:clear-unlocked',
  QUICK_DROP: 'clipboard:quick-drop',

  // Themes
  THEMES_LIST: 'themes:list',
  THEMES_SET_ACTIVE: 'themes:set-active',
  THEMES_SAVE: 'themes:save',
  THEMES_DELETE: 'themes:delete',
  THEMES_PICK_ASSET: 'themes:pick-asset',
  THEMES_EXPORT_JSON: 'themes:export-json',
  THEMES_IMPORT_JSON: 'themes:import-json',
  THEMES_PREVIEW_DRAFT: 'themes:preview-draft',

  // Settings & Backup
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',
  FONTS_LIST_SYSTEM: 'fonts:list-system',
  BACKUP_EXPORT_ZIP: 'backup:export-zip',
  BACKUP_IMPORT_ZIP: 'backup:import-zip',
  DATA_OPEN_DIR: 'data:open-dir',

  // Window controls
  WINDOW_COLLAPSE_TO_BALL: 'window:collapse-to-ball',
  WINDOW_EXPAND_FROM_BALL: 'window:expand-from-ball',
  WINDOW_TOGGLE_PINNED: 'window:toggle-pinned',
  WINDOW_MOVE_BALL: 'window:move-ball',
  WINDOW_FINISH_BALL_DRAG: 'window:finish-ball-drag',
  WINDOW_SET_BALL_HOVER: 'window:set-ball-hover',
  WINDOW_SHOW_BALL_MENU: 'window:show-ball-menu',
  WINDOW_APPLY_SIZE_PRESET: 'window:apply-size-preset',
  WINDOW_MINIMIZE_MAIN: 'window:minimize-main',
  WINDOW_TOGGLE_MAXIMIZE_MAIN: 'window:toggle-maximize-main',
  WINDOW_HIDE_MAIN: 'window:hide-main',

  // Pin cards
  PIN_OPEN: 'pin:open',
  PIN_GET_INIT: 'pin:get-init',
  PIN_UPDATE: 'pin:update',
  PIN_SET_IGNORE_MOUSE: 'pin:set-ignore-mouse',
  PIN_CLOSE: 'pin:close',

  // App lifecycle
  APP_QUIT: 'app:quit',

  // Events (main -> renderer)
  EVENT_STATE_SYNC: 'event:state-sync',
  EVENT_PIN_CARD_SYNC: 'event:pin-card-sync',
  EVENT_TOAST: 'event:toast'
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]
