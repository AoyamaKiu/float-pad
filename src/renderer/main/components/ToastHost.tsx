import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react'
import type { ToastItem } from '../store'

export interface ToastHostProps {
  toasts: ToastItem[]
  drawerOpen: boolean
  onDismiss: (id: string) => void
}

export function ToastHost({ toasts, drawerOpen, onDismiss }: ToastHostProps): React.JSX.Element | null {
  if (toasts.length === 0) return null

  return (
    <div className={`fp-toast-host ${drawerOpen ? 'has-drawer-open' : ''}`} aria-live="polite">
      {toasts.map((toast) => {
        const Icon =
          toast.level === 'success'
            ? CheckCircle2
            : toast.level === 'warning'
              ? AlertTriangle
              : toast.level === 'error'
                ? XCircle
                : Info
        return (
          <div
            key={toast.id}
            className={`fp-toast is-${toast.level}`}
            onClick={() => onDismiss(toast.id)}
            role="status"
          >
            <Icon size={14} className={`fp-toast-icon is-${toast.level}`} />
            <span>{toast.message}</span>
          </div>
        )
      })}
    </div>
  )
}
