import type {
  AppSettings,
  ThemeProfile,
  WallpaperTransform,
  WindowSizePreset,
  WindowSizePresetId
} from './types'

export const DEFAULT_WALLPAPER_TRANSFORM: WallpaperTransform = {
  fit: 'cover',
  anchor: 'center',
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  edgeMode: 'none',
  edgeStrength: 0.45
}

const KIU_QUOTES: string[] = [
  '今天也要记得喝水呀。',
  '先把灵感丢进浮窗，待会再慢慢整理。',
  '卡住的时候，把大问题拆成三行小清单。',
  '深夜便利店的关东煮和好点子一样暖。',
  'Ctrl+V 截图进来，剩下的交给浮窗。',
  '没写完也没关系，草稿本来就不需要完美。'
]

export const BUILTIN_THEMES: ThemeProfile[] = [
  {
    id: 'glacier-day',
    name: '冰川晨雾',
    builtin: true,
    colorScheme: 'light',
    glassMaterial: 'acrylic',
    accentColor: '#2563eb',
    surfaceColor: '#ffffff',
    textColor: '#0f172a',
    tintColor: '#f8fbff',
    tintOpacity: 0.52,
    windowOpacity: 1,
    wallpaperUrl: '',
    wallpaperOpacity: 0.25,
    wallpaperBlurPx: 14,
    sticker: {
      enabled: false,
      headerStickerUrl: '',
      headerScale: 1,
      headerOffsetX: 0,
      headerOffsetY: 0,
      ballAvatarUrl: '',
      emptyStateUrl: '',
      quotes: []
    }
  },
  {
    id: 'obsidian-aurora',
    name: '曜石极光',
    builtin: true,
    colorScheme: 'dark',
    glassMaterial: 'acrylic',
    accentColor: '#38bdf8',
    surfaceColor: '#0f172a',
    textColor: '#e2e8f0',
    tintColor: '#0f172a',
    tintOpacity: 0.64,
    windowOpacity: 1,
    wallpaperUrl: '',
    wallpaperOpacity: 0.22,
    wallpaperBlurPx: 18,
    sticker: {
      enabled: false,
      headerStickerUrl: '',
      headerScale: 1,
      headerOffsetX: 0,
      headerOffsetY: 0,
      ballAvatarUrl: '',
      emptyStateUrl: '',
      quotes: []
    }
  },
  {
    id: 'sakura-mist',
    name: '樱雪毛玻璃',
    builtin: true,
    colorScheme: 'light',
    glassMaterial: 'acrylic',
    accentColor: '#ec4899',
    surfaceColor: '#fff9fb',
    textColor: '#3b1d2e',
    tintColor: '#fff4f8',
    tintOpacity: 0.52,
    windowOpacity: 1,
    wallpaperUrl: '',
    wallpaperOpacity: 0.28,
    wallpaperBlurPx: 16,
    sticker: {
      enabled: false,
      headerStickerUrl: '',
      headerScale: 1,
      headerOffsetX: 0,
      headerOffsetY: 0,
      ballAvatarUrl: '',
      emptyStateUrl: '',
      quotes: []
    }
  },
  {
    id: 'kiu-day',
    name: '躯 · 晴空奶白',
    builtin: true,
    colorScheme: 'light',
    glassMaterial: 'acrylic',
    accentColor: '#3b82f6',
    surfaceColor: '#ffffff',
    textColor: '#1f2937',
    tintColor: '#fbfdff',
    tintOpacity: 0.34,
    windowOpacity: 1,
    wallpaperUrl: 'floatpad://preset/kiu/kiu_banner_day.webp',
    wallpaperOpacity: 0.46,
    wallpaperBlurPx: 0,
    wallpaperTransform: {
      fit: 'cover',
      anchor: 'bottom-right',
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      edgeMode: 'reading-fade',
      edgeStrength: 0.58
    },
    sticker: {
      enabled: true,
      headerStickerUrl: 'floatpad://preset/kiu/kiu_peek.webp',
      headerScale: 1,
      headerOffsetX: 0,
      headerOffsetY: 0,
      ballAvatarUrl: 'floatpad://preset/kiu/kiu_badge.webp',
      emptyStateUrl: 'floatpad://preset/kiu/kiu_empty_img.webp',
      quotes: KIU_QUOTES
    }
  },
  {
    id: 'kiu-night',
    name: '躯 · 深夜便利店',
    builtin: true,
    colorScheme: 'dark',
    glassMaterial: 'acrylic',
    accentColor: '#60a5fa',
    surfaceColor: '#131926',
    textColor: '#e5e9f0',
    tintColor: '#121826',
    tintOpacity: 0.42,
    windowOpacity: 1,
    wallpaperUrl: 'floatpad://preset/kiu/kiu_banner_night.webp',
    wallpaperOpacity: 0.52,
    wallpaperBlurPx: 0,
    wallpaperTransform: {
      fit: 'cover',
      anchor: 'bottom-right',
      scale: 1,
      offsetX: 0,
      offsetY: 0,
      edgeMode: 'reading-fade',
      edgeStrength: 0.55
    },
    sticker: {
      enabled: true,
      headerStickerUrl: 'floatpad://preset/kiu/kiu_peek.webp',
      headerScale: 1,
      headerOffsetX: 0,
      headerOffsetY: 0,
      ballAvatarUrl: 'floatpad://preset/kiu/kiu_badge.webp',
      emptyStateUrl: 'floatpad://preset/kiu/kiu_empty_img.webp',
      quotes: KIU_QUOTES
    }
  }
]

