import * as path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  getMimeType,
  isPathInsideBase,
  resolveFloatPadRequestPath,
  type ProtocolDirs
} from '../src/main/protocol'

const BASE_ROOT = path.resolve(path.sep, 'virtual-floatpad')
const DIRS: ProtocolDirs = {
  mediaDir: path.join(BASE_ROOT, 'data', 'media'),
  thumbsDir: path.join(BASE_ROOT, 'data', 'thumbs'),
  presetsDir: path.join(BASE_ROOT, 'resources', 'presets'),
  themeAssetsDir: path.join(BASE_ROOT, 'data', 'theme-assets')
}

describe('getMimeType', () => {
  it('maps supported image extensions to accurate MIME headers', () => {
    expect(getMimeType('a.webp')).toBe('image/webp')
    expect(getMimeType('a.PNG')).toBe('image/png')
    expect(getMimeType('a.jpg')).toBe('image/jpeg')
    expect(getMimeType('a.jpeg')).toBe('image/jpeg')
    expect(getMimeType('a.gif')).toBe('image/gif')
    expect(getMimeType('a.svg')).toBe('image/svg+xml')
    expect(getMimeType('a.bin')).toBe('application/octet-stream')
  })
})

describe('isPathInsideBase', () => {
  it('accepts children strictly inside baseDir and rejects siblings or parent escapes', () => {
    expect(isPathInsideBase(DIRS.mediaDir, path.join(DIRS.mediaDir, 'm_123.png'))).toBe(true)
    expect(isPathInsideBase(DIRS.mediaDir, path.join(DIRS.mediaDir, 'sub', 'm_123.png'))).toBe(true)
    expect(isPathInsideBase(DIRS.mediaDir, DIRS.mediaDir)).toBe(false)
    expect(isPathInsideBase(DIRS.mediaDir, path.join(BASE_ROOT, 'data', 'media2', 'x.png'))).toBe(
      false
    )
    expect(isPathInsideBase(DIRS.mediaDir, path.join(BASE_ROOT, 'data', 'notes.json'))).toBe(false)
  })
})

describe('resolveFloatPadRequestPath', () => {
  it('resolves valid media, thumb, preset, and theme-asset URLs', () => {
    const media = resolveFloatPadRequestPath(
      'floatpad://media/m_abcdef',
      DIRS,
      (id) => (id === 'm_abcdef' ? path.join(DIRS.mediaDir, 'm_abcdef.webp') : null)
    )
    expect(media).not.toBeNull()
    expect(media?.kind).toBe('media')
    expect(media?.targetPath).toBe(path.join(DIRS.mediaDir, 'm_abcdef.webp'))

    const thumb = resolveFloatPadRequestPath(
      'floatpad://thumb/m_abcdef',
      DIRS,
      (id) => (id === 'm_abcdef' ? path.join(DIRS.mediaDir, 'm_abcdef.webp') : null)
    )
    expect(thumb?.kind).toBe('thumb')
    expect(thumb?.targetPath).toBe(path.join(DIRS.thumbsDir, 'm_abcdef.png'))
    expect(thumb?.fallbackTargetPath).toBe(path.join(DIRS.mediaDir, 'm_abcdef.webp'))

    const preset = resolveFloatPadRequestPath('floatpad://preset/kiu/kiu_peek.webp?v=1', DIRS)
    expect(preset?.kind).toBe('preset')
    expect(preset?.targetPath).toBe(path.join(DIRS.presetsDir, 'kiu', 'kiu_peek.webp'))

    const asset = resolveFloatPadRequestPath('floatpad://theme-asset/wallpaper-1234.png', DIRS)
    expect(asset?.kind).toBe('theme-asset')
    expect(asset?.targetPath).toBe(path.join(DIRS.themeAssetsDir, 'wallpaper-1234.png'))
  })

  it('allows URL-encoded spaces in filenames safely', () => {
    const asset = resolveFloatPadRequestPath('floatpad://theme-asset/my%20bg.png', DIRS)
    expect(asset?.targetPath).toBe(path.join(DIRS.themeAssetsDir, 'my bg.png'))
  })

  it('blocks dot-dot traversal, encoded traversal, and double-encoded traversal', () => {
    const attacks = [
      'floatpad://media/../notes.json',
      'floatpad://media/../../etc/passwd',
      'floatpad://preset/kiu/../../data/notes.json',
      'floatpad://preset/%2e%2e/data/notes.json',
      'floatpad://preset/%2E%2E/%2E%2E/secret.txt',
      'floatpad://media/%252e%252e/notes.json',
      'floatpad://media/..%2fnotes.json',
      'floatpad://media/..%252fnotes.json',
      'floatpad://theme-asset/./secret.json',
      'floatpad://media/%00evil.png'
    ]

    for (const url of attacks) {
      expect(resolveFloatPadRequestPath(url, DIRS), `Expected blocked: ${url}`).toBeNull()
    }
  })

  it('blocks backslashes, Windows drive letters, UNC paths, and unknown hosts', () => {
    const attacks = [
      'floatpad://media/..\\notes.json',
      'floatpad://media/..%5cnotes.json',
      'floatpad://preset/kiu\\..\\..\\secret.txt',
      'floatpad://preset/C:/Windows/System32/cmd.exe',
      'floatpad://preset/c%3a/Windows/win.ini',
      'floatpad://preset//server/share/file.png',
      'floatpad://preset/%5c%5cserver%5cshare%5cfile.png',
      'floatpad://unknown/file.png',
      'floatpad://media/sub/nested.png',
      'file:///etc/passwd',
      'floatpad://media/'
    ]

    for (const url of attacks) {
      expect(resolveFloatPadRequestPath(url, DIRS), `Expected blocked: ${url}`).toBeNull()
    }
  })

  it('blocks malicious lookupMediaFile paths escaping mediaDir', () => {
    const escaped = resolveFloatPadRequestPath('floatpad://media/bad', DIRS, () =>
      path.join(BASE_ROOT, 'data', 'settings.json')
    )
    expect(escaped).toBeNull()
  })
})
