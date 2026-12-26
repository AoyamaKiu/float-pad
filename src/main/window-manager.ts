import { BrowserWindow, Menu, nativeTheme, screen, shell } from 'electron'
import { randomUUID } from 'node:crypto'
import * as path from 'node:path'
import { IPC_CHANNELS } from '@shared/ipc-channels'
import type {
  AppSettings,
  GlassMaterial,
  OpenPinCardInput,
  PinCardPayload,
  PinCardUpdatePatch,
  StateSyncPayload,
  ThemeProfile,
  ToastPayload,
  UnfocusedBlurMode
} from '@shared/types'
import type { FloatPadStorage } from './storage'
import {
  applyWin32SwcaBackdrop,
  clearWin11SystemBackdrop,
  disableWin32WindowTransitions,
  ensureWin11RoundedCorners,
  isWin32SwcaAvailable
} from './win32-backdrop'

const BALL_ORB_SIZE = 56
const BALL_SIZE = 104
const BALL_ORB_INSET = (BALL_SIZE - BALL_ORB_SIZE) / 2 // 24px transparent shadow buffer on all 4 sides
const BALL_DOCK_THRESHOLD = 16
// Docked slice of the 104px window so ~28px (half of the 56px visible orb) peeks cleanly from screen edge.
const BALL_PEEK_VISIBLE = BALL_ORB_INSET + 28
const BLUR_COLLAPSE_DELAY_MS = 160
const BOUNDS_SAVE_DEBOUNCE_MS = 400
const TOPPER_HEIGHT = 250
const TOPPER_OVERLAP_PX = 14

const COLLAPSE_ANIM_MS = 130
const EXPAND_ANIM_MS = 140
const ANIM_FRAME_MS = 16
const COLLAPSE_GLIDE_PX = 44
const EXPAND_GLIDE_PX = 32
const BALL_ARRIVE_TRIGGER_MS = 80
const BALL_LAUNCH_HIDE_DELAY_MS = 45
const DOCKED_PEEK_HOLD_MS = 1100

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

function computeTargetOpacity(
  theme: ThemeProfile | null,
  settings: Pick<AppSettings, 'unfocusedOpacity'>,
  focused: boolean
): number {
  const themeOpacity = clamp(
    typeof theme?.windowOpacity === 'number' && Number.isFinite(theme.windowOpacity)
      ? theme.windowOpacity
      : 1,
    0.45,
    1
  )
  const unfocusedOpacity = clamp(
    typeof settings.unfocusedOpacity === 'number' && Number.isFinite(settings.unfocusedOpacity)
      ? settings.unfocusedOpacity
      : 1,
    0.45,
    1
  )
  return focused ? themeOpacity : Math.min(themeOpacity, unfocusedOpacity)
}

function setWindowOpacityImmediate(win: BrowserWindow, opacity: number, force = false): void {
  const safe = clamp(opacity, 0.02, 1)
  try {
    const prevOpacity = appliedOpacityByWin.get(win)
    if (force || prevOpacity === undefined || Math.abs(prevOpacity - safe) > 0.001) {
      win.setOpacity(safe)
      appliedOpacityByWin.set(win, safe)
    }
  } catch {
    // Ignore if platform does not support window opacity.
  }
}

interface PinEntry {
  win: BrowserWindow
  payload: PinCardPayload
}

export interface WindowManagerCallbacks {
  onQuickCreateNote: () => Promise<void>
  onCaptureClipboardImage: () => Promise<void>
  onQuitApp: () => void
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

const appliedMaterialByWin = new WeakMap<BrowserWindow, GlassMaterial>()
const appliedBackdropKeyByWin = new WeakMap<BrowserWindow, string>()
const swcaActiveByWin = new WeakMap<BrowserWindow, boolean>()
const appliedOpacityByWin = new WeakMap<BrowserWindow, number>()

interface WindowAppearanceOptions {
  theme: ThemeProfile | null
  settings: Pick<AppSettings, 'unfocusedBlurMode' | 'unfocusedOpacity'>
  focused: boolean
  usesTransparentSurface: boolean
  force?: boolean
  applyOpacity?: boolean
}

function shouldUseTransparentSwcaSurface(mode: UnfocusedBlurMode): boolean {
  return process.platform === 'win32' && mode === 'swca-blur' && isWin32SwcaAvailable()
}

function applyNativeGlassMaterial(win: BrowserWindow, material: GlassMaterial, force = false): void {
  if (process.platform !== 'win32') return
  if (!force && appliedMaterialByWin.get(win) === material) return
  const candidate = win as BrowserWindow & {
    setBackgroundMaterial?: (m: 'auto' | 'none' | 'mica' | 'acrylic' | 'tabbed') => void
  }
  if (typeof candidate.setBackgroundMaterial !== 'function') return
  try {
    candidate.setBackgroundMaterial(material)
    appliedMaterialByWin.set(win, material)
  } catch {
    // Windows 10 or unsupported GPU/DWM compositors safely fall back to translucent tint.
  }
}

function getSafeHwndBuffer(win: BrowserWindow): Buffer | null {
  try {
    const buf = win.getNativeWindowHandle()
    return Buffer.isBuffer(buf) && buf.length >= 4 ? buf : null
  } catch {
    return null
  }
}

function applyWindowThemeAppearance(win: BrowserWindow, opts: WindowAppearanceOptions): void {
  const {
    theme,
    settings,
    focused,
    usesTransparentSurface,
    force = false,
    applyOpacity = true
  } = opts
  const material: GlassMaterial = theme?.glassMaterial ?? 'acrylic'
  const colorScheme = theme?.colorScheme ?? 'light'
  const tintColor = theme?.tintColor ?? (colorScheme === 'dark' ? '#0f172a' : '#f8fbff')
  const effectiveOpacity = computeTargetOpacity(theme, settings, focused)

  try {
    if (force || nativeTheme.themeSource !== colorScheme) {
      nativeTheme.themeSource = colorScheme
    }
  } catch {
    // Ignore on platforms/environments where themeSource is unavailable.
  }

  const hwndBuf = process.platform === 'win32' ? getSafeHwndBuffer(win) : null
  const wantsSwca =
    process.platform === 'win32' &&
    usesTransparentSurface &&
    material !== 'none' &&
    settings.unfocusedBlurMode === 'swca-blur'
  const effectiveSwcaMode = wantsSwca ? 'blur' : 'disabled'

  const backdropKey = [
    material,
    usesTransparentSurface ? 'T' : 'O',
    wantsSwca ? effectiveSwcaMode : 'native',
    colorScheme,
    tintColor
  ].join('|')

  if (force || appliedBackdropKeyByWin.get(win) !== backdropKey) {
    if (material === 'none') {
      if (hwndBuf && (swcaActiveByWin.get(win) || usesTransparentSurface)) {
        applyWin32SwcaBackdrop(hwndBuf, 'disabled', tintColor, colorScheme)
        clearWin11SystemBackdrop(hwndBuf)
        swcaActiveByWin.set(win, false)
      }
      if (!usesTransparentSurface) {
        applyNativeGlassMaterial(win, 'none', force)
      } else if (hwndBuf) {
        ensureWin11RoundedCorners(hwndBuf)
      }
    } else if (wantsSwca && hwndBuf) {
      if (!usesTransparentSurface) {
        applyNativeGlassMaterial(win, 'none', force)
      }
      clearWin11SystemBackdrop(hwndBuf)
      const ok = applyWin32SwcaBackdrop(hwndBuf, effectiveSwcaMode, tintColor, colorScheme)
      ensureWin11RoundedCorners(hwndBuf)
      swcaActiveByWin.set(win, ok)
    } else {
      if (hwndBuf && swcaActiveByWin.get(win)) {
        applyWin32SwcaBackdrop(hwndBuf, 'disabled', tintColor, colorScheme)
        swcaActiveByWin.set(win, false)
      }
      if (!usesTransparentSurface) {
        applyNativeGlassMaterial(win, material, force)
      } else if (hwndBuf) {
        ensureWin11RoundedCorners(hwndBuf)
      }
    }
    appliedBackdropKeyByWin.set(win, backdropKey)
  }

  if (applyOpacity) {
    setWindowOpacityImmediate(win, effectiveOpacity, force)
  }
}

function attachSafeNavigationGuards(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })
}

