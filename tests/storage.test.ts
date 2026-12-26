import { existsSync } from 'node:fs'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  AtomicFileWriter,
  FloatPadStorage,
  resolveAppPaths,
  type ProcessedImageInfo
} from '../src/main/storage'

const fakeImageProcessor = (_bytes: Buffer, _ext: string): ProcessedImageInfo => ({
  width: 640,
  height: 480,
  thumbPng: Buffer.from('FAKE_THUMB_PNG')
})

describe('resolveAppPaths', () => {
  it('prefers FLOATPAD_DATA_DIR override when provided', () => {
    const override = path.join(os.tmpdir(), 'floatpad-custom-data')
    const resolved = resolveAppPaths({
      envDataDir: override,
      isPackaged: true,
      execPath: path.join(os.tmpdir(), 'app', 'FloatPad.exe'),
      appPath: path.join(os.tmpdir(), 'dev'),
      resourcesPath: path.join(os.tmpdir(), 'app', 'resources')
    })
    expect(resolved.dataDir).toBe(path.resolve(override))
    expect(resolved.mediaDir).toBe(path.join(path.resolve(override), 'media'))
    expect(resolved.thumbsDir).toBe(path.join(path.resolve(override), 'thumbs'))
  })

  it('resolves portable data dir next to exe when packaged and inside appPath in dev', () => {
    const packaged = resolveAppPaths({
      isPackaged: true,
      execPath: path.join(os.tmpdir(), 'portable', 'FloatPad.exe'),
      appPath: path.join(os.tmpdir(), 'dev'),
      resourcesPath: path.join(os.tmpdir(), 'portable', 'resources')
    })
    expect(packaged.dataDir).toBe(path.join(os.tmpdir(), 'portable', 'data'))

    const dev = resolveAppPaths({
      isPackaged: false,
      execPath: path.join(os.tmpdir(), 'electron', 'electron.exe'),
      appPath: path.join(os.tmpdir(), 'dev'),
      resourcesPath: path.join(os.tmpdir(), 'electron', 'resources')
    })
    expect(dev.dataDir).toBe(path.join(os.tmpdir(), 'dev', 'data'))
  })
})

describe('AtomicFileWriter', () => {
  let tmpDir: string

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'floatpad-writer-'))
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it('serializes concurrent writes without corrupting JSON or leaving tmp files', async () => {
    const writer = new AtomicFileWriter()
    const target = path.join(tmpDir, 'state.json')

    const tasks = Array.from({ length: 25 }, (_, i) =>
      writer.writeJson(target, { seq: i, items: Array.from({ length: i }, (__, j) => j) })
    )
    await Promise.all(tasks)

    const parsed = JSON.parse(await fs.readFile(target, 'utf-8')) as {
      seq: number
      items: number[]
    }
    expect(parsed.seq).toBe(24)
    expect(parsed.items).toHaveLength(24)

    const files = await fs.readdir(tmpDir)
    expect(files).toEqual(['state.json'])
  })
})

