import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import * as path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FloatPadStorage, resolveAppPaths, type ProcessedImageInfo } from '../src/main/storage'
import { BUILTIN_THEMES, DEFAULT_WALLPAPER_TRANSFORM, getBuiltinThemeById } from '../src/shared/presets'
import type { WallpaperAnchor } from '../src/shared/types'
import {
  ANCHOR_COORDS,
  computeWallpaperRenderStyles,
  normalizeWallpaperTransform
} from '../src/shared/wallpaper-style'

const fakeImageProcessor = (): ProcessedImageInfo => ({
  width: 1424,
  height: 800,
  thumbPng: Buffer.from('FAKE_THUMB')
})

describe('normalizeWallpaperTransform', () => {
  it('returns DEFAULT_WALLPAPER_TRANSFORM for empty or invalid input', () => {
    expect(normalizeWallpaperTransform()).toEqual(DEFAULT_WALLPAPER_TRANSFORM)
    expect(normalizeWallpaperTransform(null)).toEqual(DEFAULT_WALLPAPER_TRANSFORM)
    expect(
      normalizeWallpaperTransform({
        fit: 'stretch' as never,
        anchor: 'middle' as never,
        scale: Number.NaN,
        offsetX: Number.POSITIVE_INFINITY,
        offsetY: Number.NEGATIVE_INFINITY,
        edgeMode: 'glow' as never,
        edgeStrength: Number.NaN
      })
    ).toEqual(DEFAULT_WALLPAPER_TRANSFORM)
  })

  it('clamps scale, offsetX, offsetY, and edgeStrength into safe bounds', () => {
    expect(
      normalizeWallpaperTransform({
        fit: 'fit-height',
        anchor: 'bottom-right',
        scale: 5.5,
        offsetX: -120,
        offsetY: 88,
        edgeMode: 'reading-fade',
        edgeStrength: 2
      })
    ).toEqual({
      fit: 'fit-height',
      anchor: 'bottom-right',
      scale: 2,
      offsetX: -50,
      offsetY: 50,
      edgeMode: 'reading-fade',
      edgeStrength: 1
    })

    expect(
      normalizeWallpaperTransform({
        scale: 0.1,
        edgeStrength: -0.5
      })
    ).toMatchObject({
      scale: 0.5,
      edgeStrength: 0
    })
  })
})

describe('ANCHOR_COORDS', () => {
  it('defines all 9 anchors with exact percentage coordinates and Chinese labels', () => {
    const anchors: WallpaperAnchor[] = [
      'top-left',
      'top-center',
      'top-right',
      'center-left',
      'center',
      'center-right',
      'bottom-left',
      'bottom-center',
      'bottom-right'
    ]
    expect(Object.keys(ANCHOR_COORDS).sort()).toEqual([...anchors].sort())
    expect(ANCHOR_COORDS['top-left']).toMatchObject({ x: 0, y: 0 })
    expect(ANCHOR_COORDS['top-center']).toMatchObject({ x: 50, y: 0 })
    expect(ANCHOR_COORDS['top-right']).toMatchObject({ x: 100, y: 0 })
    expect(ANCHOR_COORDS['center-left']).toMatchObject({ x: 0, y: 50 })
    expect(ANCHOR_COORDS['center']).toMatchObject({ x: 50, y: 50 })
    expect(ANCHOR_COORDS['center-right']).toMatchObject({ x: 100, y: 50 })
    expect(ANCHOR_COORDS['bottom-left']).toMatchObject({ x: 0, y: 100 })
    expect(ANCHOR_COORDS['bottom-center']).toMatchObject({ x: 50, y: 100 })
    expect(ANCHOR_COORDS['bottom-right']).toMatchObject({ x: 100, y: 100 })
    for (const anchor of anchors) {
      expect(ANCHOR_COORDS[anchor].label.length).toBeGreaterThan(0)
    }
  })
})

