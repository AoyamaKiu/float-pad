import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { TopperApp } from './TopperApp'
import './topper.css'

const rootEl = document.getElementById('root')
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <TopperApp />
    </StrictMode>
  )
}
