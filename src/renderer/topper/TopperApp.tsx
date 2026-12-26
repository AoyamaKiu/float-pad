import { useEffect, useRef, useState } from 'react'
import type { AppSettings, ThemeProfile } from '@shared/types'

export function TopperApp(): React.JSX.Element | null {
  const popWrapRef = useRef<HTMLDivElement | null>(null)
  const [themes, setThemes] = useState<ThemeProfile[]>([])
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [previewTheme, setPreviewTheme] = useState<ThemeProfile | null>(null)

  useEffect(() => {
    let active = true
    let cleanupTimer: number | null = null

    const clearCleanupTimer = (): void => {
      if (cleanupTimer !== null) {
        window.clearTimeout(cleanupTimer)
        cleanupTimer = null
      }
    }

    const resetPopClasses = (): void => {
      clearCleanupTimer()
      popWrapRef.current?.classList.remove('is-pop-parked', 'is-pop-entering')
    }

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

      if (payload.reason === 'panel-parked') {
        clearCleanupTimer()
        const el = popWrapRef.current
        if (el) {
          el.classList.remove('is-pop-entering')
          el.classList.add('is-pop-parked')
        }
      } else if (payload.reason === 'panel-expand') {
        clearCleanupTimer()
        const el = popWrapRef.current
        if (el) {
          if (el.classList.contains('is-pop-parked')) {
            void el.offsetWidth
            el.classList.remove('is-pop-parked')
            el.classList.add('is-pop-entering')
            cleanupTimer = window.setTimeout(() => {
              cleanupTimer = null
              popWrapRef.current?.classList.remove('is-pop-entering')
            }, 230)
          } else {
            el.classList.remove('is-pop-entering')
          }
        }
      } else if (payload.reason === 'panel-visible') {
        resetPopClasses()
      }
    })

    return () => {
      active = false
      resetPopClasses()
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
      <div ref={popWrapRef} className="fp-topper-pop-wrap">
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
    </div>
  )
}
