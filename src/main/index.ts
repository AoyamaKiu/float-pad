import { app, clipboard, dialog, ipcMain, shell } from 'electron'
import { spawn } from 'node:child_process'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { IPC_CHANNELS } from '@shared/ipc-channels'
import type {
  AppSettings,
  DialogExportResult,
  ImportBackupResult,
  ImportMediaBytesPayload,
  ImportThemeResult,
  InitialBootstrapData,
  NoteUpdatePatch,
  OpenPinCardInput,
  PinCardUpdatePatch,
  QuickDropPayload,
  ThemeAssetKind,
  ThemeProfile,
  WindowSizePresetId
} from '@shared/types'
import { ClipboardService } from './clipboard-service'
import { listSystemFonts } from './fonts'
import { HotkeyTrayManager } from './hotkey-tray'
import { handleFloatPadProtocol, registerFloatPadSchemes } from './protocol'
import { FloatPadStorage, resolveAppPaths } from './storage'
import { WindowManager } from './window-manager'

// Must execute BEFORE app.whenReady().
registerFloatPadSchemes()

if (process.platform === 'win32') {
  app.setAppUserModelId('com.floatpad.desktop')
}

const singleInstanceLock = app.requestSingleInstanceLock()
if (!singleInstanceLock) {
  app.quit()
} else {
  let windowManager: WindowManager | null = null
  let clipboardService: ClipboardService | null = null
  let hotkeyTray: HotkeyTrayManager | null = null

  app.on('second-instance', () => {
    windowManager?.expandFromBall()
  })

  app.on('before-quit', () => {
    windowManager?.setQuitting(true)
  })

  app.on('will-quit', () => {
    clipboardService?.stopWatcher()
    hotkeyTray?.dispose()
  })

  app.on('window-all-closed', () => {
    // Keep app alive in system tray on Windows/Linux until user explicitly quits.
    if (process.platform === 'darwin') {
      // macOS keeps dock app active by convention.
    }
  })

  void app.whenReady().then(async () => {
    const appPaths = resolveAppPaths({
      envDataDir: process.env.FLOATPAD_DATA_DIR,
      isPackaged: app.isPackaged,
      execPath: process.execPath,
      appPath: app.getAppPath(),
      resourcesPath: process.resourcesPath
    })

    const storage = new FloatPadStorage(appPaths)
    await storage.init()

    handleFloatPadProtocol({
      mediaDir: appPaths.mediaDir,
      thumbsDir: appPaths.thumbsDir,
      presetsDir: appPaths.presetsDir,
      themeAssetsDir: appPaths.themeAssetsDir,
      lookupMediaFile: (id) => storage.resolveMediaFilePath(id)
    })

    const preloadPath = path.join(__dirname, '../preload/index.js')
    const rendererDir = path.join(__dirname, '../renderer')

    const quitCleanly = (): void => {
      windowManager?.setQuitting(true)
      clipboardService?.stopWatcher()
      hotkeyTray?.dispose()
      windowManager?.destroyAll()
      app.quit()
    }

    windowManager = new WindowManager(
      storage,
      {
        onQuickCreateNote: async () => {
          const note = await storage.createNote()
          windowManager?.broadcastStateSync({
            notes: storage.listNotes(),
            activeNoteId: note.id,
            reason: 'tray-quick-note'
          })
          windowManager?.expandFromBall()
        },
        onCaptureClipboardImage: async () => {
          const media = await clipboardService?.captureClipboardImageNow()
          if (media) {
            windowManager?.broadcastToast({ message: '已捕获剪贴板图片', level: 'success' })
          } else {
            windowManager?.broadcastToast({ message: '剪贴板中未检测到图片', level: 'warning' })
          }
        },
        onQuitApp: quitCleanly
      },
      preloadPath,
      rendererDir
    )

    clipboardService = new ClipboardService(storage, {
      onStateSync: (payload) => windowManager?.broadcastStateSync(payload),
      onToast: (payload) => windowManager?.broadcastToast(payload)
    })

    hotkeyTray = new HotkeyTrayManager(appPaths.iconPath, {
      onTogglePanel: () => windowManager?.togglePanelAndBall(),
      onRelayClipboard: () => {
        void clipboardService?.handleRelayHotkey()
      },
      onShowMainPanel: () => windowManager?.expandFromBall(),
      onCollapseToBall: () => windowManager?.collapseToBall(),
      onTogglePinned: () => {
        void windowManager?.togglePinned().then(() => {
          hotkeyTray?.refreshTrayMenu()
        })
      },
      onUnlockAllPinCards: () => {
        windowManager?.unlockAllPinCards()
      },
      onResetWindowPositions: () => {
        windowManager?.resetWindowPositions()
      },
      onToggleLaunchAtStartup: (enabled) => {
        void storage.updateSettings({ launchAtStartup: enabled }).then((updated) => {
          hotkeyTray?.applyLaunchAtStartup(enabled)
          hotkeyTray?.refreshTrayMenu()
          windowManager?.broadcastStateSync({ settings: updated, reason: 'startup-toggle' })
        })
      },
      onOpenDataDir: () => {
        void openDirectorySafely(appPaths.dataDir, (message, level) => {
          windowManager?.broadcastToast({ message, level })
        })
      },
      onQuitApp: quitCleanly,
      getState: () => {
        const s = storage.getSettings()
        return { pinned: s.pinned, launchAtStartup: s.launchAtStartup }
      },
      onHotkeyNotice: (message, level) => {
        windowManager?.broadcastToast({ message, level })
      }
    })

    registerIpcHandlers(storage, windowManager, clipboardService, hotkeyTray, quitCleanly)

    const initialSettings = storage.getSettings()
    windowManager.createMainWindow()
    hotkeyTray.createTray()
    hotkeyTray.registerHotkeys(initialSettings.toggleHotkey, initialSettings.relayHotkey)
    clipboardService.syncWatcherState(initialSettings.autoCaptureClipboardImages)
  })
}

