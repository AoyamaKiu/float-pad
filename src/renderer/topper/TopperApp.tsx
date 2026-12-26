import { useEffect, useState } from 'react'
import type { AppSettings, ThemeProfile } from '@shared/types'

export function TopperApp(): React.JSX.Element | null {
  const [themes, setThemes] = useState<ThemeProfile[]>([])
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [previewTheme, setPreviewTheme] = useState<ThemeProfile | null>(null)

  useEffect(() => {
    let active = true
    void window.floatpad.bootstrap().then((data) => {
      if (!active) return
      setThemes(data.themes)
      setSettings(data.settings)
    })

    const offSync = window.floatpad.onStateSync((payload) => {
      if (!active) return
      if (payload.themes) setThemes(payload.themes)
      if (payload.settings) setSettings(payload.settings)
      if (payload.previewTheme !== undefined) {
        setPreviewTheme(payload.previewTheme)
      }
    })

    return () => {
      active = false
      offSync()
    }
  }, [])

  const effectiveTheme =
    previewTheme ??
    (settings ? themes.find((t) => t.id === settings.activeThemeId) : undefined) ??
    themes[0]

  if (!effectiveTheme?.sticker.enabled || !effectiveTheme.sticker.headerStickerUrl) {
    return null
  }

  const { headerStickerUrl, headerOffsetX, headerOffsetY, headerScale } = effectiveTheme.sticker

  return (
    <div className="fp-topper-stage" aria-hidden="true">
      <img
        src={headerStickerUrl}
        alt=""
        className="fp-topper-img"
        draggable={false}
        style={{
          transform: `translate(${headerOffsetX}px, ${4 + headerOffsetY}px) scale(${headerScale})`
        }}
      />
    </div>
  )
}