export const DEFAULT_THEME_ID = 'glacier-day'

export const WINDOW_SIZE_PRESETS: WindowSizePreset[] = [
  { id: 'compact', label: '窄条', shortLabel: 'S', width: 380, height: 560 },
  { id: 'standard', label: '标准', shortLabel: 'M', width: 780, height: 620 },
  { id: 'wide', label: '宽屏', shortLabel: 'L', width: 1080, height: 720 }
]

export const DEFAULT_SETTINGS: AppSettings = {
  activeThemeId: DEFAULT_THEME_ID,
  pinned: true,
  ideMode: false,
  markdownToolsOpen: true,
  viewMode: 'split',
  fontSize: 14,
  editorFontFamily: '',
  monoFontFamily: '',
  enabledExtensions: ['mhchem'],
  wordWrap: true,
  imageDrawerOpen: false,
  autoCaptureClipboardImages: true,
  maxUnlockedImages: 30,
  toggleHotkey: 'Alt+Space',
  relayHotkey: 'Ctrl+Alt+V',
  launchAtStartup: false,
  unfocusedBlurMode: 'native',
  unfocusedOpacity: 1,
  mainBounds: {
    width: 780,
    height: 620
  },
  ballPosition: null
}

export function getBuiltinThemeById(themeId: string): ThemeProfile | undefined {
  return BUILTIN_THEMES.find((theme) => theme.id === themeId)
}

export function getWindowSizePresetById(presetId: WindowSizePresetId): WindowSizePreset | undefined {
  return WINDOW_SIZE_PRESETS.find((preset) => preset.id === presetId)
}

export interface RectBounds {
  x: number
  y: number
  width: number
  height: number
}

function clampRectValue(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

/**
 * Computes centered target bounds for a window size preset while clamping inside workArea.
 */
export function computeWindowPresetBounds(
  currentBounds: RectBounds,
  preset: Pick<WindowSizePreset, 'width' | 'height'>,
  workArea: RectBounds
): RectBounds {
  const minW = 360
  const minH = 360
  const width = clampRectValue(Math.round(preset.width), minW, Math.max(minW, workArea.width))
  const height = clampRectValue(Math.round(preset.height), minH, Math.max(minH, workArea.height))

  const centerX = currentBounds.x + currentBounds.width / 2
  const centerY = currentBounds.y + currentBounds.height / 2

  const maxX = Math.max(workArea.x, workArea.x + workArea.width - width)
  const maxY = Math.max(workArea.y, workArea.y + workArea.height - height)

  const x = clampRectValue(Math.round(centerX - width / 2), workArea.x, maxX)
  const y = clampRectValue(Math.round(centerY - height / 2), workArea.y, maxY)

  return { x, y, width, height }
}
