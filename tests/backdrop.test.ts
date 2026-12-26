import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../src/shared/presets'
import {
  applyWin32SwcaBackdrop,
  deferMoveWin32Windows,
  disableWin32WindowTransitions,
  getWin32WindowCloaked,
  hexToAbgrWithAlpha,
  resolveSwcaGradientColor,
  setWin32WindowCloaked,
  setWin32WindowCloakedWithResult
} from '../src/main/win32-backdrop'
import { FloatPadStorage, resolveAppPaths } from '../src/main/storage'

describe('win32-backdrop color conversion', () => {
  it('packs 6-digit hex RGB into 0xAABBGGRR format', () => {
    // #112233 with alpha 0x44 -> A=0x44, B=0x33, G=0x22, R=0x11
    expect(hexToAbgrWithAlpha('#112233', 0x44, 'light')).toBe(0x44332211)
    expect(hexToAbgrWithAlpha('f8fbff', 0x14, 'light')).toBe(0x14fffbf8)
  })

  it('supports 3-digit shorthand hex and case insensitivity', () => {
    // #aBc -> #AABBCC with alpha 0x10 -> 0x10CCBBAA
    expect(hexToAbgrWithAlpha('#aBc', 0x10, 'light')).toBe(0x10ccbbaa)
  })

  it('falls back cleanly on invalid hex strings', () => {
    expect(hexToAbgrWithAlpha('not-a-color', 0x10, 'light')).toBe(0x10fffbf8)
    expect(hexToAbgrWithAlpha('', 0x20, 'dark')).toBe(0x202a170f)
  })

  it('clamps alpha to [minAlpha, 255] so acrylic never receives 0x00', () => {
    expect(hexToAbgrWithAlpha('#ffffff', 0, 'light', 1)).toBe(0x01ffffff)
    expect(hexToAbgrWithAlpha('#000000', -5, 'dark', 1)).toBe(0x01000000)
    expect(hexToAbgrWithAlpha('#123456', 999, 'light', 1)).toBe(0xff563412)
  })

  it('produces subtle non-zero alpha SWCA acrylic tint for light and dark schemes', () => {
    const light = resolveSwcaGradientColor('#f8fbff', 'light')
    const dark = resolveSwcaGradientColor('#0f172a', 'dark')
    expect((light >>> 24) & 0xff).toBeGreaterThan(0)
    expect((light >>> 24) & 0xff).toBeLessThanOrEqual(0x10)
    expect(light & 0x00ffffff).toBe(0x00fffbf8)
    expect((dark >>> 24) & 0xff).toBeGreaterThan(0)
    expect(dark & 0x00ffffff).toBe(0x002a170f)
  })

  it('returns false gracefully when passed an invalid HWND buffer', () => {
    expect(applyWin32SwcaBackdrop(Buffer.alloc(0), 'blur', '#ffffff', 'light')).toBe(false)
    expect(applyWin32SwcaBackdrop(Buffer.alloc(2), 'acrylic', '#000000', 'dark')).toBe(false)
    expect(disableWin32WindowTransitions(Buffer.alloc(0))).toBe(false)
    expect(disableWin32WindowTransitions(Buffer.alloc(2))).toBe(false)
    expect(setWin32WindowCloaked(Buffer.alloc(0), true)).toBe(false)
    expect(setWin32WindowCloaked(Buffer.alloc(2), false)).toBe(false)

    expect(setWin32WindowCloakedWithResult(Buffer.alloc(0), true)).toEqual({
      ok: false,
      hresult: -1
    })
    expect(setWin32WindowCloakedWithResult(Buffer.alloc(2), false)).toEqual({
      ok: false,
      hresult: -1
    })
    const nullHwnd = Buffer.alloc(8)
    const cloakRes = setWin32WindowCloakedWithResult(nullHwnd, true)
    expect(cloakRes.ok).toBe(false)
    expect(Number.isInteger(cloakRes.hresult)).toBe(true)

    expect(getWin32WindowCloaked(Buffer.alloc(0))).toEqual({
      ok: false,
      hresult: -1,
      cloaked: 0
    })
    expect(getWin32WindowCloaked(Buffer.alloc(2))).toEqual({
      ok: false,
      hresult: -1,
      cloaked: 0
    })
    const getRes = getWin32WindowCloaked(nullHwnd)
    expect(getRes.ok).toBe(false)
    expect(getRes.cloaked).toBe(0)
    expect(Number.isInteger(getRes.hresult)).toBe(true)

    expect(deferMoveWin32Windows([])).toBe(false)
    expect(deferMoveWin32Windows([{ hwndBuf: Buffer.alloc(0), xPx: 100, yPx: 100 }])).toBe(false)
    expect(deferMoveWin32Windows([{ hwndBuf: Buffer.alloc(2), xPx: 100, yPx: 100 }])).toBe(false)
    expect(deferMoveWin32Windows([{ hwndBuf: nullHwnd, xPx: 100, yPx: 100 }])).toBe(false)
    expect(
      deferMoveWin32Windows([{ hwndBuf: Buffer.from([1, 0, 0, 0, 0, 0, 0, 0]), xPx: Number.NaN, yPx: 0 }])
    ).toBe(false)
    expect(
      deferMoveWin32Windows([
        { hwndBuf: Buffer.from([1, 0, 0, 0, 0, 0, 0, 0]), xPx: 3_000_000_000, yPx: 0 }
      ])
    ).toBe(false)
    // Non-existent non-zero HWND exercises real BeginDeferWindowPos / DeferWindowPos FFI path safely.
    expect(
      deferMoveWin32Windows([{ hwndBuf: Buffer.from([1, 0, 0, 0, 0, 0, 0, 0]), xPx: 100, yPx: 100 }])
    ).toBe(false)
  })
})

