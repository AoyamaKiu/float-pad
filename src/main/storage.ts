import { createHash, randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { unzipSync, zipSync } from 'fflate'
import { BUILTIN_THEMES, DEFAULT_SETTINGS, DEFAULT_THEME_ID } from '@shared/presets'
import { extractReferencedMediaIds } from '@shared/text-cleaners'
import { normalizeWallpaperTransform } from '@shared/wallpaper-style'
import type {
  AppSettings,
  ClearUnlockedMediaResult,
  DeleteMediaResult,
  ImportMediaBytesPayload,
  MediaItem,
  NoteItem,
  NoteSnapshot,
  NoteUpdatePatch,
  PickThemeAssetResult,
  ThemeAssetKind,
  ThemeProfile,
  TrashedNoteItem,
  UnfocusedBlurMode
} from '@shared/types'

export interface AppPaths {
  dataDir: string
  mediaDir: string
  thumbsDir: string
  themeAssetsDir: string
  presetsDir: string
  iconPath: string
  notesFile: string
  trashFile: string
  snapshotsFile: string
  mediaFile: string
  themesFile: string
  settingsFile: string
}

export interface ResolvePathsInput {
  envDataDir?: string
  isPackaged: boolean
  execPath: string
  appPath: string
  resourcesPath: string
}

export function resolveAppPaths(input: ResolvePathsInput): AppPaths {
  const envOverride = input.envDataDir?.trim()
  const dataDir = envOverride
    ? path.resolve(envOverride)
    : input.isPackaged
      ? path.join(path.dirname(input.execPath), 'data')
      : path.join(input.appPath, 'data')

  const devPresetsDir = path.join(input.appPath, 'resources', 'presets')
  const packagedPresetsDir = path.join(input.resourcesPath, 'presets')
  const presetsDir = input.isPackaged
    ? existsSync(packagedPresetsDir)
      ? packagedPresetsDir
      : devPresetsDir
    : existsSync(devPresetsDir)
      ? devPresetsDir
      : packagedPresetsDir

  const packagedIcon = path.join(input.resourcesPath, 'icon.ico')
  const devIcon = path.join(input.appPath, 'resources', 'icon.ico')
  const iconPath = input.isPackaged && existsSync(packagedIcon) ? packagedIcon : devIcon

  return {
    dataDir,
    mediaDir: path.join(dataDir, 'media'),
    thumbsDir: path.join(dataDir, 'thumbs'),
    themeAssetsDir: path.join(dataDir, 'theme-assets'),
    presetsDir,
    iconPath,
    notesFile: path.join(dataDir, 'notes.json'),
    trashFile: path.join(dataDir, 'trash.json'),
    snapshotsFile: path.join(dataDir, 'snapshots.json'),
    mediaFile: path.join(dataDir, 'media.json'),
    themesFile: path.join(dataDir, 'themes.json'),
    settingsFile: path.join(dataDir, 'settings.json')
  }
}

export interface ProcessedImageInfo {
  width: number
  height: number
  thumbPng: Buffer | null
}

export type ImageProcessor = (bytes: Buffer, ext: string) => ProcessedImageInfo

export interface ImportMediaResult {
  item: MediaItem
  deduplicated: boolean
}

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
  'image/avif': 'avif'
}

const EXT_TO_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif'
}

const MAX_THUMB_DIM = 260
const MAX_SNAPSHOTS_PER_NOTE = 30
const MAX_FONT_FAMILY_LENGTH = 200
const RENAME_MAX_RETRIES = 4
const RENAME_RETRY_DELAY_MS = 20

const WELCOME_NOTE_TITLE = '欢迎使用 FloatPad 浮窗随记'
const WELCOME_NOTE_CONTENT = `# 欢迎使用 FloatPad 浮窗随记

这是一个轻巧、便携、面向灵感中转与图文挂看的桌面毛玻璃浮窗工具。

## 核心亮点

- **三态无缝切换**：顶部可在 \`源码 / 预览 / 分栏\` 三种视图之间一键切换，分栏支持拖拽比例与同步滚动。
- **零跳变随手写 + 可选 IDE 开关**：日常默认是清爽极速草稿纸；开启 IDE 开关即可获得 Markdown 语法高亮、代码折叠、列表续行与快捷插入条。
- **Ctrl+V 剪贴板图片双向互插**：截图或复制图片后，支持自动捕获进底部图片抽屉，也可直接 \`Ctrl+V\` 或拖拽到光标处，自动按 SHA-256 去重并生成 \`floatpad://\` 流式缩略图。
- **智能图钉与悬浮球**：取消置顶后失焦自动收起为贴边悬浮球（支持磁吸隐藏与悬停探头）；弹出系统对话框期间自动锁定，绝不误收起。
- **独立图文穿透挂看窗**：任意图片或选中文本/公式/图表都能撕成独立置顶浮窗，支持透明度调节与鼠标穿透（系统托盘可一键解除所有副窗穿透）。
- **四层毛玻璃主题工坊**：内置 5 套精致预设（含「躯」主题），支持 Acrylic / Mica 材质、自定义壁纸、贴纸与 JSON 导入导出。

## 常用快捷键

- \`Alt+Space\`：呼出 / 收起主面板
- \`Ctrl+Alt+V\`：静默中转剪贴板内容（不抢前台焦点）
- \`Ctrl+Shift+P\`：将选中内容钉出为独立挂看窗

## 待办体验

- [x] 启动 FloatPad 浮窗随记
- [ ] 按 \`Ctrl+V\` 粘贴一张截图试试内联预览卡片
- [ ] 把右上角的图钉点亮或取消，体验失焦贴边悬浮球
- [ ] 打开主题工坊，切换「躯 · 深夜便利店」
`

