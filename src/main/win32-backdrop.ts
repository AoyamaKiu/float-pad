import type { ColorScheme } from '@shared/types'

const WCA_ACCENT_POLICY = 19
const ACCENT_DISABLED = 0
const ACCENT_ENABLE_BLURBEHIND = 3
const ACCENT_ENABLE_ACRYLICBLURBEHIND = 4

// Verified empirically on Windows 11 26H2 (Build 26300):
// - ACCENT_ENABLE_BLURBEHIND (3) MUST use AccentFlags = 0, GradientColor = 0 (AccentFlags = 2 paints solid charcoal).
//   It produces crisp live frosted blur when focused, unfocused, and during drag with zero lag (std=72.6).
// - ACCENT_ENABLE_ACRYLICBLURBEHIND (4) with AccentFlags = 2 is BROKEN on Build 26300: even alpha=0x01/0x08
//   washes light tints out to pure solid white (rgb 254-255, std=0-9.5) and dark tints into flat muddy
//   charcoal (rgb 106,111,122, std=4.1 over white). FloatPad therefore exposes only 'native' | 'swca-blur'
//   and keeps ACRYLIC_ACCENT_FLAGS = 0 as a safe fallback for any direct helper call.
const BLUR_ACCENT_FLAGS = 0
const ACRYLIC_ACCENT_FLAGS = 0

const DWMWA_TRANSITIONS_FORCEDISABLED = 3
const DWMWA_CLOAK = 13
const DWMWA_CLOAKED = 14
const DWMWA_WINDOW_CORNER_PREFERENCE = 33
const DWMWCP_ROUND = 2

const DWMWA_SYSTEMBACKDROP_TYPE = 38
const DWMSBT_NONE = 1

const SWP_NOSIZE = 0x0001
const SWP_NOZORDER = 0x0004
const SWP_NOACTIVATE = 0x0010
const SWP_NOOWNERZORDER = 0x0200
const SWP_DEFER_MOVE_FLAGS =
  (SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER) >>> 0

export interface DwmCallResult {
  ok: boolean
  hresult: number
}

export interface DwmCloakedResult extends DwmCallResult {
  cloaked: number
}

export interface DeferWindowMoveEntry {
  hwndBuf: Buffer
  xPx: number
  yPx: number
}

export type SwcaBackdropMode = 'disabled' | 'blur' | 'acrylic'

interface Win32BackdropBindings {
  sizeofAccentPolicy: number
  allocAccentPolicy: (state: number, flags: number, gradientAbgr: number) => unknown
  free: (ptr: unknown) => void
  setWindowCompositionAttribute: (
    hwnd: bigint,
    data: { Attrib: number; pvData: unknown; cbData: number }
  ) => boolean
  dwmSetWindowAttribute: (
    hwnd: bigint,
    attr: number,
    valueBuf: Buffer,
    byteLength: number
  ) => number
  dwmGetWindowAttribute: (
    hwnd: bigint,
    attr: number,
    valueBuf: Buffer,
    byteLength: number
  ) => number
  beginDeferWindowPos: (numWindows: number) => bigint
  deferWindowPos: (
    hdwp: bigint,
    hwnd: bigint,
    hwndInsertAfter: bigint,
    x: number,
    y: number,
    cx: number,
    cy: number,
    flags: number
  ) => bigint
  endDeferWindowPos: (hdwp: bigint) => boolean
}

let bindingsLoaded = false
let cachedBindings: Win32BackdropBindings | null = null

function parseHexRgb(hex: string): { r: number; g: number; b: number } | null {
  const cleaned = hex.trim().replace(/^#/, '')
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return {
      r: parseInt(cleaned[0] + cleaned[0], 16),
      g: parseInt(cleaned[1] + cleaned[1], 16),
      b: parseInt(cleaned[2] + cleaned[2], 16)
    }
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return {
      r: parseInt(cleaned.slice(0, 2), 16),
      g: parseInt(cleaned.slice(2, 4), 16),
      b: parseInt(cleaned.slice(4, 6), 16)
    }
  }
  return null
}

/**
 * Converts a CSS hex tint color into Win32 SWCA GradientColor format (0xAABBGGRR).
 * Clamps alpha to [minAlpha, 255] so acrylic modes never receive alpha 0x00.
 */
export function hexToAbgrWithAlpha(
  tintHex: string,
  alphaByte: number,
  colorScheme: ColorScheme,
  minAlpha = 0
): number {
  const fallback = colorScheme === 'dark' ? { r: 0x0f, g: 0x17, b: 0x2a } : { r: 0xf8, g: 0xfb, b: 0xff }
  const rgb = parseHexRgb(tintHex) ?? fallback
  const safeMin = Math.max(0, Math.min(255, Math.round(minAlpha)))
  const rawAlpha = Number.isFinite(alphaByte) ? Math.round(alphaByte) : safeMin
  const a = Math.max(safeMin, Math.min(255, rawAlpha))
  return (((a & 0xff) << 24) | ((rgb.b & 0xff) << 16) | ((rgb.g & 0xff) << 8) | (rgb.r & 0xff)) >>> 0
}

