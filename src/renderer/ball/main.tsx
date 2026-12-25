import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

function BallApp(): React.JSX.Element {
  return <div data-floatpad-ball-stub="">FloatPad</div>
}

const rootEl = document.getElementById('root')
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <BallApp />
    </StrictMode>
  )
}