let tmpSequence = 0

function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex')
}

function nowIso(): string {
  return new Date().toISOString()
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function normalizeExt(mimeType?: string, fileName?: string): string {
  const mimeKey = mimeType?.trim().toLowerCase() ?? ''
  if (mimeKey && MIME_TO_EXT[mimeKey]) {
    return MIME_TO_EXT[mimeKey]
  }
  if (fileName) {
    const ext = path.extname(fileName).replace(/^\./, '').toLowerCase()
    if (ext && EXT_TO_MIME[ext]) {
      return ext === 'jpeg' ? 'jpg' : ext
    }
  }
  return 'png'
}

function defaultImageProcessor(bytes: Buffer, ext: string): ProcessedImageInfo {
  if (ext === 'svg') {
    return { width: 0, height: 0, thumbPng: null }
  }
  try {
    // Lazy require keeps unit tests running cleanly in plain Node/Vitest without Electron runtime.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require('electron') as { nativeImage?: typeof import('electron').nativeImage }
    const nativeImage = electron?.nativeImage
    if (!nativeImage) {
      return { width: 0, height: 0, thumbPng: null }
    }
    const img = nativeImage.createFromBuffer(bytes)
    if (img.isEmpty()) {
      return { width: 0, height: 0, thumbPng: null }
    }
    const size = img.getSize()
    let thumbImg = img
    if (Math.max(size.width, size.height) > MAX_THUMB_DIM) {
      thumbImg =
        size.width >= size.height
          ? img.resize({ width: MAX_THUMB_DIM, quality: 'good' })
          : img.resize({ height: MAX_THUMB_DIM, quality: 'good' })
    }
    return {
      width: size.width,
      height: size.height,
      thumbPng: thumbImg.toPNG()
    }
  } catch {
    return { width: 0, height: 0, thumbPng: null }
  }
}

function mergeSettings(raw: Partial<AppSettings> | null | undefined): AppSettings {
  const source = raw ?? {}
  const mergedBounds = {
    ...DEFAULT_SETTINGS.mainBounds,
    ...(source.mainBounds ?? {})
  }
  return {
    ...DEFAULT_SETTINGS,
    ...source,
    markdownToolsOpen:
      typeof source.markdownToolsOpen === 'boolean'
        ? source.markdownToolsOpen
        : DEFAULT_SETTINGS.markdownToolsOpen,
    fontSize: clampNumber(source.fontSize ?? DEFAULT_SETTINGS.fontSize, 10, 32),
    editorFontFamily: normalizeFontFamily(source.editorFontFamily),
    monoFontFamily: normalizeFontFamily(source.monoFontFamily),
    enabledExtensions: normalizeEnabledExtensions(source.enabledExtensions),
    maxUnlockedImages: Math.max(
      1,
      Math.min(500, Math.round(source.maxUnlockedImages ?? DEFAULT_SETTINGS.maxUnlockedImages))
    ),
    unfocusedBlurMode: normalizeUnfocusedBlurMode(source.unfocusedBlurMode),
    unfocusedOpacity:
      typeof source.unfocusedOpacity === 'number' && Number.isFinite(source.unfocusedOpacity)
        ? clampNumber(source.unfocusedOpacity, 0.45, 1)
        : DEFAULT_SETTINGS.unfocusedOpacity,
    mainBounds: {
      width: Math.max(360, Math.round(mergedBounds.width || DEFAULT_SETTINGS.mainBounds.width)),
      height: Math.max(360, Math.round(mergedBounds.height || DEFAULT_SETTINGS.mainBounds.height)),
      ...(typeof mergedBounds.x === 'number' && Number.isFinite(mergedBounds.x)
        ? { x: Math.round(mergedBounds.x) }
        : {}),
      ...(typeof mergedBounds.y === 'number' && Number.isFinite(mergedBounds.y)
        ? { y: Math.round(mergedBounds.y) }
        : {})
    },
    ballPosition:
      source.ballPosition &&
      typeof source.ballPosition.x === 'number' &&
      typeof source.ballPosition.y === 'number' &&
      Number.isFinite(source.ballPosition.x) &&
      Number.isFinite(source.ballPosition.y)
        ? { x: Math.round(source.ballPosition.x), y: Math.round(source.ballPosition.y) }
        : null
  }
}

function normalizeUnfocusedBlurMode(value: unknown): UnfocusedBlurMode {
  // Gracefully upgrade retired 'swca-acrylic' configs to crisp, zero-lag 'swca-blur'.
  if (value === 'swca-blur' || value === 'swca-acrylic') {
    return 'swca-blur'
  }
  return DEFAULT_SETTINGS.unfocusedBlurMode
}

function normalizeFontFamily(value: unknown): string {
  if (typeof value !== 'string') return DEFAULT_SETTINGS.editorFontFamily
  return value.trim().slice(0, MAX_FONT_FAMILY_LENGTH)
}

function normalizeEnabledExtensions(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [...DEFAULT_SETTINGS.enabledExtensions]
  }
  const seen = new Set<string>()
  const result: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const trimmed = item.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    result.push(trimmed)
  }
  return result
}

