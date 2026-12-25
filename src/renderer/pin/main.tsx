import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

function PinApp(): React.JSX.Element {
  return <div data-floatpad-pin-stub="">Pin</div>
}

const rootEl = document.getElementById('root')
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <PinApp />
    </StrictMode>
  )
}
