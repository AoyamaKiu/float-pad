import { describe, expect, it } from 'vitest'
import {
  WINDOW_SIZE_PRESETS,
  computeWindowPresetBounds,
  getWindowSizePresetById
} from '../src/shared/presets'
import { dedupeAndSortFonts, parseRegFontOutput } from '../src/main/fonts'

describe('WINDOW_SIZE_PRESETS', () => {
  it('defines compact, standard, and wide presets with expected dimensions', () => {
    expect(WINDOW_SIZE_PRESETS).toEqual([
      { id: 'compact', label: '窄条', shortLabel: 'S', width: 380, height: 560 },
      { id: 'standard', label: '标准', shortLabel: 'M', width: 780, height: 620 },
      { id: 'wide', label: '宽屏', shortLabel: 'L', width: 1080, height: 720 }
    ])
    expect(getWindowSizePresetById('compact')?.width).toBe(380)
    expect(getWindowSizePresetById('standard')?.width).toBe(780)
    expect(getWindowSizePresetById('wide')?.height).toBe(720)
  })
})

describe('computeWindowPresetBounds', () => {
  const workArea = { x: 0, y: 0, width: 1920, height: 1040 }

  it('preserves window center anchor when resizing inside workArea', () => {
    const current = { x: 500, y: 200, width: 780, height: 620 }
    const cx = current.x + current.width / 2 // 890
    const cy = current.y + current.height / 2 // 510

    const wide = computeWindowPresetBounds(current, { width: 1080, height: 720 }, workArea)
    expect(wide.width).toBe(1080)
    expect(wide.height).toBe(720)
    expect(wide.x + wide.width / 2).toBe(cx)
    expect(wide.y + wide.height / 2).toBe(cy)

    const compact = computeWindowPresetBounds(wide, { width: 380, height: 560 }, workArea)
    expect(compact.width).toBe(380)
    expect(compact.height).toBe(560)
    expect(compact.x + compact.width / 2).toBe(cx)
    expect(compact.y + compact.height / 2).toBe(cy)
  })

  it('clamps target bounds inside workArea edges when expanding near a corner', () => {
    const nearTopLeft = { x: 10, y: 12, width: 380, height: 560 }
    const expandedTL = computeWindowPresetBounds(nearTopLeft, { width: 1080, height: 720 }, workArea)
    expect(expandedTL.x).toBe(0)
    expect(expandedTL.y).toBe(0)
    expect(expandedTL.width).toBe(1080)
    expect(expandedTL.height).toBe(720)

    const nearBottomRight = { x: 1520, y: 460, width: 380, height: 560 }
    const expandedBR = computeWindowPresetBounds(
      nearBottomRight,
      { width: 1080, height: 720 },
      workArea
    )
    expect(expandedBR.x + expandedBR.width).toBe(workArea.width)
    expect(expandedBR.y + expandedBR.height).toBe(workArea.height)
  })

  it('clamps preset dimensions to smaller displays and respects secondary monitor offsets', () => {
    const smallSecondary = { x: 1920, y: 40, width: 960, height: 640 }
    const current = { x: 2100, y: 100, width: 400, height: 400 }

    const fitted = computeWindowPresetBounds(current, { width: 1080, height: 720 }, smallSecondary)
    expect(fitted).toEqual({
      x: 1920,
      y: 40,
      width: 960,
      height: 640
    })
  })

  it('enforces minimum 360x360 bounds', () => {
    const tiny = computeWindowPresetBounds(
      { x: 100, y: 100, width: 780, height: 620 },
      { width: 200, height: 150 },
      workArea
    )
    expect(tiny.width).toBe(360)
    expect(tiny.height).toBe(360)
  })
})

describe('fonts registry parser', () => {
  it('cleans font suffixes, splits multi-font entries, skips @ aliases, and dedupes/sorts', () => {
    const sample = [
      'HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
      '    Segoe UI (TrueType)    REG_SZ    segoeui.ttf',
      '    Microsoft YaHei & Microsoft YaHei UI (TrueType)    REG_SZ    msyh.ttc',
      '    @Microsoft YaHei (TrueType)    REG_SZ    msyh.ttc',
      '    Source Han Sans SC (OpenType)    REG_SZ    SourceHanSansSC.otf',
      '    Courier New (All res)    REG_SZ    cour.fon',
      '    segoe ui (TrueType)    REG_SZ    segoeui.ttf',
      '    Broken\uFFFDName (TrueType)    REG_SZ    broken.ttf',
      '    Cascadia Code (TrueType)    REG_SZ    CascadiaCode.ttf'
    ].join('\r\n')

    const parsed = parseRegFontOutput(sample)
    expect(parsed).toEqual([
      'Segoe UI',
      'Microsoft YaHei',
      'Microsoft YaHei UI',
      'Source Han Sans SC',
      'Courier New',
      'segoe ui',
      'Cascadia Code'
    ])

    const sorted = dedupeAndSortFonts(parsed)
    expect(sorted).toHaveLength(6)
    expect(sorted).toContain('Microsoft YaHei')
    expect(sorted).toContain('Microsoft YaHei UI')
    expect(sorted).toContain('Source Han Sans SC')
    expect(sorted).toContain('Cascadia Code')
    expect(sorted).toContain('Courier New')
    expect(sorted).toContain('Segoe UI')
  })
})