export class WindowManager {
  private readonly storage: FloatPadStorage
  private readonly callbacks: WindowManagerCallbacks
  private readonly preloadPath: string
  private readonly rendererDir: string

  private mainWindow: BrowserWindow | null = null
  private topperWindow: BrowserWindow | null = null
  private topperReady = false
  private previewThemeDraft: ThemeProfile | null = null
  private ballWindow: BrowserWindow | null = null
  private readonly pinCards = new Map<string, PinEntry>()

  private isQuitting = false
  private mainFocused = true
  private mainUsesTransparentSurface = false
  private pendingMainWindow: BrowserWindow | null = null
  private mainWindowGen = 0
  private modalLockCount = 0
  private blurTimer: NodeJS.Timeout | null = null
  private mainBoundsTimer: NodeJS.Timeout | null = null
  private ballPosTimer: NodeJS.Timeout | null = null

  private transitionSeq = 0
  private transitionTimer: NodeJS.Timeout | null = null
  private ballArriveTimer: NodeJS.Timeout | null = null
  private ballHideTimer: NodeJS.Timeout | null = null
  private dockedPeekTimer: NodeJS.Timeout | null = null
  private isDockedPeeking = false
  private isAnimatingTransition = false
  private transitionDirection: 'collapsing' | 'expanding' | null = null
  private restingMainBounds: Electron.Rectangle | null = null

  private dockEdge: 'left' | 'right' | null = null
  private ballHovered = false
  private lastBallAnchorY: number | null = null

  constructor(
    storage: FloatPadStorage,
    callbacks: WindowManagerCallbacks,
    preloadPath: string,
    rendererDir: string
  ) {
    this.storage = storage
    this.callbacks = callbacks
    this.preloadPath = preloadPath
    this.rendererDir = rendererDir
  }