function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, value))
}

function normalizeThemeProfile(theme: ThemeProfile): ThemeProfile {
  return {
    ...structuredClone(theme),
    wallpaperTransform: normalizeWallpaperTransform(theme.wallpaperTransform)
  }
}

function isSafeArchivePath(entryPath: string): boolean {
  if (!entryPath || entryPath.startsWith('/') || entryPath.startsWith('\\')) return false
  if (entryPath.includes('\\') || entryPath.includes(':') || entryPath.includes('\0')) return false
  const parts = entryPath.split('/')
  return parts.every((part) => part.length > 0 && part !== '.' && part !== '..')
}

function isValidThemeProfile(candidate: unknown): candidate is ThemeProfile {
  if (!candidate || typeof candidate !== 'object') return false
  const obj = candidate as Record<string, unknown>
  return (
    typeof obj.name === 'string' &&
    obj.name.trim().length > 0 &&
    (obj.colorScheme === 'light' || obj.colorScheme === 'dark') &&
    (obj.glassMaterial === 'acrylic' || obj.glassMaterial === 'mica' || obj.glassMaterial === 'none') &&
    typeof obj.accentColor === 'string' &&
    typeof obj.surfaceColor === 'string' &&
    typeof obj.textColor === 'string' &&
    typeof obj.tintColor === 'string' &&
    typeof obj.tintOpacity === 'number' &&
    typeof obj.sticker === 'object' &&
    obj.sticker !== null
  )
}

export class AtomicFileWriter {
  private readonly queues = new Map<string, Promise<void>>()

  writeJson(filePath: string, data: unknown): Promise<void> {
    const resolved = path.resolve(filePath)
    const serialized = JSON.stringify(data, null, 2)
    const previous = this.queues.get(resolved) ?? Promise.resolve()

    const operation = previous.then(async () => {
      await fs.mkdir(path.dirname(resolved), { recursive: true })
      const tmpPath = `${resolved}.${process.pid}.${Date.now()}.${++tmpSequence}.tmp`
      try {
        await fs.writeFile(tmpPath, serialized, 'utf-8')
        await this.renameWithRetry(tmpPath, resolved)
      } catch (err) {
        await fs.unlink(tmpPath).catch(() => {})
        throw err
      }
    })

    // Swallow rejection only on the queue tail so one failure never poisons later writes.
    this.queues.set(
      resolved,
      operation.catch(() => {})
    )
    return operation
  }

  private async renameWithRetry(src: string, dest: string): Promise<void> {
    let lastError: unknown
    for (let attempt = 0; attempt < RENAME_MAX_RETRIES; attempt++) {
      try {
        await fs.rename(src, dest)
        return
      } catch (err) {
        lastError = err
        const code = (err as NodeJS.ErrnoException)?.code
        if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') {
          throw err
        }
        await sleep(RENAME_RETRY_DELAY_MS * (attempt + 1))
      }
    }
    throw lastError
  }
}

export class FloatPadStorage {
  readonly paths: AppPaths
  private readonly writer = new AtomicFileWriter()
  private readonly imageProcessor: ImageProcessor

  private notes: NoteItem[] = []
  private trash: TrashedNoteItem[] = []
  private snapshots: NoteSnapshot[] = []
  private media: MediaItem[] = []
  private customThemes: ThemeProfile[] = []
  private settings: AppSettings = structuredClone(DEFAULT_SETTINGS)
  private initialized = false

  constructor(paths: AppPaths, options?: { imageProcessor?: ImageProcessor }) {
    this.paths = paths
    this.imageProcessor = options?.imageProcessor ?? defaultImageProcessor
  }

  async init(): Promise<void> {
    await Promise.all([
      fs.mkdir(this.paths.dataDir, { recursive: true }),
      fs.mkdir(this.paths.mediaDir, { recursive: true }),
      fs.mkdir(this.paths.thumbsDir, { recursive: true }),
      fs.mkdir(this.paths.themeAssetsDir, { recursive: true })
    ])

    const notesExisted = existsSync(this.paths.notesFile)
    const [rawNotes, rawTrash, rawSnapshots, rawMedia, rawThemes, rawSettings] = await Promise.all([
      this.readJson<NoteItem[]>(this.paths.notesFile, []),
      this.readJson<TrashedNoteItem[]>(this.paths.trashFile, []),
      this.readJson<NoteSnapshot[]>(this.paths.snapshotsFile, []),
      this.readJson<MediaItem[]>(this.paths.mediaFile, []),
      this.readJson<ThemeProfile[]>(this.paths.themesFile, []),
      this.readJson<Partial<AppSettings>>(this.paths.settingsFile, {})
    ])

    this.notes = Array.isArray(rawNotes) ? rawNotes : []
    this.trash = Array.isArray(rawTrash) ? rawTrash : []
    this.snapshots = Array.isArray(rawSnapshots) ? rawSnapshots : []
    this.media = Array.isArray(rawMedia) ? rawMedia : []
    const rawThemeArray = Array.isArray(rawThemes) ? rawThemes : []
    const hadStaleBuiltinEntries = rawThemeArray.some((t) => Boolean(t && t.builtin))
    this.customThemes = rawThemeArray
      .filter((t) => t && !t.builtin)
      .map((t) => normalizeThemeProfile({ ...t, builtin: false }))
    if (hadStaleBuiltinEntries) {
      // Drop stale builtin copies from themes.json so fresh BUILTIN_THEMES always win while preserving user custom themes.
      await this.writer.writeJson(this.paths.themesFile, this.customThemes)
    }
    this.settings = mergeSettings(rawSettings)

    // Ensure active theme exists; otherwise fall back to default built-in theme.
    if (!this.getThemeById(this.settings.activeThemeId)) {
      this.settings.activeThemeId = DEFAULT_THEME_ID
    }

    if (!notesExisted && this.notes.length === 0) {
      const ts = nowIso()
      const welcome: NoteItem = {
        id: randomUUID(),
        title: WELCOME_NOTE_TITLE,
        content: WELCOME_NOTE_CONTENT,
        createdAt: ts,
        updatedAt: ts,
        pinned: true,
        order: 0
      }
      this.notes = [welcome]
      await this.writer.writeJson(this.paths.notesFile, this.notes)
    }

    if (!existsSync(this.paths.settingsFile)) {
      await this.writer.writeJson(this.paths.settingsFile, this.settings)
    }

    this.initialized = true
  }