/**
 * Computes a subtle non-zero alpha GradientColor for ACCENT_ENABLE_ACRYLICBLURBEHIND.
 * FloatPad's renderer already draws its own tinted glass surface over the window, so
 * SWCA acrylic uses a light backing alpha to avoid double-tinting / washing out blur.
 */
export function resolveSwcaGradientColor(tintHex: string, colorScheme: ColorScheme): number {
  const alpha = colorScheme === 'dark' ? 0x18 : 0x08
  return hexToAbgrWithAlpha(tintHex, alpha, colorScheme, 1)
}

function loadWin32Bindings(): Win32BackdropBindings | null {
  if (process.platform !== 'win32') return null
  if (bindingsLoaded) return cachedBindings
  bindingsLoaded = true

  try {
    // Lazy require keeps non-Windows / missing-koffi environments safe and prevents startup crashes.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi') as typeof import('koffi')
    const user32 = koffi.load('user32.dll')
    const dwmapi = koffi.load('dwmapi.dll')

    const ACCENT_POLICY = koffi.struct('FLOATPAD_ACCENT_POLICY', {
      AccentState: 'int',
      AccentFlags: 'uint32',
      GradientColor: 'uint32',
      AnimationId: 'int'
    })
    koffi.struct('FLOATPAD_WINDOWCOMPOSITIONATTRIBDATA', {
      Attrib: 'int',
      pvData: 'void *',
      cbData: 'size_t'
    })

    const swcaFn = user32.func(
      'bool __stdcall SetWindowCompositionAttribute(uintptr hwnd, FLOATPAD_WINDOWCOMPOSITIONATTRIBDATA *data)'
    )
    const dwmSetFn = dwmapi.func(
      'int32 __stdcall DwmSetWindowAttribute(uintptr hwnd, uint32 dwAttribute, void *pvAttribute, uint32 cbAttribute)'
    )
    const dwmGetFn = dwmapi.func(
      'int32 __stdcall DwmGetWindowAttribute(uintptr hwnd, uint32 dwAttribute, void *pvAttribute, uint32 cbAttribute)'
    )
    const beginDeferFn = user32.func('uintptr __stdcall BeginDeferWindowPos(int32 nNumWindows)')
    const deferWindowPosFn = user32.func(
      'uintptr __stdcall DeferWindowPos(uintptr hWinPosInfo, uintptr hWnd, uintptr hWndInsertAfter, int32 x, int32 y, int32 cx, int32 cy, uint32 uFlags)'
    )
    const endDeferFn = user32.func('int32 __stdcall EndDeferWindowPos(uintptr hWinPosInfo)')
    const sizeofAccentPolicy = koffi.sizeof(ACCENT_POLICY)

    cachedBindings = {
      sizeofAccentPolicy,
      allocAccentPolicy: (state: number, flags: number, gradientAbgr: number) => {
        const ptr = koffi.alloc(ACCENT_POLICY, 1)
        koffi.encode(ptr, ACCENT_POLICY, {
          AccentState: state,
          AccentFlags: flags,
          GradientColor: gradientAbgr >>> 0,
          AnimationId: 0
        })
        return ptr
      },
      free: (ptr: unknown) => {
        koffi.free(ptr)
      },
      setWindowCompositionAttribute: (hwnd, data) => Boolean(swcaFn(hwnd, data)),
      dwmSetWindowAttribute: (hwnd, attr, valueBuf, byteLength) =>
        Number(dwmSetFn(hwnd, attr, valueBuf, byteLength)) | 0,
      dwmGetWindowAttribute: (hwnd, attr, valueBuf, byteLength) =>
        Number(dwmGetFn(hwnd, attr, valueBuf, byteLength)) | 0,
      beginDeferWindowPos: (numWindows) => BigInt(beginDeferFn(numWindows) ?? 0),
      deferWindowPos: (hdwp, hwnd, hwndInsertAfter, x, y, cx, cy, flags) =>
        BigInt(deferWindowPosFn(hdwp, hwnd, hwndInsertAfter, x, y, cx, cy, flags) ?? 0),
      endDeferWindowPos: (hdwp) => Boolean(endDeferFn(hdwp))
    }
  } catch {
    cachedBindings = null
  }

  return cachedBindings
}

function extractHwnd(hwndBuf: Buffer | null | undefined): bigint | null {
  if (!Buffer.isBuffer(hwndBuf) || hwndBuf.length < 4) return null
  return hwndBuf.length >= 8 ? hwndBuf.readBigUInt64LE(0) : BigInt(hwndBuf.readUInt32LE(0))
}

function setDwmIntAttributeWithResult(
  hwndBuf: Buffer,
  attribute: number,
  value: number
): DwmCallResult {
  const bindings = loadWin32Bindings()
  const hwnd = extractHwnd(hwndBuf)
  if (!bindings || hwnd === null) {
    return { ok: false, hresult: -1 }
  }
  try {
    const buf = Buffer.alloc(4)
    buf.writeInt32LE(value | 0, 0)
    const hresult = bindings.dwmSetWindowAttribute(hwnd, attribute >>> 0, buf, 4) | 0
    return { ok: hresult === 0, hresult }
  } catch {
    return { ok: false, hresult: -1 }
  }
}