  private getRendererUrl(htmlName: string, query?: Record<string, string>): string | null {
    const devBase = process.env.ELECTRON_RENDERER_URL
    if (!devBase) return null
    const url = new URL(htmlName, devBase.endsWith('/') ? devBase : `${devBase}/`)
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        url.searchParams.set(k, v)
      }
    }
    return url.toString()
  }

  private loadRendererEntry(
    win: BrowserWindow,
    htmlName: string,
    query?: Record<string, string>
  ): void {
    const devUrl = this.getRendererUrl(htmlName, query)
    if (devUrl) {
      void win.loadURL(devUrl)
    } else {
      void win.loadFile(path.join(this.rendererDir, htmlName), query ? { query } : undefined)
    }
  }

  setQuitting(quitting: boolean): void {
    this.isQuitting = quitting
    if (quitting) {
      this.clearTimers()
    }
  }

  private clearTimers(): void {
    this.cancelTransition()
    this.cancelDockedPeek()
    if (this.blurTimer) {
      clearTimeout(this.blurTimer)
      this.blurTimer = null
    }
    if (this.mainBoundsTimer) {
      clearTimeout(this.mainBoundsTimer)
      this.mainBoundsTimer = null
    }
    if (this.ballPosTimer) {
      clearTimeout(this.ballPosTimer)
      this.ballPosTimer = null
    }
  }

  private cancelTransition(): void {
    this.transitionSeq++
    if (this.transitionTimer) {
      clearInterval(this.transitionTimer)
      this.transitionTimer = null
    }
    if (this.ballArriveTimer) {
      clearTimeout(this.ballArriveTimer)
      this.ballArriveTimer = null
    }
    if (this.ballHideTimer) {
      clearTimeout(this.ballHideTimer)
      this.ballHideTimer = null
    }
    if (this.blurTimer) {
      clearTimeout(this.blurTimer)
      this.blurTimer = null
    }
    this.isAnimatingTransition = false
    this.transitionDirection = null
  }

  private cancelDockedPeek(): void {
    if (this.dockedPeekTimer) {
      clearTimeout(this.dockedPeekTimer)
      this.dockedPeekTimer = null
    }
    this.isDockedPeeking = false
  }

  private disableNativeTransitions(win: BrowserWindow): void {
    if (process.platform !== 'win32') return
    const hwndBuf = getSafeHwndBuffer(win)
    if (hwndBuf) {
      disableWin32WindowTransitions(hwndBuf)
    }
  }

  getMainWindow(): BrowserWindow | null {
    return this.mainWindow && !this.mainWindow.isDestroyed() ? this.mainWindow : null
  }

  getTopperWindow(): BrowserWindow | null {
    return this.topperWindow && !this.topperWindow.isDestroyed() ? this.topperWindow : null
  }

  getBallWindow(): BrowserWindow | null {
    return this.ballWindow && !this.ballWindow.isDestroyed() ? this.ballWindow : null
  }

  private getEffectiveTheme(): ThemeProfile | null {
    if (this.previewThemeDraft) return this.previewThemeDraft
    const settings = this.storage.getSettings()
    return this.storage.getThemeById(settings.activeThemeId) ?? this.storage.listThemes()[0] ?? null
  }

  getActiveThemeGlassMaterial(): GlassMaterial {
    return this.getEffectiveTheme()?.glassMaterial ?? 'acrylic'
  }

  private applyMainAppearance(
    win: BrowserWindow,
    force = false,
    transparentOverride?: boolean,
    applyOpacity = true
  ): void {
    const settings = this.storage.getSettings()
    applyWindowThemeAppearance(win, {
      theme: this.getEffectiveTheme(),
      settings,
      focused: this.mainFocused,
      usesTransparentSurface: transparentOverride ?? this.mainUsesTransparentSurface,
      force,
      applyOpacity
    })
  }

  syncGlassMaterialFromActiveTheme(): void {
    const settings = this.storage.getSettings()
    const wantsTransparent = shouldUseTransparentSwcaSurface(settings.unfocusedBlurMode)
    const win = this.getMainWindow()
    if (!win) return

    if (wantsTransparent !== this.mainUsesTransparentSurface) {
      this.recreateMainWindowForSurfaceMode(wantsTransparent)
      return
    }

    // Cancel any stale pending surface recreation if user toggled back to current mode.
    if (this.pendingMainWindow && !this.pendingMainWindow.isDestroyed()) {
      const stale = this.pendingMainWindow
      this.pendingMainWindow = null
      this.mainWindowGen++
      stale.destroy()
    }

    this.applyMainAppearance(win)
    this.syncTopperWindow()
  }

  setPreviewThemeDraft(theme: ThemeProfile | null): void {
    this.previewThemeDraft = theme
    const win = this.getMainWindow()
    if (win) {
      this.applyMainAppearance(win)
    }
    this.syncTopperWindow()
    const topper = this.getTopperWindow()
    if (topper && !topper.webContents.isDestroyed()) {
      topper.webContents.send(IPC_CHANNELS.EVENT_STATE_SYNC, {
        previewTheme: theme,
        reason: 'theme-preview-draft'
      } satisfies StateSyncPayload)
    }
  }

  /**
   * Prevents blur-auto-collapse while native open/save dialogs are active.
   */
  async withModalDialog<T>(fn: () => Promise<T>): Promise<T> {
    this.modalLockCount++
    if (this.blurTimer) {
      clearTimeout(this.blurTimer)
      this.blurTimer = null
    }
    try {
      return await fn()
    } finally {
      this.modalLockCount = Math.max(0, this.modalLockCount - 1)
    }
  }

  // -------------------- Main Window --------------------

  private buildMainBrowserWindow(
    bounds: { x: number; y: number; width: number; height: number },
    usesTransparentSurface: boolean
  ): BrowserWindow {
    const settings = this.storage.getSettings()
    const effectiveTheme = this.getEffectiveTheme()
    const initialMaterial = effectiveTheme?.glassMaterial ?? 'acrylic'

    try {
      nativeTheme.themeSource = effectiveTheme?.colorScheme ?? 'light'
    } catch {
      // Ignore on unsupported environments.
    }

    const win = new BrowserWindow({
      ...bounds,
      minWidth: 360,
      minHeight: 360,
      // On Windows 11:
      // - 'native' mode uses titleBarStyle: 'hidden' + backgroundMaterial for genuine DWM Acrylic/Mica.
      // - 'swca-*' modes require a transparent swapchain (verified on Win11 26H2 Build 26300);
      //   frame: false + transparent: true + thickFrame: true + DWMWCP_ROUND keeps native rounded
      //   corners, drop shadow, edge resize, and live frosted blur while unfocused.
      ...(process.platform === 'win32'
        ? usesTransparentSurface
          ? {
              frame: false,
              transparent: true,
              thickFrame: true,
              hasShadow: true
            }
          : {
              titleBarStyle: 'hidden' as const,
              transparent: false,
              backgroundMaterial: initialMaterial
            }
        : {
            frame: false,
            transparent: false
          }),
      backgroundColor: '#00000000',
      show: false,
      alwaysOnTop: settings.pinned,
      icon: this.storage.paths.iconPath,
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })

    attachSafeNavigationGuards(win)
    return win
  }

  private attachMainWindowListeners(win: BrowserWindow): void {
    if (process.platform === 'win32') {
      // WM_WINDOWPOSCHANGED keeps the owned topper overlay frame-locked during native drags/resizes.
      win.hookWindowMessage(0x0047, () => {
        if (this.mainWindow !== win) return
        if (!this.isAnimatingTransition) {
          this.syncTopperWindow()
        }
      })
    }

    win.on('resize', () => {
      if (this.mainWindow !== win) return
      if (!this.isAnimatingTransition) {
        if (!win.isMaximized() && !win.isMinimized()) {
          this.restingMainBounds = win.getBounds()
        }
        this.scheduleSaveMainBounds()
        this.syncTopperWindow()
      }
    })
    win.on('move', () => {
      if (this.mainWindow !== win) return
      if (!this.isAnimatingTransition) {
        if (!win.isMaximized() && !win.isMinimized()) {
          this.restingMainBounds = win.getBounds()
        }
        this.scheduleSaveMainBounds()
        this.syncTopperWindow()
      }
    })
    win.on('show', () => {
      if (this.mainWindow !== win) return
      if (!this.isAnimatingTransition) {
        this.syncTopperWindow()
      }
    })
    win.on('hide', () => {
      if (this.mainWindow !== win) return
      this.syncTopperWindow()
    })
    win.on('minimize', () => {
      if (this.mainWindow !== win) return
      this.syncTopperWindow()
    })
    win.on('restore', () => {
      if (this.mainWindow !== win) return
      if (!this.isAnimatingTransition) {
        this.syncTopperWindow()
      }
    })
    win.on('maximize', () => {
      if (this.mainWindow !== win) return
      this.syncTopperWindow()
    })
    win.on('unmaximize', () => {
      if (this.mainWindow !== win) return
      this.syncTopperWindow()
    })

    win.on('blur', () => {
      if (this.mainWindow !== win) return
      this.mainFocused = false
      if (!this.isAnimatingTransition) {
        this.applyMainAppearance(win)
        this.scheduleSmartBlurCollapse()
      }
    })

    win.on('focus', () => {
      if (this.mainWindow !== win) return
      this.mainFocused = true
      if (this.blurTimer) {
        clearTimeout(this.blurTimer)
        this.blurTimer = null
      }
      // Do NOT snap opacity mid-expand animation; expandFromBall() ramps smoothly to target opacity.
      if (!this.isAnimatingTransition) {
        this.applyMainAppearance(win)
      }
    })

    win.on('close', (event) => {
      if (this.mainWindow !== win) return
      if (!this.isQuitting) {
        event.preventDefault()
        this.collapseToBall()
      }
    })

    win.on('closed', () => {
      if (this.mainWindow !== win) return
      this.cancelTransition()
      this.destroyTopperWindow()
      this.mainWindow = null
    })
  }

  createMainWindow(): BrowserWindow {
    const existing = this.getMainWindow()
    if (existing) return existing

    const settings = this.storage.getSettings()
    const bounds = this.clampMainBounds(settings.mainBounds)
    const usesTransparentSurface = shouldUseTransparentSwcaSurface(settings.unfocusedBlurMode)
    const win = this.buildMainBrowserWindow(bounds, usesTransparentSurface)

    this.mainWindow = win
    this.mainUsesTransparentSurface = usesTransparentSurface
    this.mainFocused = true
    this.restingMainBounds = { ...bounds }
    this.disableNativeTransitions(win)
    this.applyMainAppearance(win, true, usesTransparentSurface)
    this.attachMainWindowListeners(win)

    win.once('ready-to-show', () => {
      if (this.mainWindow !== win || win.isDestroyed()) return
      this.disableNativeTransitions(win)
      this.applyMainAppearance(win, true, usesTransparentSurface)
      win.show()
      this.mainFocused = win.isFocused()
      this.applyMainAppearance(win)
      this.syncTopperWindow()
      // Pre-warm the floating ball window hidden so the very first collapse has zero boot delay.
      setImmediate(() => {
        if (!this.isQuitting && !this.getBallWindow()) {
          this.ensureBallWindow()
        }
      })
    })

    this.loadRendererEntry(win, 'index.html')
    return win
  }

  private recreateMainWindowForSurfaceMode(usesTransparentSurface: boolean): void {
    const oldWin = this.getMainWindow()
    if (!oldWin) {
      this.createMainWindow()
      return
    }

    this.cancelTransition()

    if (this.pendingMainWindow && !this.pendingMainWindow.isDestroyed()) {
      this.pendingMainWindow.destroy()
      this.pendingMainWindow = null
    }

    // Destroying the old renderer skips React's unmount cleanup for ThemeStudioModal,
    // which would otherwise leave previewThemeDraft stuck non-null and shadow activeThemeId.
    this.previewThemeDraft = null

    const gen = ++this.mainWindowGen
    const wasMaximized = oldWin.isMaximized()
    const wasVisible = oldWin.isVisible() && !oldWin.isMinimized()
    const wasFocused = oldWin.isFocused()
    const bounds = wasMaximized
      ? this.clampMainBounds(this.storage.getSettings().mainBounds)
      : (this.restingMainBounds ?? oldWin.getBounds())

    const nextWin = this.buildMainBrowserWindow(bounds, usesTransparentSurface)
    this.pendingMainWindow = nextWin

    this.disableNativeTransitions(nextWin)
    this.applyMainAppearance(nextWin, true, usesTransparentSurface)

    nextWin.once('ready-to-show', () => {
      if (this.pendingMainWindow !== nextWin || this.mainWindowGen !== gen || nextWin.isDestroyed()) {
        if (!nextWin.isDestroyed()) nextWin.destroy()
        return
      }
      this.pendingMainWindow = null

      const prevWin = this.getMainWindow()
      this.previewThemeDraft = null
      this.destroyTopperWindow()

      this.mainWindow = nextWin
      this.mainUsesTransparentSurface = usesTransparentSurface
      this.mainFocused = wasFocused
      this.restingMainBounds = { ...bounds }
      this.attachMainWindowListeners(nextWin)
      this.disableNativeTransitions(nextWin)
      this.applyMainAppearance(nextWin, true, usesTransparentSurface)

      if (wasMaximized) {
        nextWin.maximize()
      }
      if (wasVisible) {
        if (wasFocused) {
          nextWin.show()
          nextWin.focus()
        } else {
          nextWin.showInactive()
        }
      }
      this.mainFocused = nextWin.isFocused()
      this.applyMainAppearance(nextWin)
      this.syncTopperWindow()

      if (prevWin && prevWin !== nextWin && !prevWin.isDestroyed()) {
        prevWin.destroy()
      }
    })

    nextWin.on('closed', () => {
      if (this.pendingMainWindow === nextWin) {
        this.pendingMainWindow = null
      }
    })

    this.loadRendererEntry(nextWin, 'index.html')
  }

  // -------------------- Topper Sticker Overlay --------------------

  private ensureTopperWindow(mainWin: BrowserWindow): BrowserWindow {
    const existing = this.getTopperWindow()
    if (existing) return existing

    const b = mainWin.getBounds()
    const win = new BrowserWindow({
      x: b.x,
      y: b.y - (TOPPER_HEIGHT - TOPPER_OVERLAP_PX),
      width: b.width,
      height: TOPPER_HEIGHT,
      parent: mainWin,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      skipTaskbar: true,
      focusable: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      show: false,
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })

    win.setIgnoreMouseEvents(true)
    attachSafeNavigationGuards(win)
    this.topperReady = false

    win.once('ready-to-show', () => {
      if (win.isDestroyed()) return
      this.topperReady = true
      if (this.previewThemeDraft && !win.webContents.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.EVENT_STATE_SYNC, {
          previewTheme: this.previewThemeDraft,
          reason: 'theme-preview-draft'
        } satisfies StateSyncPayload)
      }
      this.syncTopperWindow()
    })

    win.on('closed', () => {
      this.topperWindow = null
      this.topperReady = false
    })

    this.topperWindow = win
    this.loadRendererEntry(win, 'topper.html')
    return win
  }

  syncTopperWindow(): void {
    if (this.isQuitting) {
      const existing = this.getTopperWindow()
      if (existing && existing.isVisible()) {
        existing.hide()
      }
      return
    }

    const mainWin = this.getMainWindow()
    const effectiveTheme = this.getEffectiveTheme()
    const hasSticker = Boolean(
      effectiveTheme?.sticker.enabled && effectiveTheme.sticker.headerStickerUrl
    )
    const shouldShow =
      Boolean(mainWin) &&
      mainWin!.isVisible() &&
      !mainWin!.isMinimized() &&
      !mainWin!.isMaximized() &&
      hasSticker

    if (!shouldShow || !mainWin) {
      const existing = this.getTopperWindow()
      if (existing && existing.isVisible()) {
        existing.hide()
      }
      return
    }

    const topper = this.ensureTopperWindow(mainWin)
    const b = mainWin.getBounds()
    const target = {
      x: b.x,
      y: b.y - (TOPPER_HEIGHT - TOPPER_OVERLAP_PX),
      width: b.width,
      height: TOPPER_HEIGHT
    }
    const cur = topper.getBounds()
    if (
      cur.x !== target.x ||
      cur.y !== target.y ||
      cur.width !== target.width ||
      cur.height !== target.height
    ) {
      topper.setBounds(target)
    }
    if (this.topperReady && !topper.isVisible()) {
      topper.showInactive()
    }
  }

  private destroyTopperWindow(): void {
    const topper = this.getTopperWindow()
    this.topperWindow = null
    this.topperReady = false
    if (topper && !topper.isDestroyed()) {
      topper.destroy()
    }
  }

  private clampMainBounds(bounds: { x?: number; y?: number; width: number; height: number }): {
    x: number
    y: number
    width: number
    height: number
  } {
    const primary = screen.getPrimaryDisplay().workArea
    const width = clamp(bounds.width || 780, 360, Math.max(360, primary.width))
    const height = clamp(bounds.height || 620, 360, Math.max(360, primary.height))

    if (typeof bounds.x === 'number' && typeof bounds.y === 'number') {
      const targetDisplay = screen.getDisplayMatching({
        x: bounds.x,
        y: bounds.y,
        width,
        height
      })
      const area = targetDisplay.workArea
      const x = clamp(bounds.x, area.x - width + 120, area.x + area.width - 120)
      const y = clamp(bounds.y, area.y, area.y + area.height - 80)
      return { x, y, width, height }
    }

    const x = Math.round(primary.x + (primary.width - width) / 2)
    const y = Math.max(primary.y + 136, Math.round(primary.y + (primary.height - height) / 2 + 32))
    return { x, y, width, height }
  }

  private scheduleSaveMainBounds(): void {
    if (this.isAnimatingTransition) return
    if (this.mainBoundsTimer) clearTimeout(this.mainBoundsTimer)
    this.mainBoundsTimer = setTimeout(() => {
      this.mainBoundsTimer = null
      if (this.isAnimatingTransition) return
      const win = this.getMainWindow()
      if (!win || win.isMinimized() || win.isMaximized()) return
      const b = win.getBounds()
      this.restingMainBounds = { ...b }
      void this.storage.updateSettings({
        mainBounds: { x: b.x, y: b.y, width: b.width, height: b.height }
      })
    }, BOUNDS_SAVE_DEBOUNCE_MS)
  }

  private scheduleSmartBlurCollapse(): void {
    if (this.blurTimer) clearTimeout(this.blurTimer)
    this.blurTimer = setTimeout(() => {
      this.blurTimer = null
      if (this.isQuitting) return
      if (this.modalLockCount > 0) return
      if (this.storage.getSettings().pinned) return
      if (BrowserWindow.getFocusedWindow() !== null) return
      const win = this.getMainWindow()
      if (!win || !win.isVisible()) return
      this.collapseToBall()
    }, BLUR_COLLAPSE_DELAY_MS)
  }

  async togglePinned(): Promise<boolean> {
    const current = this.storage.getSettings().pinned
    const next = !current
    const updated = await this.storage.updateSettings({ pinned: next })
    const win = this.getMainWindow()
    if (win) {
      win.setAlwaysOnTop(next)
    }
    this.broadcastStateSync({ settings: updated, reason: 'toggle-pinned' })
    return next
  }

  syncPinnedFromSettings(pinned: boolean): void {
    const win = this.getMainWindow()
    if (win) {
      win.setAlwaysOnTop(pinned)
    }
  }

  minimizeMainWindow(): void {
    this.getMainWindow()?.minimize()
  }

  toggleMaximizeMainWindow(): void {
    const win = this.getMainWindow()
    if (!win) return
    if (win.isMaximized()) {
      win.unmaximize()
    } else {
      win.maximize()
    }
  }

  hideMainWindow(): void {
    this.getMainWindow()?.hide()
  }

  resetWindowPositions(): void {
    this.cancelTransition()
    this.cancelDockedPeek()
    const area = screen.getPrimaryDisplay().workArea
    const width = 780
    const height = 620
    const x = Math.round(area.x + (area.width - width) / 2)
    const y = Math.max(area.y + 136, Math.round(area.y + (area.height - height) / 2 + 32))

    this.restingMainBounds = { x, y, width, height }
    const main = this.getMainWindow()
    if (main) {
      if (main.isMaximized()) main.unmaximize()
      main.setBounds({ x, y, width, height })
      this.mainFocused = true
      this.applyMainAppearance(main)
      main.show()
      main.focus()
      this.syncTopperWindow()
    }

    this.dockEdge = null
    this.ballHovered = false
    const ballX = Math.round(area.x + area.width - BALL_SIZE - 10)
    const ballY = Math.round(area.y + area.height - BALL_SIZE - 58)
    this.lastBallAnchorY = ballY

    const ball = this.getBallWindow()
    if (ball) {
      ball.setPosition(ballX, ballY)
    }

    void this.storage
      .updateSettings({
        mainBounds: { x, y, width, height },
        ballPosition: { x: ballX, y: ballY }
      })
      .then((settings) => {
        this.broadcastStateSync({ settings, reason: 'reset-bounds' })
      })
  }

  // -------------------- Floating Ball --------------------

  private computeInitialBallPosition(): { x: number; y: number } {
    const settings = this.storage.getSettings()
    const saved = settings.ballPosition
    if (saved) {
      const display = screen.getDisplayNearestPoint(saved)
      const area = display.workArea
      const y = clamp(saved.y, area.y, area.y + area.height - BALL_SIZE)
      const leftDist = saved.x - area.x
      const rightDist = area.x + area.width - (saved.x + BALL_SIZE)
      if (leftDist <= BALL_DOCK_THRESHOLD) {
        this.dockEdge = 'left'
        this.lastBallAnchorY = y
        return { x: area.x - (BALL_SIZE - BALL_PEEK_VISIBLE), y }
      }
      if (rightDist <= BALL_DOCK_THRESHOLD) {
        this.dockEdge = 'right'
        this.lastBallAnchorY = y
        return { x: area.x + area.width - BALL_PEEK_VISIBLE, y }
      }
      this.dockEdge = null
      this.lastBallAnchorY = y
      return {
        x: clamp(saved.x, area.x, area.x + area.width - BALL_SIZE),
        y
      }
    }

    const area = screen.getPrimaryDisplay().workArea
    const x = Math.round(area.x + area.width - BALL_SIZE - 10)
    const y = Math.round(area.y + area.height - BALL_SIZE - 58)
    this.dockEdge = null
    this.lastBallAnchorY = y
    return { x, y }
  }

  private ensureBallWindow(): BrowserWindow {
    const existing = this.getBallWindow()
    if (existing) return existing

    const pos = this.computeInitialBallPosition()
    const win = new BrowserWindow({
      x: pos.x,
      y: pos.y,
      width: BALL_SIZE,
      height: BALL_SIZE,
      frame: false,
      transparent: true,
      thickFrame: false,
      roundedCorners: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      maximizable: false,
      minimizable: false,
      hasShadow: false,
      show: false,
      backgroundColor: '#00000000',
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })

    attachSafeNavigationGuards(win)
    this.disableNativeTransitions(win)
    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) {
        this.disableNativeTransitions(win)
      }
    })
    win.on('closed', () => {
      this.ballWindow = null
    })

    this.ballWindow = win
    this.loadRendererEntry(win, 'ball.html')
    return win
  }

  private computeGlideVector(
    mainBounds: Electron.Rectangle,
    ballBounds: Electron.Rectangle,
    distancePx: number
  ): { dx: number; dy: number } {
    const mainCx = mainBounds.x + mainBounds.width / 2
    const mainCy = mainBounds.y + mainBounds.height / 2
    const ballCx = ballBounds.x + ballBounds.width / 2
    const ballCy = ballBounds.y + ballBounds.height / 2
    const vx = ballCx - mainCx
    const vy = ballCy - mainCy
    const len = Math.hypot(vx, vy)
    if (len < 1) {
      return { dx: distancePx, dy: 0 }
    }
    return {
      dx: Math.round((vx / len) * distancePx),
      dy: Math.round((vy / len) * distancePx)
    }
  }

  private clampGlideOrigin(
    targetX: number,
    targetY: number,
    width: number,
    height: number
  ): { x: number; y: number } {
    const area = screen.getDisplayMatching({ x: targetX, y: targetY, width, height }).bounds
    return {
      x: clamp(Math.round(targetX), area.x - width + 120, area.x + area.width - 120),
      y: clamp(Math.round(targetY), area.y - 40, area.y + area.height - 80)
    }
  }

  private sendBallTransitionEvent(ball: BrowserWindow, reason: 'ball-arrive' | 'ball-launch'): void {
    if (ball.isDestroyed() || ball.webContents.isDestroyed()) return
    ball.webContents.send(IPC_CHANNELS.EVENT_STATE_SYNC, {
      reason
    } satisfies StateSyncPayload)
  }

  private getDockedBallX(area: Electron.Rectangle, edge: 'left' | 'right', fullyVisible: boolean): number {
    if (edge === 'left') {
      return fullyVisible ? area.x : area.x - (BALL_SIZE - BALL_PEEK_VISIBLE)
    }
    return fullyVisible ? area.x + area.width - BALL_SIZE : area.x + area.width - BALL_PEEK_VISIBLE
  }

  private triggerDockedPeekOut(ball: BrowserWindow): void {
    if (this.dockEdge === null || ball.isDestroyed()) return
    this.cancelDockedPeek()

    const bounds = ball.getBounds()
    const y = this.lastBallAnchorY ?? bounds.y
    const area = screen.getDisplayNearestPoint({
      x: Math.round(bounds.x + BALL_SIZE / 2),
      y: Math.round(y + BALL_SIZE / 2)
    }).workArea
    const clampedY = clamp(y, area.y, area.y + area.height - BALL_SIZE)
    const visibleX = this.getDockedBallX(area, this.dockEdge, true)
    ball.setBounds({ x: visibleX, y: clampedY, width: BALL_SIZE, height: BALL_SIZE })
    this.isDockedPeeking = true

    this.dockedPeekTimer = setTimeout(() => {
      this.dockedPeekTimer = null
      this.isDockedPeeking = false
      const currentBall = this.getBallWindow()
      if (!currentBall || this.isQuitting || this.ballHovered || this.dockEdge === null) return
      const curBounds = currentBall.getBounds()
      const curY = this.lastBallAnchorY ?? curBounds.y
      const curArea = screen.getDisplayNearestPoint({
        x: Math.round(curBounds.x + BALL_SIZE / 2),
        y: Math.round(curY + BALL_SIZE / 2)
      }).workArea
      const tuckedX = this.getDockedBallX(curArea, this.dockEdge, false)
      currentBall.setBounds({
        x: tuckedX,
        y: clamp(curY, curArea.y, curArea.y + curArea.height - BALL_SIZE),
        width: BALL_SIZE,
        height: BALL_SIZE
      })
    }, DOCKED_PEEK_HOLD_MS)
  }

  collapseToBall(): void {
    const seq = ++this.transitionSeq
    if (this.transitionTimer) {
      clearInterval(this.transitionTimer)
      this.transitionTimer = null
    }
    if (this.ballArriveTimer) {
      clearTimeout(this.ballArriveTimer)
      this.ballArriveTimer = null
    }
    if (this.ballHideTimer) {
      clearTimeout(this.ballHideTimer)
      this.ballHideTimer = null
    }
    if (this.blurTimer) {
      clearTimeout(this.blurTimer)
      this.blurTimer = null
    }
    this.cancelDockedPeek()

    // Hide topper immediately so it never trails behind the collapsing panel.
    const topper = this.getTopperWindow()
    if (topper && topper.isVisible()) {
      topper.hide()
    }

    const ball = this.ensureBallWindow()
    const main = this.getMainWindow()
    const triggerBallArrival = (): void => {
      const currentBall = this.getBallWindow()
      if (!currentBall || this.isQuitting) return
      if (this.dockEdge !== null) {
        this.triggerDockedPeekOut(currentBall)
      }
      if (!currentBall.isVisible()) {
        currentBall.showInactive()
      }
      this.sendBallTransitionEvent(currentBall, 'ball-arrive')
    }

    if (!main || !main.isVisible() || main.isMinimized()) {
      this.isAnimatingTransition = false
      this.transitionDirection = null
      triggerBallArrival()
      return
    }

    const canGlideBounds = !main.isMaximized()
    const restBounds = canGlideBounds ? (this.restingMainBounds ?? main.getBounds()) : null
    if (restBounds) {
      this.restingMainBounds = { ...restBounds }
    }
    const startBounds = canGlideBounds ? main.getBounds() : null
    const ballBounds = ball.getBounds()
    const glide = restBounds
      ? this.computeGlideVector(restBounds, ballBounds, COLLAPSE_GLIDE_PX)
      : { dx: 0, dy: 0 }
    const endOrigin = restBounds
      ? this.clampGlideOrigin(
          restBounds.x + glide.dx,
          restBounds.y + glide.dy,
          restBounds.width,
          restBounds.height
        )
      : null

    const startOpacity =
      appliedOpacityByWin.get(main) ??
      computeTargetOpacity(this.getEffectiveTheme(), this.storage.getSettings(), this.mainFocused)
    const endOpacity = 0.02

    this.disableNativeTransitions(main)
    this.isAnimatingTransition = true
    this.transitionDirection = 'collapsing'

    let ballArrived = false
    this.ballArriveTimer = setTimeout(() => {
      this.ballArriveTimer = null
      if (seq !== this.transitionSeq || this.isQuitting) return
      ballArrived = true
      triggerBallArrival()
    }, BALL_ARRIVE_TRIGGER_MS)

    const startTime = Date.now()
    this.transitionTimer = setInterval(() => {
      if (seq !== this.transitionSeq || this.isQuitting || main.isDestroyed()) {
        if (this.transitionTimer) {
          clearInterval(this.transitionTimer)
          this.transitionTimer = null
        }
        return
      }

      const rawT = clamp((Date.now() - startTime) / COLLAPSE_ANIM_MS, 0, 1)
      const eased = easeInOutCubic(rawT)

      if (canGlideBounds && startBounds && endOrigin) {
        main.setBounds({
          x: Math.round(startBounds.x + (endOrigin.x - startBounds.x) * eased),
          y: Math.round(startBounds.y + (endOrigin.y - startBounds.y) * eased),
          width: startBounds.width,
          height: startBounds.height
        })
      }
      setWindowOpacityImmediate(main, startOpacity + (endOpacity - startOpacity) * eased)

      if (rawT >= 1) {
        if (this.transitionTimer) {
          clearInterval(this.transitionTimer)
          this.transitionTimer = null
        }
        if (this.ballArriveTimer) {
          clearTimeout(this.ballArriveTimer)
          this.ballArriveTimer = null
        }
        main.hide()
        // Restore exact resting bounds while hidden so next expand always lands with 0px drift.
        if (canGlideBounds && restBounds) {
          main.setBounds(restBounds)
        }
        this.isAnimatingTransition = false
        this.transitionDirection = null
        if (!ballArrived) {
          triggerBallArrival()
        }
      }
    }, ANIM_FRAME_MS)
  }

  expandFromBall(): void {
    const seq = ++this.transitionSeq
    if (this.transitionTimer) {
      clearInterval(this.transitionTimer)
      this.transitionTimer = null
    }
    if (this.ballArriveTimer) {
      clearTimeout(this.ballArriveTimer)
      this.ballArriveTimer = null
    }
    if (this.ballHideTimer) {
      clearTimeout(this.ballHideTimer)
      this.ballHideTimer = null
    }
    if (this.blurTimer) {
      clearTimeout(this.blurTimer)
      this.blurTimer = null
    }
    this.cancelDockedPeek()

    const ball = this.getBallWindow()
    if (ball && ball.isVisible()) {
      this.sendBallTransitionEvent(ball, 'ball-launch')
      this.ballHideTimer = setTimeout(() => {
        this.ballHideTimer = null
        if (seq !== this.transitionSeq || this.isQuitting) return
        const currentBall = this.getBallWindow()
        if (currentBall && currentBall.isVisible()) {
          currentBall.hide()
        }
        this.ballHovered = false
      }, BALL_LAUNCH_HIDE_DELAY_MS)
    } else if (ball) {
      ball.hide()
      this.ballHovered = false
    }

    const hadMain = Boolean(this.getMainWindow())
    const main = this.getMainWindow() ?? this.createMainWindow()
    if (!hadMain) {
      // Freshly created main window will show itself cleanly in ready-to-show.
      this.isAnimatingTransition = false
      this.transitionDirection = null
      return
    }

    if (main.isMinimized()) {
      main.restore()
    }

    const wasVisible = main.isVisible()
    const canGlideBounds = !main.isMaximized()
    const rawRestBounds = canGlideBounds
      ? (this.restingMainBounds ?? main.getBounds())
      : null
    const restBounds = rawRestBounds ? this.clampMainBounds(rawRestBounds) : null
    if (restBounds) {
      this.restingMainBounds = { ...restBounds }
    }

    const targetOpacity = computeTargetOpacity(
      this.getEffectiveTheme(),
      this.storage.getSettings(),
      true
    )

    let startBounds: Electron.Rectangle | null = null
    let startOpacity = 0.08
    if (wasVisible) {
      startBounds = canGlideBounds ? main.getBounds() : null
      startOpacity = clamp(appliedOpacityByWin.get(main) ?? 0.08, 0.08, targetOpacity)
    } else if (canGlideBounds && restBounds) {
      const ballBounds = ball?.getBounds()
      const glide = ballBounds
        ? this.computeGlideVector(restBounds, ballBounds, EXPAND_GLIDE_PX)
        : { dx: 0, dy: EXPAND_GLIDE_PX }
      const origin = this.clampGlideOrigin(
        restBounds.x + glide.dx,
        restBounds.y + glide.dy,
        restBounds.width,
        restBounds.height
      )
      startBounds = {
        x: origin.x,
        y: origin.y,
        width: restBounds.width,
        height: restBounds.height
      }
    }

    // Set focused state, backdrop, and initial opacity BEFORE showing so Win11 / focus never double-flashes.
    this.isAnimatingTransition = true
    this.transitionDirection = 'expanding'
    this.mainFocused = true
    this.disableNativeTransitions(main)
    this.applyMainAppearance(main, false, undefined, false)

    if (!wasVisible) {
      if (canGlideBounds && startBounds) {
        main.setBounds(startBounds)
      }
      setWindowOpacityImmediate(main, startOpacity, true)
      main.show()
      main.focus()
    } else {
      main.focus()
    }

    const startTime = Date.now()
    this.transitionTimer = setInterval(() => {
      if (seq !== this.transitionSeq || this.isQuitting || main.isDestroyed()) {
        if (this.transitionTimer) {
          clearInterval(this.transitionTimer)
          this.transitionTimer = null
        }
        return
      }

      const rawT = clamp((Date.now() - startTime) / EXPAND_ANIM_MS, 0, 1)
      const eased = easeOutCubic(rawT)

      if (canGlideBounds && startBounds && restBounds) {
        main.setBounds({
          x: Math.round(startBounds.x + (restBounds.x - startBounds.x) * eased),
          y: Math.round(startBounds.y + (restBounds.y - startBounds.y) * eased),
          width: restBounds.width,
          height: restBounds.height
        })
      }
      setWindowOpacityImmediate(main, startOpacity + (targetOpacity - startOpacity) * eased)

      if (rawT >= 1) {
        if (this.transitionTimer) {
          clearInterval(this.transitionTimer)
          this.transitionTimer = null
        }
        if (canGlideBounds && restBounds) {
          main.setBounds(restBounds)
        }
        setWindowOpacityImmediate(main, targetOpacity, true)
        this.isAnimatingTransition = false
        this.transitionDirection = null
        this.mainFocused = main.isFocused()
        if (!this.mainFocused) {
          this.applyMainAppearance(main)
        }
        this.syncTopperWindow()
      }
    }, ANIM_FRAME_MS)
  }

  togglePanelAndBall(): void {
    if (this.transitionDirection === 'collapsing') {
      this.expandFromBall()
      return
    }
    if (this.transitionDirection === 'expanding') {
      this.collapseToBall()
      return
    }
    const main = this.getMainWindow()
    if (main && main.isVisible() && !main.isMinimized()) {
      this.collapseToBall()
    } else {
      this.expandFromBall()
    }
  }

  moveBall(x: number, y: number): void {
    this.cancelDockedPeek()
    const ball = this.getBallWindow()
    if (!ball) return

    const center = { x: Math.round(x + BALL_SIZE / 2), y: Math.round(y + BALL_SIZE / 2) }
    const area = screen.getDisplayNearestPoint(center).workArea
    const clampedY = clamp(Math.round(y), area.y, area.y + area.height - BALL_SIZE)
    this.lastBallAnchorY = clampedY

    let finalX = Math.round(x)
    const distLeft = finalX - area.x
    const distRight = area.x + area.width - (finalX + BALL_SIZE)

    if (distLeft <= BALL_DOCK_THRESHOLD) {
      this.dockEdge = 'left'
      finalX = this.ballHovered ? area.x : area.x - (BALL_SIZE - BALL_PEEK_VISIBLE)
    } else if (distRight <= BALL_DOCK_THRESHOLD) {
      this.dockEdge = 'right'
      finalX = this.ballHovered
        ? area.x + area.width - BALL_SIZE
        : area.x + area.width - BALL_PEEK_VISIBLE
    } else {
      this.dockEdge = null
      finalX = clamp(finalX, area.x, area.x + area.width - BALL_SIZE)
    }

    ball.setBounds({ x: finalX, y: clampedY, width: BALL_SIZE, height: BALL_SIZE })

    if (this.ballPosTimer) clearTimeout(this.ballPosTimer)
    this.ballPosTimer = setTimeout(() => {
      this.ballPosTimer = null
      void this.storage.updateSettings({
        ballPosition: { x: finalX, y: clampedY }
      })
    }, BOUNDS_SAVE_DEBOUNCE_MS)
  }

  setBallHover(hovered: boolean): void {
    this.ballHovered = hovered
    if (hovered) {
      this.cancelDockedPeek()
    }
    const ball = this.getBallWindow()
    if (!ball || this.dockEdge === null) return

    const bounds = ball.getBounds()
    const y = this.lastBallAnchorY ?? bounds.y
    const area = screen.getDisplayNearestPoint({
      x: Math.round(bounds.x + BALL_SIZE / 2),
      y: Math.round(y + BALL_SIZE / 2)
    }).workArea

    const targetX = this.getDockedBallX(area, this.dockEdge, hovered || this.isDockedPeeking)
    ball.setBounds({ x: targetX, y: clamp(y, area.y, area.y + area.height - BALL_SIZE), width: BALL_SIZE, height: BALL_SIZE })
  }

  showBallContextMenu(): void {
    const ball = this.getBallWindow()
    const pinned = this.storage.getSettings().pinned

    const menu = Menu.buildFromTemplate([
      {
        label: '展开主面板',
        click: () => this.expandFromBall()
      },
      {
        label: '新建随记',
        click: () => {
          void this.callbacks.onQuickCreateNote()
        }
      },
      {
        label: '捕获剪贴板图片',
        click: () => {
          void this.callbacks.onCaptureClipboardImage()
        }
      },
      { type: 'separator' },
      {
        label: '锁定置顶',
        type: 'checkbox',
        checked: pinned,
        click: () => {
          void this.togglePinned()
        }
      },
      {
        label: '解除所有副窗鼠标穿透',
        click: () => this.unlockAllPinCards()
      },
      { type: 'separator' },
      {
        label: '退出程序',
        click: () => this.callbacks.onQuitApp()
      }
    ])

    menu.popup({ window: ball ?? undefined })
  }

  // -------------------- Pin Card Pool --------------------

  listPinCards(): PinCardPayload[] {
    return Array.from(this.pinCards.values()).map((entry) => ({ ...entry.payload }))
  }

  openPinCard(input: OpenPinCardInput): PinCardPayload {
    const pinId = randomUUID()
    const defaultWidth = input.kind === 'image' ? 360 : 320
    const defaultHeight = input.kind === 'image' ? 280 : 240
    const width = clamp(Math.round(input.width ?? defaultWidth), 160, 1400)
    const height = clamp(Math.round(input.height ?? defaultHeight), 120, 1000)

    const payload: PinCardPayload = {
      pinId,
      kind: input.kind,
      title: input.title || (input.kind === 'image' ? '钉图挂看' : '钉选随记'),
      mediaId: input.mediaId,
      mediaUrl: input.mediaUrl,
      markdownContent: input.markdownContent,
      opacity: clamp(input.opacity ?? 1, 0.2, 1),
      clickThrough: Boolean(input.clickThrough ?? false),
      alwaysOnTop: input.alwaysOnTop ?? true,
      width,
      height
    }

    const offset = (this.pinCards.size % 6) * 28
    const area = screen.getPrimaryDisplay().workArea
    const x = clamp(area.x + area.width - width - 60 - offset, area.x, area.x + area.width - width)
    const y = clamp(area.y + 60 + offset, area.y, area.y + area.height - height)

    const win = new BrowserWindow({
      x,
      y,
      width,
      height,
      minWidth: 160,
      minHeight: 100,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      alwaysOnTop: payload.alwaysOnTop,
      skipTaskbar: true,
      resizable: true,
      hasShadow: true,
      show: false,
      webPreferences: {
        preload: this.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    })

    attachSafeNavigationGuards(win)
    win.setOpacity(payload.opacity)
    if (payload.clickThrough) {
      win.setIgnoreMouseEvents(true, { forward: true })
    }

    win.once('ready-to-show', () => {
      if (!win.isDestroyed()) {
        win.showInactive()
      }
    })

    win.on('closed', () => {
      this.pinCards.delete(pinId)
      this.broadcastStateSync({ pinCards: this.listPinCards(), reason: 'pin-closed' })
    })

    this.pinCards.set(pinId, { win, payload })
    this.loadRendererEntry(win, 'pin.html', { pinId })
    this.broadcastStateSync({ pinCards: this.listPinCards(), reason: 'pin-opened' })
    return { ...payload }
  }

  getPinCardInit(pinId: string): PinCardPayload | null {
    const entry = this.pinCards.get(pinId)
    return entry ? { ...entry.payload } : null
  }

  updatePinCard(pinId: string, patch: PinCardUpdatePatch): PinCardPayload | null {
    const entry = this.pinCards.get(pinId)
    if (!entry || entry.win.isDestroyed()) return null

    const next: PinCardPayload = {
      ...entry.payload,
      ...(typeof patch.title === 'string' ? { title: patch.title } : {}),
      ...(typeof patch.markdownContent === 'string'
        ? { markdownContent: patch.markdownContent }
        : {}),
      ...(typeof patch.opacity === 'number' ? { opacity: clamp(patch.opacity, 0.2, 1) } : {}),
      ...(typeof patch.clickThrough === 'boolean' ? { clickThrough: patch.clickThrough } : {}),
      ...(typeof patch.alwaysOnTop === 'boolean' ? { alwaysOnTop: patch.alwaysOnTop } : {}),
      ...(typeof patch.width === 'number' ? { width: clamp(Math.round(patch.width), 160, 1400) } : {}),
      ...(typeof patch.height === 'number' ? { height: clamp(Math.round(patch.height), 100, 1000) } : {})
    }

    entry.payload = next
    entry.win.setOpacity(next.opacity)
    entry.win.setAlwaysOnTop(next.alwaysOnTop)
    entry.win.setIgnoreMouseEvents(next.clickThrough, next.clickThrough ? { forward: true } : undefined)

    if (typeof patch.width === 'number' || typeof patch.height === 'number') {
      entry.win.setSize(next.width, next.height)
    }

    entry.win.webContents.send(IPC_CHANNELS.EVENT_PIN_CARD_SYNC, { ...next })
    this.broadcastStateSync({ pinCards: this.listPinCards(), reason: 'pin-updated' })
    return { ...next }
  }

  setPinCardIgnoreMouse(pinId: string, ignore: boolean): void {
    const entry = this.pinCards.get(pinId)
    if (!entry || entry.win.isDestroyed()) return
    entry.win.setIgnoreMouseEvents(ignore, ignore ? { forward: true } : undefined)
  }

  unlockAllPinCards(): number {
    let unlocked = 0
    for (const entry of this.pinCards.values()) {
      if (entry.win.isDestroyed()) continue
      if (entry.payload.clickThrough) {
        entry.payload.clickThrough = false
        unlocked++
      }
      entry.win.setIgnoreMouseEvents(false)
      entry.win.webContents.send(IPC_CHANNELS.EVENT_PIN_CARD_SYNC, { ...entry.payload })
    }
    this.broadcastStateSync({ pinCards: this.listPinCards(), reason: 'pin-unlock-all' })
    this.broadcastToast({
      message: unlocked > 0 ? `已解除 ${unlocked} 个副窗的鼠标穿透` : '当前没有处于穿透状态的副窗',
      level: unlocked > 0 ? 'success' : 'info'
    })
    return unlocked
  }

  closePinCard(pinId: string): void {
    const entry = this.pinCards.get(pinId)
    if (!entry) return
    this.pinCards.delete(pinId)
    if (!entry.win.isDestroyed()) {
      entry.win.close()
    }
    this.broadcastStateSync({ pinCards: this.listPinCards(), reason: 'pin-closed' })
  }

  // -------------------- Broadcast Helpers --------------------

  broadcastStateSync(payload: StateSyncPayload): void {
    const targets: BrowserWindow[] = []
    const main = this.getMainWindow()
    const topper = this.getTopperWindow()
    const ball = this.getBallWindow()
    if (main) targets.push(main)
    if (topper) targets.push(topper)
    if (ball) targets.push(ball)
    for (const entry of this.pinCards.values()) {
      if (!entry.win.isDestroyed()) {
        targets.push(entry.win)
      }
    }

    for (const win of targets) {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.EVENT_STATE_SYNC, payload)
      }
    }
  }

  broadcastToast(payload: ToastPayload): void {
    const targets: BrowserWindow[] = []
    const main = this.getMainWindow()
    const ball = this.getBallWindow()
    if (main) targets.push(main)
    if (ball) targets.push(ball)

    for (const win of targets) {
      if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.EVENT_TOAST, payload)
      }
    }
  }

  destroyAll(): void {
    this.clearTimers()
    for (const entry of this.pinCards.values()) {
      if (!entry.win.isDestroyed()) {
        entry.win.destroy()
      }
    }
    this.pinCards.clear()
    this.destroyTopperWindow()
    if (this.pendingMainWindow && !this.pendingMainWindow.isDestroyed()) {
      this.pendingMainWindow.destroy()
      this.pendingMainWindow = null
    }
    const ball = this.getBallWindow()
    if (ball) ball.destroy()
    const main = this.getMainWindow()
    if (main) main.destroy()
  }
}
