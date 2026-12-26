import { existsSync } from 'node:fs'
import * as path from 'node:path'
import { app, globalShortcut, Menu, nativeImage, Tray } from 'electron'

const FALLBACK_TOGGLE_HOTKEY = 'CommandOrControl+Alt+N'
const FALLBACK_RELAY_HOTKEY = 'CommandOrControl+Shift+Alt+V'

export interface HotkeyTrayCallbacks {
  onTogglePanel: () => void
  onRelayClipboard: () => void
  onShowMainPanel: () => void
  onCollapseToBall: () => void
  onTogglePinned: () => void
  onUnlockAllPinCards: () => void
  onResetWindowPositions: () => void
  onToggleLaunchAtStartup: (enabled: boolean) => void
  onOpenDataDir: () => void
  onQuitApp: () => void
  getState: () => {
    pinned: boolean
    launchAtStartup: boolean
  }
  onHotkeyNotice?: (message: string, level: 'info' | 'warning') => void
}

export interface HotkeyRegistrationResult {
  toggleHotkey: string | null
  relayHotkey: string | null
  warnings: string[]
}

export class HotkeyTrayManager {
  private readonly iconPath: string
  private readonly callbacks: HotkeyTrayCallbacks
  private tray: Tray | null = null
  private registeredToggle: string | null = null
  private registeredRelay: string | null = null

  constructor(iconPath: string, callbacks: HotkeyTrayCallbacks) {
    this.iconPath = iconPath
    this.callbacks = callbacks
  }

  createTray(): void {
    if (this.tray && !this.tray.isDestroyed()) return

    let icon = nativeImage.createFromPath(this.iconPath)
    if (icon.isEmpty()) {
      icon = nativeImage.createEmpty()
    }

    const tray = new Tray(icon)
    tray.setToolTip('FloatPad 浮窗随记')
    tray.on('click', () => {
      this.callbacks.onTogglePanel()
    })
    tray.on('right-click', () => {
      this.refreshTrayMenu()
      tray.popUpContextMenu()
    })

    this.tray = tray
    this.refreshTrayMenu()
  }

  refreshTrayMenu(): void {
    if (!this.tray || this.tray.isDestroyed()) return
    const { pinned, launchAtStartup } = this.callbacks.getState()

    const menu = Menu.buildFromTemplate([
      {
        label: '显示主面板',
        click: () => this.callbacks.onShowMainPanel()
      },
      {
        label: '收起为悬浮球',
        click: () => this.callbacks.onCollapseToBall()
      },
      { type: 'separator' },
      {
        label: '锁定置顶',
        type: 'checkbox',
        checked: pinned,
        click: () => this.callbacks.onTogglePinned()
      },
      {
        label: '解除所有副窗鼠标穿透',
        click: () => this.callbacks.onUnlockAllPinCards()
      },
      {
        label: '重置窗口位置',
        click: () => this.callbacks.onResetWindowPositions()
      },
      { type: 'separator' },
      {
        label: '开机自启',
        type: 'checkbox',
        checked: launchAtStartup,
        click: (menuItem) => {
          this.callbacks.onToggleLaunchAtStartup(menuItem.checked)
        }
      },
      {
        label: '打开数据目录',
        click: () => this.callbacks.onOpenDataDir()
      },
      { type: 'separator' },
      {
        label: '退出程序',
        click: () => this.callbacks.onQuitApp()
      }
    ])

    this.tray.setContextMenu(menu)
  }

  private tryRegister(accelerator: string, handler: () => void): boolean {
    const trimmed = accelerator.trim()
    if (!trimmed) return false
    try {
      return globalShortcut.register(trimmed, handler)
    } catch {
      return false
    }
  }

  registerHotkeys(togglePreferred: string, relayPreferred: string): HotkeyRegistrationResult {
    this.unregisterHotkeys()
    const warnings: string[] = []

    const tryWithFallback = (
      label: string,
      preferred: string,
      fallback: string,
      handler: () => void
    ): string | null => {
      if (this.tryRegister(preferred, handler)) {
        return preferred
      }
      if (fallback.toLowerCase() !== preferred.toLowerCase() && this.tryRegister(fallback, handler)) {
        warnings.push(`${label}快捷键「${preferred}」被占用，已回退为「${fallback}」`)
        return fallback
      }
      warnings.push(`${label}快捷键「${preferred}」与备用键「${fallback}」均注册失败`)
      return null
    }

    this.registeredToggle = tryWithFallback(
      '呼出/收起',
      togglePreferred,
      FALLBACK_TOGGLE_HOTKEY,
      () => this.callbacks.onTogglePanel()
    )

    // Avoid registering the exact same accelerator twice.
    if (
      relayPreferred.trim().toLowerCase() === (this.registeredToggle ?? '').trim().toLowerCase()
    ) {
      this.registeredRelay = this.tryRegister(FALLBACK_RELAY_HOTKEY, () =>
        this.callbacks.onRelayClipboard()
      )
        ? FALLBACK_RELAY_HOTKEY
        : null
      if (this.registeredRelay) {
        warnings.push(`静默中转快捷键与主面板冲突，已回退为「${FALLBACK_RELAY_HOTKEY}」`)
      }
    } else {
      this.registeredRelay = tryWithFallback(
        '静默中转',
        relayPreferred,
        FALLBACK_RELAY_HOTKEY,
        () => this.callbacks.onRelayClipboard()
      )
    }

    for (const warning of warnings) {
      this.callbacks.onHotkeyNotice?.(warning, 'warning')
    }

    return {
      toggleHotkey: this.registeredToggle,
      relayHotkey: this.registeredRelay,
      warnings
    }
  }

  unregisterHotkeys(): void {
    if (this.registeredToggle) {
      try {
        globalShortcut.unregister(this.registeredToggle)
      } catch {
        // Ignore teardown failures.
      }
      this.registeredToggle = null
    }
    if (this.registeredRelay) {
      try {
        globalShortcut.unregister(this.registeredRelay)
      } catch {
        // Ignore teardown failures.
      }
      this.registeredRelay = null
    }
  }

  applyLaunchAtStartup(enabled: boolean): void {
    try {
      const execDir = path.dirname(process.execPath)
      const launcherPath = path.join(execDir, 'FloatPad.exe')
      if (process.platform === 'win32' && existsSync(launcherPath)) {
        app.setLoginItemSettings({
          openAtLogin: enabled,
          path: launcherPath
        })
        return
      }
      const profileDir = path.join(execDir, 'data', 'chromium-profile')
      app.setLoginItemSettings({
        openAtLogin: enabled,
        path: process.execPath,
        ...(process.platform === 'win32'
          ? { args: ['--no-sandbox', `--user-data-dir=${profileDir}`] }
          : {})
      })
    } catch {
      // Ignore on unsupported dev environments.
    }
  }

  dispose(): void {
    this.unregisterHotkeys()
    if (this.tray && !this.tray.isDestroyed()) {
      this.tray.destroy()
    }
    this.tray = null
  }
}