const WIN_STATUS_DLL_INIT_FAILED = 0xc0000142 // 3221225794: Explorer rejected under Low Mandatory Level

async function openDirectorySafely(
  dirPath: string,
  notify?: (message: string, level: 'info' | 'success' | 'warning' | 'error') => void
): Promise<void> {
  const target =
    process.platform === 'win32' ? path.win32.resolve(dirPath) : path.resolve(dirPath)

  try {
    await fs.mkdir(target, { recursive: true })
    await fs.access(target)
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    notify?.(`无法创建或访问数据目录：${detail}（${target}）`, 'error')
    return
  }

  if (process.platform === 'win32') {
    const explorerExe = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'explorer.exe')
    const outcome = await new Promise<'ok' | 'spawn-error' | { exitCode: number }>((resolve) => {
      let settled = false
      const finish = (result: 'ok' | 'spawn-error' | { exitCode: number }): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(result)
      }

      let child: ReturnType<typeof spawn>
      try {
        child = spawn(explorerExe, [target], {
          detached: true,
          stdio: 'ignore',
          windowsHide: false
        })
      } catch {
        resolve('spawn-error')
        return
      }

      // If Explorer stays alive past the initial handshake window, detach cleanly.
      const timer = setTimeout(() => {
        child.unref()
        finish('ok')
      }, 650)

      child.once('error', () => {
        finish('spawn-error')
      })

      child.once('exit', (code) => {
        // Windows explorer.exe commonly returns 0 or 1 when delegating to the running shell.
        if (code === null || code === 0 || code === 1) {
          finish('ok')
        } else {
          finish({ exitCode: code })
        }
      })
    })

    if (outcome === 'ok') {
      return
    }

    if (typeof outcome === 'object') {
      if (outcome.exitCode === WIN_STATUS_DLL_INIT_FAILED) {
        let copied = false
        try {
          clipboard.writeText(target)
          copied = true
        } catch {
          // Clipboard may be unavailable in restricted contexts; still surface the path.
        }
        notify?.(
          copied
            ? `当前目录受 Windows 低完整性标签限制，无法直接唤起资源管理器；已自动复制路径，可在资源管理器地址栏粘贴打开：${target}`
            : `当前目录受 Windows 低完整性标签限制，无法直接唤起资源管理器，请手动打开：${target}`,
          'warning'
        )
        return
      }
      notify?.(`资源管理器打开目录失败（退出码 ${outcome.exitCode}）：${target}`, 'error')
      return
    }
  }

  try {
    const errMsg = await shell.openPath(target)
    if (errMsg) {
      notify?.(`无法打开数据目录：${errMsg}（${target}）`, 'error')
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    notify?.(`无法打开数据目录：${detail}（${target}）`, 'error')
  }
}

