import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { FloatingBallApp } from './FloatingBallApp'
import './ball.css'

const rootEl = document.getElementById('root')
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <FloatingBallApp />
    </StrictMode>
  )
}