  private assertInitialized(): void {
    if (!this.initialized) {
      throw new Error('FloatPadStorage has not been initialized')
    }
  }

  private async readJson<T>(filePath: string, fallback: T): Promise<T> {
    try {
      const raw = await fs.readFile(filePath, 'utf-8')
      return JSON.parse(raw) as T
    } catch {
      return fallback
    }
  }

  // -------------------- Notes & Trash --------------------

  private sortNotes(list: NoteItem[]): NoteItem[] {
    return [...list].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
      if (a.order !== b.order) return a.order - b.order
      return b.updatedAt.localeCompare(a.updatedAt)
    })
  }

  listNotes(): NoteItem[] {
    this.assertInitialized()
    return this.sortNotes(this.notes).map((n) => ({ ...n }))
  }

  async createNote(title?: string, content?: string): Promise<NoteItem> {
    this.assertInitialized()
    const ts = nowIso()
    const maxOrder = this.notes.reduce((acc, item) => Math.max(acc, item.order), -1)
    const note: NoteItem = {
      id: randomUUID(),
      title: title?.trim() || '新随记',
      content: content ?? '',
      createdAt: ts,
      updatedAt: ts,
      pinned: false,
      order: maxOrder + 1
    }
    this.notes.push(note)
    await this.writer.writeJson(this.paths.notesFile, this.notes)
    return { ...note }
  }

  async updateNote(id: string, patch: NoteUpdatePatch): Promise<NoteItem> {
    this.assertInitialized()
    const index = this.notes.findIndex((n) => n.id === id)
    if (index === -1) {
      throw new Error(`Note not found: ${id}`)
    }
    const current = this.notes[index]
    const updated: NoteItem = {
      ...current,
      ...(typeof patch.title === 'string' ? { title: patch.title } : {}),
      ...(typeof patch.content === 'string' ? { content: patch.content } : {}),
      ...(typeof patch.pinned === 'boolean' ? { pinned: patch.pinned } : {}),
      updatedAt: nowIso()
    }
    this.notes[index] = updated
    await this.writer.writeJson(this.paths.notesFile, this.notes)
    return { ...updated }
  }

  async deleteNote(id: string): Promise<{ trashed: TrashedNoteItem; notes: NoteItem[] }> {
    this.assertInitialized()
    const index = this.notes.findIndex((n) => n.id === id)
    if (index === -1) {
      throw new Error(`Note not found: ${id}`)
    }
    const [removed] = this.notes.splice(index, 1)
    const trashed: TrashedNoteItem = {
      ...removed,
      deletedAt: nowIso()
    }
    this.trash.unshift(trashed)
    await Promise.all([
      this.writer.writeJson(this.paths.notesFile, this.notes),
      this.writer.writeJson(this.paths.trashFile, this.trash)
    ])
    return { trashed: { ...trashed }, notes: this.listNotes() }
  }

  async reorderNotes(orderedIds: string[]): Promise<NoteItem[]> {
    this.assertInitialized()
    const byId = new Map(this.notes.map((n) => [n.id, n]))
    const seen = new Set<string>()
    const nextNotes: NoteItem[] = []

    for (const id of orderedIds) {
      const note = byId.get(id)
      if (note && !seen.has(id)) {
        seen.add(id)
        nextNotes.push({ ...note, order: nextNotes.length })
      }
    }

    for (const note of this.sortNotes(this.notes)) {
      if (!seen.has(note.id)) {
        nextNotes.push({ ...note, order: nextNotes.length })
      }
    }

    this.notes = nextNotes
    await this.writer.writeJson(this.paths.notesFile, this.notes)
    return this.listNotes()
  }

  listTrash(): TrashedNoteItem[] {
    this.assertInitialized()
    return [...this.trash]
      .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt))
      .map((item) => ({ ...item }))
  }

  async restoreTrashNote(id: string): Promise<{ note: NoteItem; trash: TrashedNoteItem[] }> {
    this.assertInitialized()
    const index = this.trash.findIndex((item) => item.id === id)
    if (index === -1) {
      throw new Error(`Trash note not found: ${id}`)
    }
    const [trashed] = this.trash.splice(index, 1)
    const maxOrder = this.notes.reduce((acc, item) => Math.max(acc, item.order), -1)
    const { deletedAt: _deletedAt, ...base } = trashed
    const restored: NoteItem = {
      ...base,
      updatedAt: nowIso(),
      order: maxOrder + 1
    }
    this.notes.push(restored)
    await Promise.all([
      this.writer.writeJson(this.paths.notesFile, this.notes),
      this.writer.writeJson(this.paths.trashFile, this.trash)
    ])
    return { note: { ...restored }, trash: this.listTrash() }
  }

  async deleteTrashNote(id: string): Promise<TrashedNoteItem[]> {
    this.assertInitialized()
    const before = this.trash.length
    this.trash = this.trash.filter((item) => item.id !== id)
    const snapshotsBefore = this.snapshots.length
    this.snapshots = this.snapshots.filter((s) => s.noteId !== id)

    const tasks: Promise<void>[] = []
    if (this.trash.length !== before) {
      tasks.push(this.writer.writeJson(this.paths.trashFile, this.trash))
    }
    if (this.snapshots.length !== snapshotsBefore) {
      tasks.push(this.writer.writeJson(this.paths.snapshotsFile, this.snapshots))
    }
    await Promise.all(tasks)
    return this.listTrash()
  }

  async emptyTrash(): Promise<void> {
    this.assertInitialized()
    const trashedIds = new Set(this.trash.map((item) => item.id))
    this.trash = []
    const snapshotsBefore = this.snapshots.length
    this.snapshots = this.snapshots.filter((s) => !trashedIds.has(s.noteId))

    const tasks: Promise<void>[] = [this.writer.writeJson(this.paths.trashFile, this.trash)]
    if (this.snapshots.length !== snapshotsBefore) {
      tasks.push(this.writer.writeJson(this.paths.snapshotsFile, this.snapshots))
    }
    await Promise.all(tasks)
  }

  async createSnapshot(noteId: string): Promise<NoteSnapshot> {
    this.assertInitialized()
    const note = this.notes.find((n) => n.id === noteId)
    if (!note) {
      throw new Error(`Note not found: ${noteId}`)
    }
    const snapshot: NoteSnapshot = {
      id: randomUUID(),
      noteId: note.id,
      title: note.title,
      content: note.content,
      createdAt: nowIso()
    }
    this.snapshots.unshift(snapshot)

    // Keep at most MAX_SNAPSHOTS_PER_NOTE per noteId.
    const counts = new Map<string, number>()
    this.snapshots = this.snapshots.filter((item) => {
      const next = (counts.get(item.noteId) ?? 0) + 1
      counts.set(item.noteId, next)
      return next <= MAX_SNAPSHOTS_PER_NOTE
    })

    await this.writer.writeJson(this.paths.snapshotsFile, this.snapshots)
    return { ...snapshot }
  }

  listSnapshots(noteId: string): NoteSnapshot[] {
    this.assertInitialized()
    return this.snapshots
      .filter((s) => s.noteId === noteId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((s) => ({ ...s }))
  }

  async restoreSnapshot(noteId: string, snapshotId: string): Promise<NoteItem> {
    this.assertInitialized()
    const snapshot = this.snapshots.find((s) => s.id === snapshotId && s.noteId === noteId)
    if (!snapshot) {
      throw new Error(`Snapshot not found: ${snapshotId}`)
    }
    return this.updateNote(noteId, {
      title: snapshot.title,
      content: snapshot.content
    })
  }

  // -------------------- Media & Reference Protection --------------------

  private computeReferenceMap(): Map<string, string[]> {
    const map = new Map<string, Set<string>>()
    const scanNote = (id: string, content: string): void => {
      const refs = extractReferencedMediaIds(content)
      for (const mediaId of refs) {
        let set = map.get(mediaId)
        if (!set) {
          set = new Set<string>()
          map.set(mediaId, set)
        }
        set.add(id)
      }
    }

    for (const note of this.notes) {
      scanNote(note.id, note.content)
    }
    for (const trashed of this.trash) {
      scanNote(trashed.id, trashed.content)
    }

    const result = new Map<string, string[]>()
    for (const [mediaId, noteIds] of map.entries()) {
      result.set(mediaId, Array.from(noteIds))
    }
    return result
  }

  private enrichMedia(item: MediaItem, refMap: Map<string, string[]>): MediaItem {
    return {
      ...item,
      mediaUrl: `floatpad://media/${item.id}`,
      thumbUrl: `floatpad://thumb/${item.id}`,
      referencedInNotes: refMap.get(item.id) ?? []
    }
  }

  listMedia(): MediaItem[] {
    this.assertInitialized()
    const refMap = this.computeReferenceMap()
    return this.media.map((item) => this.enrichMedia(item, refMap))
  }

  getMediaById(mediaId: string): MediaItem | null {
    this.assertInitialized()
    const found = this.media.find((m) => m.id === mediaId)
    if (!found) return null
    const refMap = this.computeReferenceMap()
    return this.enrichMedia(found, refMap)
  }

  resolveMediaFilePath(mediaId: string): string | null {
    const found = this.media.find((m) => m.id === mediaId)
    if (!found) return null
    return path.join(this.paths.mediaDir, `${found.id}.${found.ext}`)
  }

  private getThumbFilePath(mediaId: string): string {
    return path.join(this.paths.thumbsDir, `${mediaId}.png`)
  }

  private async removeMediaFiles(item: MediaItem): Promise<void> {
    const mediaPath = path.join(this.paths.mediaDir, `${item.id}.${item.ext}`)
    const thumbPath = this.getThumbFilePath(item.id)
    await Promise.all([
      fs.unlink(mediaPath).catch(() => {}),
      fs.unlink(thumbPath).catch(() => {})
    ])
  }

  async importMediaBytesDetailed(payload: ImportMediaBytesPayload): Promise<ImportMediaResult> {
    this.assertInitialized()
    const buf = Buffer.from(
      payload.bytes.buffer,
      payload.bytes.byteOffset,
      payload.bytes.byteLength
    )
    if (buf.length === 0) {
      throw new Error('Cannot import empty image bytes')
    }

    const hash = sha256Hex(buf)
    const ext = normalizeExt(payload.mimeType, payload.fileName)
    const existingIndex = this.media.findIndex((m) => m.hash === hash)

    if (existingIndex !== -1) {
      const [existing] = this.media.splice(existingIndex, 1)
      existing.createdAt = nowIso()

      // Restore missing file on disk if it was removed externally.
      const existingFile = path.join(this.paths.mediaDir, `${existing.id}.${existing.ext}`)
      if (!existsSync(existingFile)) {
        await fs.writeFile(existingFile, buf)
      }
      const thumbPath = this.getThumbFilePath(existing.id)
      if (!existsSync(thumbPath)) {
        const processed = this.imageProcessor(buf, existing.ext)
        if (processed.thumbPng) {
          await fs.writeFile(thumbPath, processed.thumbPng)
        }
      }

      this.media.unshift(existing)
      await this.writer.writeJson(this.paths.mediaFile, this.media)
      const refMap = this.computeReferenceMap()
      return {
        item: this.enrichMedia(existing, refMap),
        deduplicated: true
      }
    }

    const id = `m_${hash.slice(0, 16)}`
    const mediaPath = path.join(this.paths.mediaDir, `${id}.${ext}`)
    const thumbPath = this.getThumbFilePath(id)
    const processed = this.imageProcessor(buf, ext)

    await fs.writeFile(mediaPath, buf)
    if (processed.thumbPng) {
      await fs.writeFile(thumbPath, processed.thumbPng)
    }

    const rawLabel =
      payload.label?.trim() ||
      (payload.fileName ? path.basename(payload.fileName, path.extname(payload.fileName)) : '') ||
      '剪贴板图片'

    const item: MediaItem = {
      id,
      hash,
      ext,
      label: rawLabel,
      width: processed.width,
      height: processed.height,
      sizeBytes: buf.length,
      locked: false,
      createdAt: nowIso(),
      mediaUrl: `floatpad://media/${id}`,
      thumbUrl: `floatpad://thumb/${id}`,
      referencedInNotes: []
    }

    this.media.unshift(item)
    await this.pruneUnlockedOverflow()
    await this.writer.writeJson(this.paths.mediaFile, this.media)

    const refMap = this.computeReferenceMap()
    return {
      item: this.enrichMedia(item, refMap),
      deduplicated: false
    }
  }

  async importMediaBytes(payload: ImportMediaBytesPayload): Promise<MediaItem> {
    const result = await this.importMediaBytesDetailed(payload)
    return result.item
  }

  async importMediaFiles(filePaths: string[]): Promise<MediaItem[]> {
    this.assertInitialized()
    const imported: MediaItem[] = []
    for (const filePath of filePaths) {
      try {
        const stat = await fs.stat(filePath)
        if (!stat.isFile()) continue
        const bytes = await fs.readFile(filePath)
        const ext = path.extname(filePath).replace(/^\./, '').toLowerCase()
        const mimeType = EXT_TO_MIME[ext] ?? 'image/png'
        const item = await this.importMediaBytes({
          bytes,
          mimeType,
          fileName: path.basename(filePath)
        })
        imported.push(item)
      } catch {
        // Skip unreadable or invalid entries cleanly.
      }
    }
    return imported
  }

  private async pruneUnlockedOverflow(): Promise<number> {
    const maxUnlocked = Math.max(0, Math.floor(this.settings.maxUnlockedImages))
    const refMap = this.computeReferenceMap()

    let unlockedCount = this.media.filter((item) => !item.locked).length
    if (unlockedCount <= maxUnlocked) return 0

    // Oldest items are at the end (or lowest createdAt).
    const candidates = [...this.media]
      .filter((item) => !item.locked && (refMap.get(item.id)?.length ?? 0) === 0)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))

    const toDeleteIds = new Set<string>()
    for (const candidate of candidates) {
      if (unlockedCount <= maxUnlocked) break
      toDeleteIds.add(candidate.id)
      unlockedCount--
    }

    if (toDeleteIds.size === 0) return 0

    const deletedItems: MediaItem[] = []
    this.media = this.media.filter((item) => {
      if (toDeleteIds.has(item.id)) {
        deletedItems.push(item)
        return false
      }
      return true
    })

    await Promise.all(deletedItems.map((item) => this.removeMediaFiles(item)))
    return deletedItems.length
  }

  async toggleMediaLock(mediaId: string): Promise<MediaItem> {
    this.assertInitialized()
    const item = this.media.find((m) => m.id === mediaId)
    if (!item) {
      throw new Error(`Media not found: ${mediaId}`)
    }
    item.locked = !item.locked
    if (!item.locked) {
      await this.pruneUnlockedOverflow()
    }
    await this.writer.writeJson(this.paths.mediaFile, this.media)
    const refMap = this.computeReferenceMap()
    return this.enrichMedia(item, refMap)
  }

  async deleteMedia(mediaId: string, force = false): Promise<DeleteMediaResult> {
    this.assertInitialized()
    const index = this.media.findIndex((m) => m.id === mediaId)
    if (index === -1) {
      return { deleted: false, referencedInNotes: [] }
    }

    const refMap = this.computeReferenceMap()
    const referencedInNotes = refMap.get(mediaId) ?? []
    if (referencedInNotes.length > 0 && !force) {
      return { deleted: false, referencedInNotes }
    }

    const [removed] = this.media.splice(index, 1)
    await Promise.all([
      this.removeMediaFiles(removed),
      this.writer.writeJson(this.paths.mediaFile, this.media)
    ])
    return { deleted: true, referencedInNotes }
  }

  async clearUnlockedMedia(): Promise<ClearUnlockedMediaResult> {
    this.assertInitialized()
    const refMap = this.computeReferenceMap()
    const toDelete: MediaItem[] = []
    const kept: MediaItem[] = []
    let skippedReferencedCount = 0

    for (const item of this.media) {
      if (item.locked) {
        kept.push(item)
        continue
      }
      const refs = refMap.get(item.id) ?? []
      if (refs.length > 0) {
        kept.push(item)
        skippedReferencedCount++
        continue
      }
      toDelete.push(item)
    }

    if (toDelete.length > 0) {
      this.media = kept
      await Promise.all([
        ...toDelete.map((item) => this.removeMediaFiles(item)),
        this.writer.writeJson(this.paths.mediaFile, this.media)
      ])
    }

    return {
      deletedCount: toDelete.length,
      skippedReferencedCount
    }
  }

  // -------------------- Themes --------------------

  listThemes(): ThemeProfile[] {
    this.assertInitialized()
    return [
      ...BUILTIN_THEMES.map((t) => normalizeThemeProfile(t)),
      ...this.customThemes.map((t) => normalizeThemeProfile(t))
    ]
  }

  getThemeById(themeId: string): ThemeProfile | null {
    const builtin = BUILTIN_THEMES.find((t) => t.id === themeId)
    if (builtin) return normalizeThemeProfile(builtin)
    const custom = this.customThemes.find((t) => t.id === themeId)
    return custom ? normalizeThemeProfile(custom) : null
  }

  async setActiveTheme(themeId: string): Promise<AppSettings> {
    this.assertInitialized()
    if (!this.getThemeById(themeId)) {
      throw new Error(`Theme not found: ${themeId}`)
    }
    return this.updateSettings({ activeThemeId: themeId })
  }

  async saveTheme(theme: ThemeProfile): Promise<ThemeProfile> {
    this.assertInitialized()
    const isBuiltinId = BUILTIN_THEMES.some((t) => t.id === theme.id)
    const nextId = !theme.id || isBuiltinId ? `custom-${randomUUID().slice(0, 8)}` : theme.id
    const saved: ThemeProfile = normalizeThemeProfile({
      ...structuredClone(theme),
      id: nextId,
      builtin: false,
      ...(typeof theme.windowOpacity === 'number' && Number.isFinite(theme.windowOpacity)
        ? { windowOpacity: clampNumber(theme.windowOpacity, 0.45, 1) }
        : { windowOpacity: 1 })
    })

    const idx = this.customThemes.findIndex((t) => t.id === saved.id)
    if (idx === -1) {
      this.customThemes.push(saved)
    } else {
      this.customThemes[idx] = saved
    }
    await this.writer.writeJson(this.paths.themesFile, this.customThemes)
    return structuredClone(saved)
  }

  async deleteTheme(themeId: string): Promise<ThemeProfile[]> {
    this.assertInitialized()
    this.customThemes = this.customThemes.filter((t) => t.id !== themeId)
    await this.writer.writeJson(this.paths.themesFile, this.customThemes)
    if (this.settings.activeThemeId === themeId) {
      await this.updateSettings({ activeThemeId: DEFAULT_THEME_ID })
    }
    return this.listThemes()
  }

  async importThemeAsset(sourcePath: string, kind: ThemeAssetKind): Promise<PickThemeAssetResult> {
    this.assertInitialized()
    const ext = path.extname(sourcePath).toLowerCase() || '.png'
    const fileName = `${kind}-${randomUUID().slice(0, 8)}${ext}`
    const dest = path.join(this.paths.themeAssetsDir, fileName)
    await fs.copyFile(sourcePath, dest)
    return {
      url: `floatpad://theme-asset/${fileName}`,
      fileName
    }
  }

  async importThemeJsonContent(rawJson: string): Promise<ThemeProfile> {
    this.assertInitialized()
    const parsed = JSON.parse(rawJson) as unknown
    if (!isValidThemeProfile(parsed)) {
      throw new Error('主题文件格式无效，缺少必要字段')
    }
    const candidate: ThemeProfile = {
      ...parsed,
      id: `imported-${randomUUID().slice(0, 8)}`,
      builtin: false
    }
    return this.saveTheme(candidate)
  }

  // -------------------- Settings --------------------

  getSettings(): AppSettings {
    this.assertInitialized()
    return structuredClone(this.settings)
  }

  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    this.assertInitialized()
    const previousMax = this.settings.maxUnlockedImages
    const next = mergeSettings({
      ...this.settings,
      ...patch,
      mainBounds: patch.mainBounds
        ? { ...this.settings.mainBounds, ...patch.mainBounds }
        : this.settings.mainBounds,
      ballPosition:
        patch.ballPosition === undefined ? this.settings.ballPosition : patch.ballPosition
    })

    this.settings = next
    await this.writer.writeJson(this.paths.settingsFile, this.settings)

    if (next.maxUnlockedImages < previousMax) {
      const pruned = await this.pruneUnlockedOverflow()
      if (pruned > 0) {
        await this.writer.writeJson(this.paths.mediaFile, this.media)
      }
    }

    return structuredClone(this.settings)
  }

  // -------------------- Backup ZIP (fflate) --------------------

  async buildBackupZipBuffer(): Promise<Uint8Array> {
    this.assertInitialized()
    const entries: Record<string, Uint8Array> = {}
    const enc = (obj: unknown): Uint8Array => Buffer.from(JSON.stringify(obj, null, 2), 'utf-8')

    entries['notes.json'] = enc(this.notes)
    entries['trash.json'] = enc(this.trash)
    entries['snapshots.json'] = enc(this.snapshots)
    entries['media.json'] = enc(this.media)
    entries['themes.json'] = enc(this.customThemes)
    entries['settings.json'] = enc(this.settings)

    const packDir = async (dirPath: string, prefix: string): Promise<void> => {
      let dirents: string[]
      try {
        dirents = await fs.readdir(dirPath)
      } catch {
        return
      }
      for (const name of dirents) {
        const full = path.join(dirPath, name)
        try {
          const stat = await fs.stat(full)
          if (!stat.isFile()) continue
          entries[`${prefix}/${name}`] = new Uint8Array(await fs.readFile(full))
        } catch {
          // Skip unreadable files.
        }
      }
    }

    await Promise.all([
      packDir(this.paths.mediaDir, 'media'),
      packDir(this.paths.thumbsDir, 'thumbs'),
      packDir(this.paths.themeAssetsDir, 'theme-assets')
    ])

    return zipSync(entries, { level: 6 })
  }

  async restoreBackupZipBuffer(
    zipBytes: Uint8Array
  ): Promise<{ importedNotes: number; importedMedia: number }> {
    this.assertInitialized()
    const archive = unzipSync(zipBytes)

    const entries = Object.entries(archive)
    // Validate ALL archive entry paths upfront so malicious archives never write partial files.
    for (const [entryPath] of entries) {
      if (entryPath.endsWith('/')) continue
      if (!isSafeArchivePath(entryPath)) {
        throw new Error(`Unsafe archive entry path: ${entryPath}`)
      }
    }

    const decodeJson = <T>(name: string, fallback: T): T => {
      const data = archive[name]
      if (!data) return fallback
      try {
        return JSON.parse(Buffer.from(data).toString('utf-8')) as T
      } catch {
        return fallback
      }
    }

    const nextNotes = decodeJson<NoteItem[]>('notes.json', this.notes)
    const nextTrash = decodeJson<TrashedNoteItem[]>('trash.json', this.trash)
    const nextSnapshots = decodeJson<NoteSnapshot[]>('snapshots.json', this.snapshots)
    const nextMedia = decodeJson<MediaItem[]>('media.json', this.media)
    const nextThemes = decodeJson<ThemeProfile[]>('themes.json', this.customThemes)
    const nextSettings = mergeSettings(decodeJson<Partial<AppSettings>>('settings.json', this.settings))

    for (const [entryPath, content] of entries) {
      if (entryPath.endsWith('/')) continue
      if (
        entryPath.startsWith('media/') ||
        entryPath.startsWith('thumbs/') ||
        entryPath.startsWith('theme-assets/')
      ) {
        const dest = path.resolve(this.paths.dataDir, entryPath)
        await fs.mkdir(path.dirname(dest), { recursive: true })
        await fs.writeFile(dest, content)
      }
    }

    this.notes = Array.isArray(nextNotes) ? nextNotes : []
    this.trash = Array.isArray(nextTrash) ? nextTrash : []
    this.snapshots = Array.isArray(nextSnapshots) ? nextSnapshots : []
    this.media = Array.isArray(nextMedia) ? nextMedia : []
    this.customThemes = Array.isArray(nextThemes)
      ? nextThemes.filter((t) => t && !t.builtin).map((t) => normalizeThemeProfile({ ...t, builtin: false }))
      : []
    this.settings = nextSettings
    if (!this.getThemeById(this.settings.activeThemeId)) {
      this.settings.activeThemeId = DEFAULT_THEME_ID
    }

    await Promise.all([
      this.writer.writeJson(this.paths.notesFile, this.notes),
      this.writer.writeJson(this.paths.trashFile, this.trash),
      this.writer.writeJson(this.paths.snapshotsFile, this.snapshots),
      this.writer.writeJson(this.paths.mediaFile, this.media),
      this.writer.writeJson(this.paths.themesFile, this.customThemes),
      this.writer.writeJson(this.paths.settingsFile, this.settings)
    ])

    return {
      importedNotes: this.notes.length,
      importedMedia: this.media.length
    }
  }
}