function setDwmIntAttribute(hwndBuf: Buffer, attribute: number, value: number): boolean {
  return setDwmIntAttributeWithResult(hwndBuf, attribute, value).ok
}

export function isWin32SwcaAvailable(): boolean {
  return loadWin32Bindings() !== null
}

export function clearWin11SystemBackdrop(hwndBuf: Buffer): boolean {
  return setDwmIntAttribute(hwndBuf, DWMWA_SYSTEMBACKDROP_TYPE, DWMSBT_NONE)
}

export function ensureWin11RoundedCorners(hwndBuf: Buffer): boolean {
  return setDwmIntAttribute(hwndBuf, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND)
}

export function disableWin32WindowTransitions(hwndBuf: Buffer): boolean {
  return setDwmIntAttribute(hwndBuf, DWMWA_TRANSITIONS_FORCEDISABLED, 1)
}

export function setWin32WindowCloakedWithResult(
  hwndBuf: Buffer,
  cloaked: boolean
): DwmCallResult {
  return setDwmIntAttributeWithResult(hwndBuf, DWMWA_CLOAK, cloaked ? 1 : 0)
}

export function setWin32WindowCloaked(hwndBuf: Buffer, cloaked: boolean): boolean {
  return setWin32WindowCloakedWithResult(hwndBuf, cloaked).ok
}

export function getWin32WindowCloaked(hwndBuf: Buffer): DwmCloakedResult {
  const bindings = loadWin32Bindings()
  const hwnd = extractHwnd(hwndBuf)
  if (!bindings || hwnd === null) {
    return { ok: false, hresult: -1, cloaked: 0 }
  }
  try {
    const buf = Buffer.alloc(4)
    const hresult = bindings.dwmGetWindowAttribute(hwnd, DWMWA_CLOAKED >>> 0, buf, 4) | 0
    return {
      ok: hresult === 0,
      hresult,
      cloaked: hresult === 0 ? buf.readUInt32LE(0) : 0
    }
  } catch {
    return { ok: false, hresult: -1, cloaked: 0 }
  }
}

export function deferMoveWin32Windows(entries: DeferWindowMoveEntry[]): boolean {
  if (!Array.isArray(entries) || entries.length === 0) {
    return false
  }
  const bindings = loadWin32Bindings()
  if (!bindings) {
    return false
  }

  const resolved: Array<{ hwnd: bigint; x: number; y: number }> = []
  for (const entry of entries) {
    if (!entry || !Number.isFinite(entry.xPx) || !Number.isFinite(entry.yPx)) {
      return false
    }
    const rx = Math.round(entry.xPx)
    const ry = Math.round(entry.yPx)
    if (rx < -2147483648 || rx > 2147483647 || ry < -2147483648 || ry > 2147483647) {
      return false
    }
    const hwnd = extractHwnd(entry.hwndBuf)
    if (hwnd === null || hwnd === 0n) {
      return false
    }
    resolved.push({ hwnd, x: rx, y: ry })
  }

  try {
    let hdwp = bindings.beginDeferWindowPos(resolved.length)
    if (hdwp === 0n) {
      return false
    }
    for (const item of resolved) {
      hdwp = bindings.deferWindowPos(
        hdwp,
        item.hwnd,
        0n,
        item.x,
        item.y,
        0,
        0,
        SWP_DEFER_MOVE_FLAGS
      )
      if (hdwp === 0n) {
        // Win32 DeferWindowPos frees hWinPosInfo automatically upon returning NULL.
        return false
      }
    }
    return bindings.endDeferWindowPos(hdwp)
  } catch {
    return false
  }
}

export function applyWin32SwcaBackdrop(
  hwndBuf: Buffer,
  mode: SwcaBackdropMode,
  tintHex: string,
  colorScheme: ColorScheme
): boolean {
  const bindings = loadWin32Bindings()
  const hwnd = extractHwnd(hwndBuf)
  if (!bindings || hwnd === null) return false

  let state = ACCENT_DISABLED
  let flags = 0
  let gradientAbgr = 0

  if (mode === 'blur') {
    state = ACCENT_ENABLE_BLURBEHIND
    flags = BLUR_ACCENT_FLAGS
    gradientAbgr = 0
  } else if (mode === 'acrylic') {
    state = ACCENT_ENABLE_ACRYLICBLURBEHIND
    flags = ACRYLIC_ACCENT_FLAGS
    gradientAbgr = resolveSwcaGradientColor(tintHex, colorScheme)
  }

  let accentPtr: unknown = null
  try {
    accentPtr = bindings.allocAccentPolicy(state, flags, gradientAbgr)
    return bindings.setWindowCompositionAttribute(hwnd, {
      Attrib: WCA_ACCENT_POLICY,
      pvData: accentPtr,
      cbData: bindings.sizeofAccentPolicy
    })
  } catch {
    return false
  } finally {
    if (accentPtr !== null) {
      try {
        bindings.free(accentPtr)
      } catch {
        // Ignore cleanup errors.
      }
    }
  }
}
