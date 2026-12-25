import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { EditorWorkspace } from './editor'

function App(): React.JSX.Element {
  return (
    <main>
      <h1>FloatPad</h1>
      <EditorWorkspace
        note={null}
        viewMode="split"
        ideMode={false}
        fontSize={14}
        wordWrap={true}
        colorScheme="light"
        mediaMap={{}}
        onChangeContent={() => undefined}
        onOpenLightbox={() => undefined}
        onCopyImage={() => undefined}
        onPinImage={() => undefined}
        onPinNoteSelection={() => undefined}
        onDropExternalFiles={() => undefined}
        onToast={() => undefined}
      />
    </main>
  )
}

const rootEl = document.getElementById('root')
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
}
