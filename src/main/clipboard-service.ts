import { clipboard, nativeImage } from 'electron'
import { createHash } from 'node:crypto'
import * as fs from 'node:fs/promises'
import type {
  MediaItem,
  NoteItem,
  QuickDropPayload,
  QuickDropResult,
  StateSyncPayload,
  ToastPayload
} from '@shared/types'
import type { FloatPadStorage } from './storage'

const WATCH_INTERVAL_MS = 650

const IMAGE_FORMAT_HINTS = [
  'image/',
  'png',
  'jpeg',
  'jpg',
  'webp',
  'gif',
  'bmp',
  'tiff',
  'cf_bitmap',
  'cf_dib'
]

function hasImageFormat(formats: string[]): boolean {
  return formats.some((fmt) => {
    const lower = fmt.toLowerCase()
    return IMAGE_FORMAT_HINTS.some((hint) => lower.includes(hint))
  })
}

function computeFastImageDigest(img: Electron.NativeImage): string {
  const size = img.getSize()
  const bitmap = img.toBitmap()
  return createHash('sha256')
    .update(`${size.width}x${size.height}:`)
    .update(bitmap)
    .digest('hex')
}

function deriveQuickNoteTitle(text: string): string {
  const firstLine = text
    .split(/\r?\n/)
    .map((line) => line.replace(/^#+\s*/, '').trim())
    .find((line) => line.length > 0)
  if (!firstLine) return '中转随记'
  return firstLine.length > 28 ? `${firstLine.slice(0, 28)}…` : firstLine
}

export interface ClipboardServiceCallbacks {
  onStateSync: (payload: StateSyncPayload) => void
  onToast: (payload: ToastPayload) => void
}

export class ClipboardService {
  private readonly storage: FloatPadStorage
  private readonly callbacks: ClipboardServiceCallbacks
  private timer: NodeJS.Timeout | null = null
  private lastClipboardDigest: string | null = null
  private isTicking = false

  constructor(storage: FloatPadStorage, callbacks: ClipboardServiceCallbacks) {
    this.storage = storage
    this.callbacks = callbacks
  }

  startWatcher(): void {
    if (this.timer) return
    // Seed digest on startup so pre-existing clipboard image isn't unexpectedly imported on boot.
    this.seedCurrentDigest()
    this.timer = setInterval(() => {
      void this.tick()
    }, WATCH_INTERVAL_MS)
  }

  stopWatcher(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  syncWatcherState(enabled: boolean): void {
    if (enabled) {
      this.startWatcher()
    } else {
      this.stopWatcher()
    }
  }

  private seedCurrentDigest(): void {
    try {
      const formats = clipboard.availableFormats()
      if (!hasImageFormat(formats)) {
        this.lastClipboardDigest = null
        return
      }
      const img = clipboard.readImage()
      if (!img.isEmpty()) {
        this.lastClipboardDigest = computeFastImageDigest(img)
      }
    } catch {
      this.lastClipboardDigest = null
    }
  }

  private async tick(): Promise<void> {
    if (this.isTicking) return
    if (!this.storage.getSettings().autoCaptureClipboardImages) return

    this.isTicking = true
    try {
      const formats = clipboard.availableFormats()
      if (!hasImageFormat(formats)) {
        this.lastClipboardDigest = null
        return
      }

      const img = clipboard.readImage()
      if (img.isEmpty()) return

      const digest = computeFastImageDigest(img)
      if (digest === this.lastClipboardDigest) return
      this.lastClipboardDigest = digest

      const pngBytes = img.toPNG()
      if (pngBytes.length === 0) return

      const result = await this.storage.importMediaBytesDetailed({
        bytes: pngBytes,
        mimeType: 'image/png',
        label: '剪贴板截图'
      })

      this.callbacks.onStateSync({
        media: this.storage.listMedia(),
        reason: 'clipboard-auto'
      })

      if (!result.deduplicated) {
        this.callbacks.onToast({
          message: '已自动捕获剪贴板图片',
          level: 'info'
        })
      }
    } catch {
      // Never break polling loop on transient clipboard lock errors from other Windows apps.
    } finally {
      this.isTicking = false
    }
  }

  async captureClipboardImageNow(): Promise<MediaItem | null> {
    const img = clipboard.readImage()
    if (img.isEmpty()) {
      return null
    }
    this.lastClipboardDigest = computeFastImageDigest(img)
    const pngBytes = img.toPNG()
    if (pngBytes.length === 0) return null

    const result = await this.storage.importMediaBytesDetailed({
      bytes: pngBytes,
      mimeType: 'image/png',
      label: '剪贴板截图'
    })

    this.callbacks.onStateSync({
      media: this.storage.listMedia(),
      reason: 'clipboard-manual'
    })

    return result.item
  }

  async copyImage(mediaId: string): Promise<boolean> {
    const filePath = this.storage.resolveMediaFilePath(mediaId)
    if (!filePath) return false

    try {
      const buffer = await fs.readFile(filePath)
      let img = nativeImage.createFromBuffer(buffer)
      if (img.isEmpty()) {
        img = nativeImage.createFromPath(filePath)
      }
      if (img.isEmpty()) return false

      // Record digest BEFORE writing clipboard so the 650ms watcher never re-captures our own copy.
      this.lastClipboardDigest = computeFastImageDigest(img)

      // On Windows Chromium, clipboard.writeImage populates CF_DIB/CF_BITMAP and PNG formats cleanly.
      clipboard.writeImage(img)
      return true
    } catch {
      return false
    }
  }

  copyText(text: string): boolean {
    try {
      clipboard.writeText(text)
      return true
    } catch {
      return false
    }
  }

  async quickDropToFloatPad(payload: QuickDropPayload): Promise<QuickDropResult> {
    let importedMedia: MediaItem | null = null
    let createdNote: NoteItem | null = null

    if (payload.imageBytes && payload.imageBytes.byteLength > 0) {
      const result = await this.storage.importMediaBytesDetailed({
        bytes: payload.imageBytes,
        mimeType: payload.mimeType || 'image/png',
        fileName: payload.fileName,
        label: payload.source === 'relay-hotkey' ? '静默中转截图' : '拖入图片'
      })
      importedMedia = result.item
    }

    const trimmedText = payload.text?.trim() ?? ''
    if (trimmedText) {
      const body = importedMedia
        ? `![${importedMedia.label}](${importedMedia.mediaUrl})\n\n${trimmedText}`
        : trimmedText
      createdNote = await this.storage.createNote(deriveQuickNoteTitle(trimmedText), body)
    }

    let message = '未检测到可中转内容'
    if (createdNote && importedMedia) {
      message = '已中转图文并创建新随记'
    } else if (createdNote) {
      message = `已中转文本：${createdNote.title}`
    } else if (importedMedia) {
      message = '已中转图片到图片抽屉'
    }

    this.callbacks.onStateSync({
      ...(createdNote ? { notes: this.storage.listNotes() } : {}),
      ...(importedMedia ? { media: this.storage.listMedia() } : {}),
      reason: payload.source ?? 'quick-drop'
    })

    if (createdNote || importedMedia) {
      this.callbacks.onToast({ message, level: 'success' })
    } else {
      this.callbacks.onToast({ message, level: 'warning' })
    }

    return { createdNote, importedMedia, message }
  }

  /**
   * Silent relay hotkey handler: captures current clipboard image or text without stealing focus.
   */
  async handleRelayHotkey(): Promise<QuickDropResult> {
    try {
      const formats = clipboard.availableFormats()
      if (hasImageFormat(formats)) {
        const img = clipboard.readImage()
        if (!img.isEmpty()) {
          this.lastClipboardDigest = computeFastImageDigest(img)
          const pngBytes = img.toPNG()
          if (pngBytes.length > 0) {
            return this.quickDropToFloatPad({
              imageBytes: pngBytes,
              mimeType: 'image/png',
              source: 'relay-hotkey'
            })
          }
        }
      }

      const text = clipboard.readText()
      if (text && text.trim().length > 0) {
        return this.quickDropToFloatPad({
          text,
          source: 'relay-hotkey'
        })
      }

      const message = '剪贴板为空，未执行中转'
      this.callbacks.onToast({ message, level: 'info' })
      return { createdNote: null, importedMedia: null, message }
    } catch {
      const message = '读取剪贴板失败'
      this.callbacks.onToast({ message, level: 'error' })
      return { createdNote: null, importedMedia: null, message }
    }
  }
}