function registerIpcHandlers(
  storage: FloatPadStorage,
  windowManager: WindowManager,
  clipboardService: ClipboardService,
  hotkeyTray: HotkeyTrayManager,
  quitCleanly: () => void
): void {
  // Bootstrap
  ipcMain.handle(IPC_CHANNELS.BOOTSTRAP, (): InitialBootstrapData => {
    const notes = storage.listNotes()
    return {
      notes,
      trash: storage.listTrash(),
      media: storage.listMedia(),
      themes: storage.listThemes(),
      settings: storage.getSettings(),
      activeNoteId: notes[0]?.id ?? null,
      pinCards: windowManager.listPinCards()
    }
  })

  // Notes & Trash
  ipcMain.handle(IPC_CHANNELS.NOTES_LIST, () => storage.listNotes())

  ipcMain.handle(IPC_CHANNELS.NOTES_CREATE, async (_event, title?: string, content?: string) => {
    const note = await storage.createNote(title, content)
    windowManager.broadcastStateSync({
      notes: storage.listNotes(),
      activeNoteId: note.id,
      reason: 'note-created'
    })
    return note
  })

  ipcMain.handle(IPC_CHANNELS.NOTES_UPDATE, async (_event, id: string, patch: NoteUpdatePatch) => {
    const updated = await storage.updateNote(id, patch)
    const shouldRefreshMedia = typeof patch.content === 'string'
    windowManager.broadcastStateSync({
      notes: storage.listNotes(),
      ...(shouldRefreshMedia ? { media: storage.listMedia() } : {}),
      reason: 'note-updated'
    })
    return updated
  })

  ipcMain.handle(IPC_CHANNELS.NOTES_DELETE, async (_event, id: string) => {
    const result = await storage.deleteNote(id)
    windowManager.broadcastStateSync({
      notes: result.notes,
      trash: storage.listTrash(),
      media: storage.listMedia(),
      reason: 'note-deleted'
    })
    return result
  })

  ipcMain.handle(IPC_CHANNELS.NOTES_REORDER, async (_event, orderedIds: string[]) => {
    const notes = await storage.reorderNotes(orderedIds)
    windowManager.broadcastStateSync({ notes, reason: 'notes-reordered' })
    return notes
  })

  ipcMain.handle(IPC_CHANNELS.TRASH_LIST, () => storage.listTrash())

  ipcMain.handle(IPC_CHANNELS.TRASH_RESTORE, async (_event, id: string) => {
    const result = await storage.restoreTrashNote(id)
    windowManager.broadcastStateSync({
      notes: storage.listNotes(),
      trash: result.trash,
      media: storage.listMedia(),
      activeNoteId: result.note.id,
      reason: 'trash-restored'
    })
    return result
  })

  ipcMain.handle(IPC_CHANNELS.TRASH_DELETE, async (_event, id: string) => {
    const trash = await storage.deleteTrashNote(id)
    windowManager.broadcastStateSync({
      trash,
      media: storage.listMedia(),
      reason: 'trash-deleted'
    })
    return trash
  })

  ipcMain.handle(IPC_CHANNELS.TRASH_EMPTY, async () => {
    await storage.emptyTrash()
    windowManager.broadcastStateSync({
      trash: [],
      media: storage.listMedia(),
      reason: 'trash-emptied'
    })
  })

  ipcMain.handle(IPC_CHANNELS.NOTES_SNAPSHOT_CREATE, (_event, noteId: string) =>
    storage.createSnapshot(noteId)
  )

  ipcMain.handle(IPC_CHANNELS.NOTES_SNAPSHOT_LIST, (_event, noteId: string) =>
    storage.listSnapshots(noteId)
  )

  ipcMain.handle(
    IPC_CHANNELS.NOTES_SNAPSHOT_RESTORE,
    async (_event, noteId: string, snapshotId: string) => {
      const updated = await storage.restoreSnapshot(noteId, snapshotId)
      windowManager.broadcastStateSync({
        notes: storage.listNotes(),
        media: storage.listMedia(),
        reason: 'snapshot-restored'
      })
      return updated
    }
  )

  // Clipboard & Media
  ipcMain.handle(IPC_CHANNELS.MEDIA_LIST, () => storage.listMedia())

  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_CAPTURE_IMAGE, () =>
    clipboardService.captureClipboardImageNow()
  )

  ipcMain.handle(IPC_CHANNELS.MEDIA_IMPORT_FILES, async (_event, filePaths: string[]) => {
    const items = await storage.importMediaFiles(filePaths)
    windowManager.broadcastStateSync({
      media: storage.listMedia(),
      reason: 'media-imported'
    })
    return items
  })

  ipcMain.handle(
    IPC_CHANNELS.MEDIA_IMPORT_BYTES,
    async (_event, payload: ImportMediaBytesPayload) => {
      const item = await storage.importMediaBytes(payload)
      windowManager.broadcastStateSync({
        media: storage.listMedia(),
        reason: 'media-imported'
      })
      return item
    }
  )

  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_COPY_IMAGE, (_event, mediaId: string) =>
    clipboardService.copyImage(mediaId)
  )

  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_COPY_TEXT, (_event, text: string) =>
    clipboardService.copyText(text)
  )

  ipcMain.handle(IPC_CHANNELS.MEDIA_TOGGLE_LOCK, async (_event, mediaId: string) => {
    const item = await storage.toggleMediaLock(mediaId)
    windowManager.broadcastStateSync({
      media: storage.listMedia(),
      reason: 'media-lock-toggled'
    })
    return item
  })

  ipcMain.handle(IPC_CHANNELS.MEDIA_DELETE, async (_event, mediaId: string, force?: boolean) => {
    const result = await storage.deleteMedia(mediaId, force)
    if (result.deleted) {
      windowManager.broadcastStateSync({
        media: storage.listMedia(),
        reason: 'media-deleted'
      })
    }
    return result
  })

  ipcMain.handle(IPC_CHANNELS.MEDIA_CLEAR_UNLOCKED, async () => {
    const result = await storage.clearUnlockedMedia()
    windowManager.broadcastStateSync({
      media: storage.listMedia(),
      reason: 'media-cleared'
    })
    return result
  })

  ipcMain.handle(IPC_CHANNELS.QUICK_DROP, (_event, payload: QuickDropPayload) =>
    clipboardService.quickDropToFloatPad(payload)
  )

  // Themes
  ipcMain.handle(IPC_CHANNELS.THEMES_LIST, () => storage.listThemes())

  ipcMain.handle(IPC_CHANNELS.THEMES_SET_ACTIVE, async (_event, themeId: string) => {
    const settings = await storage.setActiveTheme(themeId)
    windowManager.syncGlassMaterialFromActiveTheme()
    windowManager.syncTopperWindow()
    windowManager.broadcastStateSync({ settings, reason: 'theme-changed' })
    return settings
  })

  ipcMain.handle(IPC_CHANNELS.THEMES_SAVE, async (_event, theme: ThemeProfile) => {
    const saved = await storage.saveTheme(theme)
    windowManager.syncGlassMaterialFromActiveTheme()
    windowManager.syncTopperWindow()
    windowManager.broadcastStateSync({ themes: storage.listThemes(), reason: 'theme-saved' })
    return saved
  })

  ipcMain.handle(IPC_CHANNELS.THEMES_DELETE, async (_event, themeId: string) => {
    const themes = await storage.deleteTheme(themeId)
    const settings = storage.getSettings()
    windowManager.syncGlassMaterialFromActiveTheme()
    windowManager.syncTopperWindow()
    windowManager.broadcastStateSync({ themes, settings, reason: 'theme-deleted' })
    return themes
  })

  ipcMain.handle(IPC_CHANNELS.THEMES_PREVIEW_DRAFT, (_event, theme: ThemeProfile | null) => {
    windowManager.setPreviewThemeDraft(theme)
  })

  ipcMain.handle(IPC_CHANNELS.THEMES_PICK_ASSET, async (_event, kind: ThemeAssetKind) => {
    return windowManager.withModalDialog(async () => {
      const main = windowManager.getMainWindow()
      const dialogOpts: Electron.OpenDialogOptions = {
        title: '选择主题素材图片',
        properties: ['openFile'],
        filters: [{ name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }]
      }
      const picked = main
        ? await dialog.showOpenDialog(main, dialogOpts)
        : await dialog.showOpenDialog(dialogOpts)

      if (picked.canceled || picked.filePaths.length === 0) {
        return null
      }
      return storage.importThemeAsset(picked.filePaths[0], kind)
    })
  })

  ipcMain.handle(
    IPC_CHANNELS.THEMES_EXPORT_JSON,
    async (_event, themeId: string): Promise<DialogExportResult> => {
      const theme = storage.getThemeById(themeId)
      if (!theme) {
        return { canceled: true }
      }
      return windowManager.withModalDialog(async () => {
        const main = windowManager.getMainWindow()
        const safeName = theme.name.replace(/[<>:"/\\|?*]+/g, '_').trim() || theme.id
        const dialogOpts: Electron.SaveDialogOptions = {
          title: '导出主题配置 JSON',
          defaultPath: `${safeName}.floatpad-theme.json`,
          filters: [{ name: 'JSON 文件', extensions: ['json'] }]
        }
        const result = main
          ? await dialog.showSaveDialog(main, dialogOpts)
          : await dialog.showSaveDialog(dialogOpts)

        if (result.canceled || !result.filePath) {
          return { canceled: true }
        }
        await fs.writeFile(result.filePath, JSON.stringify(theme, null, 2), 'utf-8')
        return { canceled: false, filePath: result.filePath }
      })
    }
  )

  ipcMain.handle(IPC_CHANNELS.THEMES_IMPORT_JSON, async (): Promise<ImportThemeResult> => {
    return windowManager.withModalDialog(async () => {
      const main = windowManager.getMainWindow()
      const dialogOpts: Electron.OpenDialogOptions = {
        title: '导入主题配置 JSON',
        properties: ['openFile'],
        filters: [{ name: 'JSON 文件', extensions: ['json'] }]
      }
      const picked = main
        ? await dialog.showOpenDialog(main, dialogOpts)
        : await dialog.showOpenDialog(dialogOpts)

      if (picked.canceled || picked.filePaths.length === 0) {
        return { canceled: true }
      }
      try {
        const raw = await fs.readFile(picked.filePaths[0], 'utf-8')
        const theme = await storage.importThemeJsonContent(raw)
        windowManager.broadcastStateSync({ themes: storage.listThemes(), reason: 'theme-imported' })
        return { canceled: false, theme }
      } catch (err) {
        return {
          canceled: false,
          error: err instanceof Error ? err.message : '导入主题失败'
        }
      }
    })
  })

  // Settings & Backup
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => storage.getSettings())

  ipcMain.handle(IPC_CHANNELS.FONTS_LIST_SYSTEM, () => listSystemFonts())

  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, async (_event, patch: Partial<AppSettings>) => {
    const prev = storage.getSettings()
    const updated = await storage.updateSettings(patch)

    if (typeof patch.pinned === 'boolean' && patch.pinned !== prev.pinned) {
      windowManager.syncPinnedFromSettings(updated.pinned)
    }
    if (
      (typeof patch.activeThemeId === 'string' && patch.activeThemeId !== prev.activeThemeId) ||
      (typeof patch.unfocusedBlurMode === 'string' &&
        patch.unfocusedBlurMode !== prev.unfocusedBlurMode) ||
      (typeof patch.unfocusedOpacity === 'number' &&
        patch.unfocusedOpacity !== prev.unfocusedOpacity)
    ) {
      windowManager.syncGlassMaterialFromActiveTheme()
    }
    if (
      typeof patch.autoCaptureClipboardImages === 'boolean' &&
      patch.autoCaptureClipboardImages !== prev.autoCaptureClipboardImages
    ) {
      clipboardService.syncWatcherState(updated.autoCaptureClipboardImages)
    }
    if (
      (typeof patch.toggleHotkey === 'string' && patch.toggleHotkey !== prev.toggleHotkey) ||
      (typeof patch.relayHotkey === 'string' && patch.relayHotkey !== prev.relayHotkey)
    ) {
      hotkeyTray.registerHotkeys(updated.toggleHotkey, updated.relayHotkey)
    }
    if (
      typeof patch.launchAtStartup === 'boolean' &&
      patch.launchAtStartup !== prev.launchAtStartup
    ) {
      hotkeyTray.applyLaunchAtStartup(updated.launchAtStartup)
    }

    hotkeyTray.refreshTrayMenu()
    windowManager.broadcastStateSync({
      settings: updated,
      ...(typeof patch.maxUnlockedImages === 'number' ? { media: storage.listMedia() } : {}),
      reason: 'settings-updated'
    })
    return updated
  })

  ipcMain.handle(IPC_CHANNELS.BACKUP_EXPORT_ZIP, async (): Promise<DialogExportResult> => {
    return windowManager.withModalDialog(async () => {
      const main = windowManager.getMainWindow()
      const stamp = new Date().toISOString().slice(0, 10)
      const dialogOpts: Electron.SaveDialogOptions = {
        title: '导出 FloatPad 完整备份',
        defaultPath: `floatpad-backup-${stamp}.zip`,
        filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }]
      }
      const result = main
        ? await dialog.showSaveDialog(main, dialogOpts)
        : await dialog.showSaveDialog(dialogOpts)

      if (result.canceled || !result.filePath) {
        return { canceled: true }
      }
      const zipBytes = await storage.buildBackupZipBuffer()
      await fs.writeFile(result.filePath, zipBytes)
      return { canceled: false, filePath: result.filePath }
    })
  })

  ipcMain.handle(IPC_CHANNELS.BACKUP_IMPORT_ZIP, async (): Promise<ImportBackupResult> => {
    return windowManager.withModalDialog(async () => {
      const main = windowManager.getMainWindow()
      const dialogOpts: Electron.OpenDialogOptions = {
        title: '导入 FloatPad 备份 ZIP',
        properties: ['openFile'],
        filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }]
      }
      const picked = main
        ? await dialog.showOpenDialog(main, dialogOpts)
        : await dialog.showOpenDialog(dialogOpts)

      if (picked.canceled || picked.filePaths.length === 0) {
        return { canceled: true }
      }
      try {
        const zipBytes = new Uint8Array(await fs.readFile(picked.filePaths[0]))
        const summary = await storage.restoreBackupZipBuffer(zipBytes)
        const updatedSettings = storage.getSettings()
        windowManager.syncPinnedFromSettings(updatedSettings.pinned)
        windowManager.syncGlassMaterialFromActiveTheme()
        windowManager.syncTopperWindow()
        clipboardService.syncWatcherState(updatedSettings.autoCaptureClipboardImages)
        hotkeyTray.registerHotkeys(updatedSettings.toggleHotkey, updatedSettings.relayHotkey)
        hotkeyTray.refreshTrayMenu()
        windowManager.broadcastStateSync({
          notes: storage.listNotes(),
          trash: storage.listTrash(),
          media: storage.listMedia(),
          themes: storage.listThemes(),
          settings: updatedSettings,
          activeNoteId: storage.listNotes()[0]?.id ?? null,
          reason: 'backup-imported'
        })
        return {
          canceled: false,
          importedNotes: summary.importedNotes,
          importedMedia: summary.importedMedia
        }
      } catch (err) {
        return {
          canceled: false,
          error: err instanceof Error ? err.message : '导入备份失败'
        }
      }
    })
  })

  ipcMain.handle(IPC_CHANNELS.DATA_OPEN_DIR, async () => {
    await openDirectorySafely(storage.paths.dataDir, (message, level) => {
      windowManager.broadcastToast({ message, level })
    })
  })

  // Window controls
  ipcMain.handle(IPC_CHANNELS.WINDOW_COLLAPSE_TO_BALL, () => {
    windowManager.collapseToBall()
  })

  ipcMain.handle(IPC_CHANNELS.WINDOW_EXPAND_FROM_BALL, () => {
    windowManager.expandFromBall()
  })

  ipcMain.handle(IPC_CHANNELS.WINDOW_TOGGLE_PINNED, async () => {
    const pinned = await windowManager.togglePinned()
    hotkeyTray.refreshTrayMenu()
    return pinned
  })

  ipcMain.handle(IPC_CHANNELS.WINDOW_MOVE_BALL, (_event, x: number, y: number) => {
    windowManager.moveBall(x, y)
  })

  ipcMain.handle(IPC_CHANNELS.WINDOW_FINISH_BALL_DRAG, (_event, x: number, y: number) => {
    windowManager.finishBallDrag(x, y)
  })

  ipcMain.handle(IPC_CHANNELS.WINDOW_SET_BALL_HOVER, (_event, hovered: boolean) => {
    windowManager.setBallHover(hovered)
  })

  ipcMain.handle(IPC_CHANNELS.WINDOW_SHOW_BALL_MENU, () => {
    windowManager.showBallContextMenu()
  })

  ipcMain.handle(IPC_CHANNELS.WINDOW_APPLY_SIZE_PRESET, (_event, presetId: WindowSizePresetId) =>
    windowManager.applyWindowSizePreset(presetId)
  )

  ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE_MAIN, () => {
    windowManager.minimizeMainWindow()
  })

  ipcMain.handle(IPC_CHANNELS.WINDOW_TOGGLE_MAXIMIZE_MAIN, () => {
    windowManager.toggleMaximizeMainWindow()
  })

  ipcMain.handle(IPC_CHANNELS.WINDOW_HIDE_MAIN, () => {
    windowManager.hideMainWindow()
  })

  // Pin cards
  ipcMain.handle(IPC_CHANNELS.PIN_OPEN, (_event, payload: OpenPinCardInput) =>
    windowManager.openPinCard(payload)
  )

  ipcMain.handle(IPC_CHANNELS.PIN_GET_INIT, (_event, pinId: string) =>
    windowManager.getPinCardInit(pinId)
  )

  ipcMain.handle(
    IPC_CHANNELS.PIN_UPDATE,
    (_event, pinId: string, patch: PinCardUpdatePatch) => windowManager.updatePinCard(pinId, patch)
  )

  ipcMain.handle(IPC_CHANNELS.PIN_SET_IGNORE_MOUSE, (_event, pinId: string, ignore: boolean) => {
    windowManager.setPinCardIgnoreMouse(pinId, ignore)
  })

  ipcMain.handle(IPC_CHANNELS.PIN_CLOSE, (_event, pinId: string) => {
    windowManager.closePinCard(pinId)
  })

  // App lifecycle
  ipcMain.handle(IPC_CHANNELS.APP_QUIT, () => {
    quitCleanly()
  })
}
