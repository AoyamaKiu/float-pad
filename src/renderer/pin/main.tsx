import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { PinCardApp } from './PinCardApp'
import './pin.css'

const rootEl = document.getElementById('root')
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <PinCardApp />
    </StrictMode>
  )
}