describe('unfocused blur & opacity settings sanitization', () => {
  let tmpDir: string

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'floatpad-backdrop-settings-'))
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it('defaults to native blur mode and opacity 1.0', () => {
    expect(DEFAULT_SETTINGS.unfocusedBlurMode).toBe('native')
    expect(DEFAULT_SETTINGS.unfocusedOpacity).toBe(1)
  })

  it('sanitizes legacy or invalid unfocused settings in settings.json', async () => {
    const paths = resolveAppPaths({
      envDataDir: tmpDir,
      isPackaged: false,
      execPath: process.execPath,
      appPath: tmpDir,
      resourcesPath: tmpDir
    })
    await fs.writeFile(
      paths.settingsFile,
      JSON.stringify({
        unfocusedBlurMode: 'bogus-mode',
        unfocusedOpacity: 0.1
      }),
      'utf-8'
    )

    const storage = new FloatPadStorage(paths)
    await storage.init()
    const s1 = storage.getSettings()
    expect(s1.unfocusedBlurMode).toBe('native')
    expect(s1.unfocusedOpacity).toBe(0.45)

    // Upper clamp and valid SWCA mode persist cleanly.
    await storage.updateSettings({ unfocusedBlurMode: 'swca-blur', unfocusedOpacity: 1.5 })
    const s2 = storage.getSettings()
    expect(s2.unfocusedBlurMode).toBe('swca-blur')
    expect(s2.unfocusedOpacity).toBe(1)

    // Legacy 'swca-acrylic' values in settings.json upgrade seamlessly to 'swca-blur'.
    await fs.writeFile(
      paths.settingsFile,
      JSON.stringify({
        unfocusedBlurMode: 'swca-acrylic',
        unfocusedOpacity: 0.78
      }),
      'utf-8'
    )
    const reopened = new FloatPadStorage(paths)
    await reopened.init()
    expect(reopened.getSettings().unfocusedBlurMode).toBe('swca-blur')
    expect(reopened.getSettings().unfocusedOpacity).toBe(0.78)
  })
})
