import type { AppSettings, ThemeProfile } from './types'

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
    surfaceColor: '#f8fafc',
    textColor: '#0f172a',
    tintColor: '#eef4ff',
    tintOpacity: 0.72,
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
    tintColor: '#0b1220',
    tintOpacity: 0.78,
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
    glassMaterial: 'mica',
    accentColor: '#ec4899',
    surfaceColor: '#fff5f8',
    textColor: '#3b1d2e',
    tintColor: '#ffeef4',
    tintOpacity: 0.7,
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
    surfaceColor: '#fffdf9',
    textColor: '#1f2937',
    tintColor: '#f7f9ff',
    tintOpacity: 0.76,
    wallpaperUrl: '',
    wallpaperOpacity: 0.2,
    wallpaperBlurPx: 14,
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
    surfaceColor: '#141926',
    textColor: '#e5e9f0',
    tintColor: '#101624',
    tintOpacity: 0.8,
    wallpaperUrl: '',
    wallpaperOpacity: 0.22,
    wallpaperBlurPx: 16,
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

export const DEFAULT_SETTINGS: AppSettings = {
  activeThemeId: DEFAULT_THEME_ID,
  pinned: true,
  ideMode: false,
  viewMode: 'split',
  fontSize: 14,
  wordWrap: true,
  imageDrawerOpen: false,
  autoCaptureClipboardImages: true,
  maxUnlockedImages: 30,
  toggleHotkey: 'Alt+Space',
  relayHotkey: 'Ctrl+Alt+V',
  launchAtStartup: false,
  mainBounds: {
    width: 780,
    height: 620
  },
  ballPosition: null
}

export function getBuiltinThemeById(themeId: string): ThemeProfile | undefined {
  return BUILTIN_THEMES.find((theme) => theme.id === themeId)
}