describe('computeWallpaperRenderStyles', () => {
  const url = 'floatpad://preset/kiu/kiu_banner_day.webp'

  it('computes cover mode anchored to bottom-right without forced zoom when blurPx=0', () => {
    const result = computeWallpaperRenderStyles({
      url,
      opacity: 0.46,
      blurPx: 0,
      transform: { fit: 'cover', anchor: 'bottom-right', scale: 1, offsetX: 0, offsetY: 0, edgeMode: 'none' }
    })

    expect(result.backdropStyle).toBeNull()
    expect(result.stageStyle.opacity).toBe(0.46)
    expect(result.stageStyle.maskImage).toBeUndefined()
    expect(result.imageStyle).toMatchObject({
      inset: 0,
      width: '100%',
      height: '100%',
      objectFit: 'cover',
      objectPosition: '100% 100%',
      transformOrigin: '100% 100%',
      transform: 'translate(0%, 0%) scale(1)',
      filter: 'none'
    })
  })

  it('adds subtle automatic bleed scale when blurPx > 0 in cover mode', () => {
    const result = computeWallpaperRenderStyles({
      url,
      opacity: 0.5,
      blurPx: 16,
      transform: { fit: 'cover', anchor: 'center', scale: 1 }
    })
    expect(result.imageStyle.filter).toBe('blur(16px)')
    expect(result.imageStyle.transform).toBe('translate(0%, 0%) scale(1.08)')
  })

  it('computes contain mode with exact anchor objectPosition', () => {
    const result = computeWallpaperRenderStyles({
      url,
      opacity: 0.8,
      blurPx: 0,
      transform: { fit: 'contain', anchor: 'center-left', scale: 1.2, offsetX: 5, offsetY: -10 }
    })
    expect(result.imageStyle).toMatchObject({
      objectFit: 'contain',
      objectPosition: '0% 50%',
      transformOrigin: '0% 50%',
      transform: 'translate(5%, -10%) scale(1.2)'
    })
  })

  it('computes fit-height anchored to bottom-right with intrinsic aspect ratio', () => {
    const result = computeWallpaperRenderStyles({
      url,
      opacity: 0.6,
      blurPx: 0,
      transform: { fit: 'fit-height', anchor: 'bottom-right', scale: 1, offsetX: 0, offsetY: 0 }
    })
    expect(result.imageStyle.height).toBe('100%')
    expect(result.imageStyle.width).toBe('auto')
    expect(result.imageStyle.right).toBe(0)
    expect(result.imageStyle.bottom).toBe(0)
    expect(result.imageStyle.left).toBeUndefined()
    expect(result.imageStyle.top).toBeUndefined()
    expect(result.imageStyle.transformOrigin).toBe('100% 100%')
  })

  it('computes fit-width anchored to top-center with horizontal centering', () => {
    const result = computeWallpaperRenderStyles({
      url,
      opacity: 0.7,
      blurPx: 0,
      transform: { fit: 'fit-width', anchor: 'top-center', scale: 1, offsetX: 4, offsetY: 0 }
    })
    expect(result.imageStyle.width).toBe('100%')
    expect(result.imageStyle.height).toBe('auto')
    expect(result.imageStyle.left).toBe('50%')
    expect(result.imageStyle.top).toBe(0)
    expect(result.imageStyle.transformOrigin).toBe('50% 0%')
    expect(result.imageStyle.transform).toBe('translate(calc(-50% + 4%), 0%) scale(1)')
  })

  it('supports feather mode with intersected horizontal and vertical masks', () => {
    const result = computeWallpaperRenderStyles({
      url,
      opacity: 0.5,
      blurPx: 0,
      transform: { edgeMode: 'feather', edgeStrength: 0.5 }
    })
    expect(String(result.stageStyle.maskImage)).toContain('to right, transparent 0%, black 18%, black 82%, transparent 100%')
    expect(String(result.stageStyle.maskImage)).toContain('to bottom, transparent 0%, black 18%, black 82%, transparent 100%')
    expect(result.stageStyle.WebkitMaskImage).toBe(result.stageStyle.maskImage)
    expect(result.stageStyle.maskComposite).toBe('intersect')
    expect(result.stageStyle.WebkitMaskComposite).toBe('source-in')
  })

  it('reverses reading-fade direction opposite the chosen anchor', () => {
    const right = computeWallpaperRenderStyles({
      url,
      opacity: 0.46,
      blurPx: 0,
      transform: { anchor: 'bottom-right', edgeMode: 'reading-fade', edgeStrength: 0.58 }
    })
    expect(String(right.stageStyle.maskImage)).toMatch(/^linear-gradient\(to right, transparent 0%/)
    expect(String(right.stageStyle.maskImage)).toContain('black 48.16%')

    const left = computeWallpaperRenderStyles({
      url,
      opacity: 0.46,
      blurPx: 0,
      transform: { anchor: 'center-left', edgeMode: 'reading-fade', edgeStrength: 0.5 }
    })
    expect(String(left.stageStyle.maskImage)).toMatch(/^linear-gradient\(to left, transparent 0%/)
    expect(String(left.stageStyle.maskImage)).toContain('black 44%')

    const top = computeWallpaperRenderStyles({
      url,
      opacity: 0.46,
      blurPx: 0,
      transform: { anchor: 'top-center', edgeMode: 'reading-fade', edgeStrength: 0.5 }
    })
    expect(String(top.stageStyle.maskImage)).toMatch(/^linear-gradient\(to top, transparent 0%/)

    const bottom = computeWallpaperRenderStyles({
      url,
      opacity: 0.46,
      blurPx: 0,
      transform: { anchor: 'bottom-center', edgeMode: 'reading-fade', edgeStrength: 0.5 }
    })
    expect(String(bottom.stageStyle.maskImage)).toMatch(/^linear-gradient\(to bottom, transparent 0%/)

    const center = computeWallpaperRenderStyles({
      url,
      opacity: 0.46,
      blurPx: 0,
      transform: { anchor: 'center', edgeMode: 'reading-fade', edgeStrength: 0.5 }
    })
    expect(String(center.stageStyle.maskImage)).toMatch(/^radial-gradient\(ellipse at 50% 50%/)
  })

  it('enables blurred cover backdrop copy and optional seam feather in blur-fill mode', () => {
    const withFeather = computeWallpaperRenderStyles({
      url,
      opacity: 0.6,
      blurPx: 0,
      transform: { fit: 'contain', edgeMode: 'blur-fill', edgeStrength: 0.5 }
    })
    expect(withFeather.backdropStyle).not.toBeNull()
    expect(withFeather.backdropStyle?.objectFit).toBe('cover')
    expect(withFeather.backdropStyle?.filter).toBe('blur(20px) saturate(1.15)')
    expect(withFeather.stageStyle.maskComposite).toBe('intersect')

    const noFeather = computeWallpaperRenderStyles({
      url,
      opacity: 0.6,
      blurPx: 0,
      transform: { fit: 'contain', edgeMode: 'blur-fill', edgeStrength: 0 }
    })
    expect(noFeather.backdropStyle).not.toBeNull()
    expect(noFeather.stageStyle.maskImage).toBeUndefined()
  })
})

describe('Kiu built-in presets', () => {
  it('embeds optimized WebP banners into kiu-day and kiu-night keeping stickers enabled', () => {
    const day = getBuiltinThemeById('kiu-day')
    const night = getBuiltinThemeById('kiu-night')
    expect(day?.wallpaperUrl).toBe('floatpad://preset/kiu/kiu_banner_day.webp')
    expect(day?.wallpaperOpacity).toBe(0.46)
    expect(day?.wallpaperBlurPx).toBe(0)
    expect(day?.tintOpacity).toBe(0.34)
    expect(day?.sticker.enabled).toBe(true)
    expect(day?.wallpaperTransform).toEqual({
      fit: 'cover',
      anchor: 'bottom-right',
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      edgeMode: 'reading-fade',
      edgeStrength: 0.58
    })

    expect(night?.wallpaperUrl).toBe('floatpad://preset/kiu/kiu_banner_night.webp')
    expect(night?.wallpaperOpacity).toBe(0.52)
    expect(night?.wallpaperBlurPx).toBe(0)
    expect(night?.tintOpacity).toBe(0.42)
    expect(night?.sticker.enabled).toBe(true)
    expect(night?.wallpaperTransform).toEqual({
      fit: 'cover',
      anchor: 'bottom-right',
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      edgeMode: 'reading-fade',
      edgeStrength: 0.55
    })
  })
})

describe('FloatPadStorage wallpaperTransform migration & builtin refresh', () => {
  let tmpDir: string

  beforeEach(async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'floatpad-wallpaper-storage-'))
  })

  afterEach(async () => {
    await fs.rm(tmpDir, { recursive: true, force: true })
  })

  it('refreshes stale builtin entries from BUILTIN_THEMES while preserving and normalizing legacy custom themes', async () => {
    const paths = resolveAppPaths({
      envDataDir: tmpDir,
      isPackaged: false,
      execPath: process.execPath,
      appPath: tmpDir,
      resourcesPath: tmpDir
    })
    await fs.mkdir(tmpDir, { recursive: true })

    const staleBuiltin = {
      ...BUILTIN_THEMES.find((t) => t.id === 'kiu-day')!,
      wallpaperUrl: '',
      wallpaperBlurPx: 14,
      builtin: true
    }
    const legacyCustom = {
      ...BUILTIN_THEMES[0],
      id: 'user-legacy',
      name: '我的旧主题',
      builtin: false,
      wallpaperUrl: 'floatpad://theme-asset/old.png'
    }
    delete (legacyCustom as { wallpaperTransform?: unknown }).wallpaperTransform

    await fs.writeFile(paths.themesFile, JSON.stringify([staleBuiltin, legacyCustom], null, 2), 'utf-8')

    const storage = new FloatPadStorage(paths, { imageProcessor: fakeImageProcessor })
    await storage.init()

    const themes = storage.listThemes()
    const refreshedDay = themes.find((t) => t.id === 'kiu-day')
    expect(refreshedDay?.wallpaperUrl).toBe('floatpad://preset/kiu/kiu_banner_day.webp')
    expect(refreshedDay?.wallpaperBlurPx).toBe(0)

    const loadedCustom = themes.find((t) => t.id === 'user-legacy')
    expect(loadedCustom).toBeDefined()
    expect(loadedCustom?.name).toBe('我的旧主题')
    expect(loadedCustom?.wallpaperTransform).toEqual(DEFAULT_WALLPAPER_TRANSFORM)

    // themes.json should have purged stale builtin entry while preserving user custom theme
    const persisted = JSON.parse(await fs.readFile(paths.themesFile, 'utf-8')) as Array<{
      id: string
      builtin: boolean
    }>
    expect(persisted.map((t) => t.id)).toEqual(['user-legacy'])
  })

  it('sanitizes wallpaperTransform when saving or importing a custom theme', async () => {
    const paths = resolveAppPaths({
      envDataDir: tmpDir,
      isPackaged: false,
      execPath: process.execPath,
      appPath: tmpDir,
      resourcesPath: tmpDir
    })
    const storage = new FloatPadStorage(paths, { imageProcessor: fakeImageProcessor })
    await storage.init()

    const saved = await storage.saveTheme({
      ...BUILTIN_THEMES[0],
      id: 'custom-clamped',
      name: '超界主题',
      builtin: false,
      wallpaperTransform: {
        fit: 'fit-height',
        anchor: 'top-right',
        scale: 9,
        offsetX: 99,
        offsetY: -99,
        edgeMode: 'feather',
        edgeStrength: -1
      }
    })

    expect(saved.wallpaperTransform).toEqual({
      fit: 'fit-height',
      anchor: 'top-right',
      scale: 2,
      offsetX: 50,
      offsetY: -50,
      edgeMode: 'feather',
      edgeStrength: 0
    })

    const imported = await storage.importThemeJsonContent(
      JSON.stringify({
        ...BUILTIN_THEMES[0],
        name: '导入旧格式主题',
        wallpaperTransform: undefined
      })
    )
    expect(imported.wallpaperTransform).toEqual(DEFAULT_WALLPAPER_TRANSFORM)
  })
})