describe('FloatPadStorage', () => {
  let tmpDir: string
  let storage: FloatPadStorage

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'floatpad-storage-'))
    const paths = resolveAppPaths({
      envDataDir: tmpDir,
      isPackaged: false,
      execPath: process.execPath,
      appPath: tmpDir,
      resourcesPath: tmpDir
    })
    storage = new FloatPadStorage(paths, { imageProcessor: fakeImageProcessor })
    await storage.init()
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it('seeds a Chinese welcome note only on first launch', async () => {
    const initialNotes = storage.listNotes()
    expect(initialNotes).toHaveLength(1)
    expect(initialNotes[0].title).toContain('FloatPad')
    expect(initialNotes[0].content).toContain('Ctrl+V')

    // Delete welcome note and re-init -> should NOT re-seed.
    await storage.deleteNote(initialNotes[0].id)
    const reopened = new FloatPadStorage(storage.paths, { imageProcessor: fakeImageProcessor })
    await reopened.init()
    expect(reopened.listNotes()).toHaveLength(0)
  })

  it('supports note CRUD, reorder, trash restore, and snapshots', async () => {
    const a = await storage.createNote('Alpha', 'content A')
    const b = await storage.createNote('Beta', 'content B')
    const c = await storage.createNote('Gamma', 'content C')

    const snap = await storage.createSnapshot(a.id)
    await storage.updateNote(a.id, { title: 'Alpha v2', content: 'updated A' })
    expect(storage.listSnapshots(a.id)).toHaveLength(1)

    const restoredFromSnap = await storage.restoreSnapshot(a.id, snap.id)
    expect(restoredFromSnap.title).toBe('Alpha')
    expect(restoredFromSnap.content).toBe('content A')

    const reordered = await storage.reorderNotes([c.id, b.id, a.id])
    // Welcome note is pinned so it stays at index 0.
    const unpinnedIds = reordered.filter((n) => !n.pinned).map((n) => n.id)
    expect(unpinnedIds).toEqual([c.id, b.id, a.id])

    const { trashed } = await storage.deleteNote(b.id)
    expect(trashed.id).toBe(b.id)
    expect(storage.listTrash().some((t) => t.id === b.id)).toBe(true)

    const { note: back } = await storage.restoreTrashNote(b.id)
    expect(back.id).toBe(b.id)
    expect(storage.listTrash()).toHaveLength(0)
    expect(storage.listNotes().some((n) => n.id === b.id)).toBe(true)
  })

  it('deduplicates images by SHA-256 and creates thumbnails', async () => {
    const bytes = Buffer.from('IDENTICAL_IMAGE_PAYLOAD_1')
    const other = Buffer.from('DIFFERENT_IMAGE_PAYLOAD_2')

    const first = await storage.importMediaBytesDetailed({
      bytes,
      mimeType: 'image/png',
      label: 'shot-1'
    })
    const second = await storage.importMediaBytesDetailed({
      bytes: other,
      mimeType: 'image/webp',
      label: 'shot-2'
    })
    const dup = await storage.importMediaBytesDetailed({
      bytes,
      mimeType: 'image/png',
      label: 'shot-1-again'
    })

    expect(first.deduplicated).toBe(false)
    expect(second.deduplicated).toBe(false)
    expect(dup.deduplicated).toBe(true)
    expect(dup.item.id).toBe(first.item.id)
    expect(dup.item.mediaUrl).toBe(`floatpad://media/${first.item.id}`)
    expect(dup.item.thumbUrl).toBe(`floatpad://thumb/${first.item.id}`)

    // Deduplicated item moves back to front.
    const list = storage.listMedia()
    expect(list).toHaveLength(2)
    expect(list[0].id).toBe(first.item.id)

    const mediaFiles = await fs.readdir(storage.paths.mediaDir)
    const thumbFiles = await fs.readdir(storage.paths.thumbsDir)
    expect(mediaFiles).toHaveLength(2)
    expect(thumbFiles).toHaveLength(2)
  })

  it('protects media referenced in active notes AND trash', async () => {
    const refActive = await storage.importMediaBytes({
      bytes: Buffer.from('ACTIVE_REF'),
      mimeType: 'image/png'
    })
    const refTrash = await storage.importMediaBytes({
      bytes: Buffer.from('TRASH_REF'),
      mimeType: 'image/png'
    })
    const locked = await storage.importMediaBytes({
      bytes: Buffer.from('LOCKED_IMG'),
      mimeType: 'image/png'
    })
    const orphan = await storage.importMediaBytes({
      bytes: Buffer.from('ORPHAN_IMG'),
      mimeType: 'image/png'
    })

    await storage.createNote('Active note', `![img](${refActive.mediaUrl})`)
    const trashSource = await storage.createNote('Trashed note', `![img](${refTrash.mediaUrl})`)
    await storage.deleteNote(trashSource.id)
    await storage.toggleMediaLock(locked.id)

    // deleteMedia blocks referenced items unless force=true.
    const blockedActive = await storage.deleteMedia(refActive.id)
    expect(blockedActive.deleted).toBe(false)
    expect(blockedActive.referencedInNotes).toHaveLength(1)

    const blockedTrash = await storage.deleteMedia(refTrash.id)
    expect(blockedTrash.deleted).toBe(false)
    expect(blockedTrash.referencedInNotes).toEqual([trashSource.id])

    // clearUnlockedMedia keeps locked + referenced, deletes only orphan.
    const cleared = await storage.clearUnlockedMedia()
    expect(cleared).toEqual({
      deletedCount: 1,
      skippedReferencedCount: 2
    })

    const remainingIds = storage.listMedia().map((m) => m.id)
    expect(remainingIds).toContain(refActive.id)
    expect(remainingIds).toContain(refTrash.id)
    expect(remainingIds).toContain(locked.id)
    expect(remainingIds).not.toContain(orphan.id)
    expect(existsSync(path.join(storage.paths.mediaDir, `${orphan.id}.png`))).toBe(false)

    // force=true deletes even referenced media.
    const forced = await storage.deleteMedia(refActive.id, true)
    expect(forced.deleted).toBe(true)
    expect(storage.getMediaById(refActive.id)).toBeNull()
  })

  it('prunes oldest unlocked and unreferenced media when exceeding maxUnlockedImages', async () => {
    await storage.updateSettings({ maxUnlockedImages: 2 })

    const m1 = await storage.importMediaBytes({ bytes: Buffer.from('IMG_1'), mimeType: 'image/png' })
    const m2 = await storage.importMediaBytes({ bytes: Buffer.from('IMG_2'), mimeType: 'image/png' })
    // Reference m1 so it cannot be pruned.
    await storage.createNote('Keep m1', `![](${m1.mediaUrl})`)
    await new Promise((r) => setTimeout(r, 10))
    const m3 = await storage.importMediaBytes({ bytes: Buffer.from('IMG_3'), mimeType: 'image/png' })

    // m2 is oldest unlocked & unreferenced, so it gets pruned.
    const ids = storage.listMedia().map((m) => m.id)
    expect(ids).toContain(m1.id)
    expect(ids).toContain(m3.id)
    expect(ids).not.toContain(m2.id)
  })

  it('round-trips complete backup ZIP via fflate and rejects unsafe archive paths', async () => {
    const note = await storage.createNote('Backup Note', 'Hello ZIP!')
    const img = await storage.importMediaBytes({
      bytes: Buffer.from('BACKUP_IMAGE_BYTES'),
      mimeType: 'image/png'
    })
    await storage.saveTheme({
      ...storage.listThemes()[0],
      id: 'custom-night',
      name: 'Custom Night',
      builtin: false
    })

    const zipBytes = await storage.buildBackupZipBuffer()
    expect(zipBytes.byteLength).toBeGreaterThan(0)

    const restoreDir = await fs.mkdtemp(path.join(os.tmpdir(), 'floatpad-restore-'))
    try {
      const restorePaths = resolveAppPaths({
        envDataDir: restoreDir,
        isPackaged: false,
        execPath: process.execPath,
        appPath: restoreDir,
        resourcesPath: restoreDir
      })
      const restored = new FloatPadStorage(restorePaths, { imageProcessor: fakeImageProcessor })
      await restored.init()

      const summary = await restored.restoreBackupZipBuffer(zipBytes)
      expect(summary.importedNotes).toBe(2)
      expect(summary.importedMedia).toBe(1)
      expect(restored.listNotes().some((n) => n.id === note.id && n.content === 'Hello ZIP!')).toBe(
        true
      )
      expect(restored.listThemes().some((t) => t.id === 'custom-night')).toBe(true)
      expect(existsSync(path.join(restorePaths.mediaDir, `${img.id}.png`))).toBe(true)

      const maliciousZip = zipSync({
        'media/should-not-write.png': Buffer.from('benign-first'),
        '../evil.txt': Buffer.from('pwned')
      })
      await expect(restored.restoreBackupZipBuffer(maliciousZip)).rejects.toThrow(/Unsafe archive/)
      expect(existsSync(path.join(restorePaths.mediaDir, 'should-not-write.png'))).toBe(false)
    } finally {
      await fs.rm(restoreDir, { recursive: true, force: true })
    }
  })

  it('sanitizes editorFontFamily, monoFontFamily, and enabledExtensions in settings', async () => {
    const initial = storage.getSettings()
    expect(initial.editorFontFamily).toBe('')
    expect(initial.monoFontFamily).toBe('')
    expect(initial.enabledExtensions).toEqual(['mhchem'])

    const longFont = `  ${'A'.repeat(240)}  `
    const updated = await storage.updateSettings({
      editorFontFamily: longFont,
      monoFontFamily: '  Cascadia Code  ',
      enabledExtensions: ['mhchem', '  toc  ', 'mhchem', '', '   ']
    })
    expect(updated.editorFontFamily).toHaveLength(200)
    expect(updated.monoFontFamily).toBe('Cascadia Code')
    expect(updated.enabledExtensions).toEqual(['mhchem', 'toc'])

    // Explicit empty array stays empty (user disabled all extensions).
    const disabledAll = await storage.updateSettings({ enabledExtensions: [] })
    expect(disabledAll.enabledExtensions).toEqual([])

    // Legacy settings missing these fields fall back safely.
    await fs.writeFile(
      storage.paths.settingsFile,
      JSON.stringify({
        activeThemeId: 'glacier-day',
        editorFontFamily: 123,
        monoFontFamily: null
      }),
      'utf-8'
    )
    const reopened = new FloatPadStorage(storage.paths, { imageProcessor: fakeImageProcessor })
    await reopened.init()
    const reloaded = reopened.getSettings()
    expect(reloaded.editorFontFamily).toBe('')
    expect(reloaded.monoFontFamily).toBe('')
    expect(reloaded.enabledExtensions).toEqual(['mhchem'])
  })
})
